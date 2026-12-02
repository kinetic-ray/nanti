import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import {
  adaptFinancialProfile,
  adaptResilienceExpenses,
  assessFinancialReadiness,
  combineAssessments,
  getNextQuestion,
  priceMinorToRupiah,
  resolveBehavioralDecision,
  validateDecisionSession,
  type PurchaseTerms,
} from '../shared/decision-engine/index.js';
import { isMotivationId } from '../shared/decision-engine/motivation-registry.js';
import { assessFinancialResilience } from '../shared/decision-engine/financial-resilience.js';
import { assessOpportunityCost } from '../shared/decision-engine/opportunity-cost.js';
import type { PrismaClient } from './generated/prisma/client.js';
import type { WishlistRepository } from './wishlist.js';
import type { FinancialProfileRepository } from './financial-profile.js';
import { rankOwnedWishlistAlternatives } from './personalized-ranking.js';
import {
  emptyAlternatives,
  projectAlternatives,
  type AlternativeDisplay,
} from './recommendation-explanation.js';
import { identifyCatalogProduct } from './product-identity.js';
import { productIntelligenceForCandidate } from './product-intelligence.js';
import type { Currency } from '../shared/wishlist.js';

const motivation = z.custom<import('../shared/decision-engine/types.js').MotivationId>(isMotivationId);
const body = z.strictObject({
  wishlistId: z.uuid(),
  itemId: z.uuid(),
  language: z.enum(['en', 'id']),
  method: z.enum(['cash', 'installment', 'unknown']),
  session: z.strictObject({
    version: z.literal('2.0.0'),
    routing: z.enum(['adaptive', 'interview']).optional(),
    interviewFitFirst: z.literal(true).optional(),
    motivation: z.strictObject({ primary: motivation, secondary: motivation.optional() }),
    answers: z.array(z.strictObject({ questionId: z.string().max(80), optionId: z.string().max(80) })).max(10),
  }),
});

export function personalizedRecommendationRoutes(
  db: PrismaClient,
  wishlists: WishlistRepository,
  profiles?: FinancialProfileRepository,
) {
  const router = Router();
  router.post(
    '/alternatives/v2',
    rateLimit({ windowMs: 60000, limit: 60, standardHeaders: 'draft-8', legacyHeaders: false }),
    async (req, res) => {
      res.set('Cache-Control', 'private, no-store');
      if (req.get('X-Nanti-Request') !== '1' || req.get('Sec-Fetch-Site') === 'cross-site')
        return res.sendStatus(403);
      const parsed = body.safeParse(req.body);
      if (
        !parsed.success ||
        !validateDecisionSession(parsed.data.session) ||
        getNextQuestion(parsed.data.session).status !== 'complete'
      )
        return res.sendStatus(400);
      const { wishlistId, itemId, language, session, method } = parsed.data;
      const display = new Map<string, AlternativeDisplay>();
      let currency: Currency = 'IDR';
      let unsupported = false;
      let uncertainIdentity = false;
      let originalWorthBuying = false;
      const result = await rankOwnedWishlistAlternatives(
        wishlists,
        res.locals.ownerId,
        wishlistId,
        itemId,
        async (scope) => {
          currency = scope.currency;
          const now = Date.now();
          const price =
            currency === 'IDR' ? priceMinorToRupiah(scope.item.priceMinor, scope.item.quantity) : null;
          unsupported = price === null || res.locals.guest || !profiles;
          const [record, rows, profile] = await Promise.all([
            unsupported
              ? null
              : db.item.findFirst({
                  where: { id: itemId, wishlistId, ownerId: scope.ownerId },
                  select: {
                    productIdentity: {
                      include: {
                        recommendation: { select: { category: true, published: true, archivedAt: true } },
                      },
                    },
                    priceObservations: { orderBy: { id: 'desc' }, take: 1 },
                  },
                }),
            unsupported
              ? []
              : db.curatedRecommendation.findMany({
                  where: {
                    published: true,
                    archivedAt: null,
                    currency,
                    priceVerified: true,
                    priceMinor: { gt: 0, lt: scope.item.priceMinor ?? 0 },
                    priceVerifiedAt: { gte: new Date(now - 7 * 86400000), lte: new Date(now) },
                  },
                  include: { productIdentity: true },
                  orderBy: { id: 'asc' },
                  take: 501,
                }),
            unsupported ? null : profiles!.get(scope.actorId),
          ]);
          if (!record || rows.length > 500) unsupported = true;
          const identity = record?.productIdentity;
          const savedListing = scope.item.url && identifyCatalogProduct(scope.item.url);
          uncertainIdentity = Boolean(
            identity &&
            ((savedListing && savedListing.lookupKey !== identity.lookupKey) ||
              (identity.variants && Object.keys(identity.variants).length > 0)),
          );

          const financial = adaptFinancialProfile(profile, {
            debtExcludedFromExpenses: true,
            reserveIncludedInCash: false,
          });
          const expenses = adaptResilienceExpenses(profile?.expenses ?? null) ?? undefined;
          const purchase: PurchaseTerms =
            method === 'cash' && price !== null ? { method, price } : { method: 'unknown', price };
          const readiness = assessFinancialReadiness(financial, purchase);
          const observation = record?.priceObservations[0];
          const estimatedPrice =
            !observation ||
            observation.source !== 'marketplace_verified' ||
            !record?.productIdentity ||
            observation.marketplaceIdentityId !== record.productIdentity.id ||
            observation.priceMinor !== scope.item.priceMinor ||
            observation.currency !== currency ||
            observation.observedAt.getTime() < now - 7 * 86400000 ||
            observation.observedAt.getTime() > now;
          const resilience = assessFinancialResilience(financial, purchase, readiness, {
            expenses,
            estimatedPrice,
          });
          const goals = profile?.additional?.goals;
          const assessment = combineAssessments(
            resolveBehavioralDecision(session),
            readiness,
            resilience,
            assessOpportunityCost(goals ?? null, purchase, { estimatedPrice }),
          );
          originalWorthBuying =
            assessment.outcome === 'worth_buying' &&
            !estimatedPrice &&
            resilience.status === 'no_material_vulnerability' &&
            resilience.evidence === 'complete';
          // The catalog has no persisted mandatory criteria or verified installment offers.
          // Private notification thresholds and general preferences do not establish either.
          const candidates = rows
            .filter(
              (row) => !row.productIdentity?.variants || Object.keys(row.productIdentity.variants).length === 0,
            )
            .flatMap((row) => {
              const evidence = productIntelligenceForCandidate(row, row.productIdentity);
              if (row.productIdentity && evidence.identity.listing?.lookupKey !== row.productIdentity.lookupKey)
                return [];
              display.set(row.id, row);
              return [{ ...row, evidence }];
            });
          return {
            assessment,
            financial,
            expenses,
            goals,
            candidates,
            asOf: now,
            paymentMethod: method,
            mandatory: [],
            preferenceCriteria: [],
            wishlistEvidence: { catalog: record?.productIdentity, priceObservation: observation },
          };
        },
      );
      if (!result) return res.sendStatus(404);
      if (unsupported) return res.json(emptyAlternatives('unavailable', language));
      if (uncertainIdentity) return res.json(emptyAlternatives('insufficient_product_evidence', language));
      return res.json(projectAlternatives(result, display, currency, language, originalWorthBuying));
    },
  );
  return router;
}
