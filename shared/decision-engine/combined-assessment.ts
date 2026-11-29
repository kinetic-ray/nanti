import type {
  BehavioralAssessment,
  DecisionOutcome,
} from './types.js';

import type {
  FinancialAssessment,
} from './financial-assessment.js';
import type { FinancialResilience } from './financial-resilience.js';
import type { OpportunityCostAssessment } from './opportunity-cost.js';

export type CombinedOutcome =
  | DecisionOutcome
  | 'worth_buying'
  | 'should_wait'
  | 'do_not_buy_now';

export type CombinedAssessment = {
  mode: 'basic' | 'partial' | 'full';
  outcome: CombinedOutcome;
  behavioral: BehavioralAssessment;
  financial: FinancialAssessment;
  resilience?: FinancialResilience;
  opportunityCost?: OpportunityCostAssessment;
  actionId: string;
};

export function combineAssessments(
  behavioral: BehavioralAssessment,
  financial: FinancialAssessment,
  resilience?: FinancialResilience,
  opportunityCost?: OpportunityCostAssessment,
): CombinedAssessment {
  const mode =
    financial.status === 'not_assessed'
      ? 'basic'
      : financial.missingFields.length > 0 ||
        financial.status === 'insufficient_data'
        ? 'partial'
        : 'full';

  const base: CombinedAssessment = {
    mode,
    outcome: behavioral.outcome,
    behavioral,
    financial,
    ...(resilience && { resilience }),
    ...(opportunityCost && { opportunityCost }),
    actionId: behavioral.actionId,
  };

  const safetyNeed = behavioral.reasonIds.includes(
    'confirmed_safety_need',
  );

  if (financial.status === 'risky') {
    const provisionalUpfrontRisk = resilience?.upfrontPaymentEvidence === 'provisional' &&
      resilience.status === 'potential_vulnerability';
    return {
      ...base,
      outcome: financial.estimated || provisionalUpfrontRisk || behavioral.outcome === 'unclear_need'
        ? 'should_wait'
        : 'do_not_buy_now',
      actionId: safetyNeed
        ? 'find_affordable_safe_alternative'
        : 'protect_financial_obligations',
    };
  }

  // Only confirmed terms can upgrade a purchase recommendation.
  if (financial.estimated) return base;

  if (behavioral.outcome === 'not_needed') {
    return base;
  }

  if (behavioral.outcome === 'unclear_need') {
    return base;
  }

  if (financial.status === 'limited') {
    return {
      ...base,
      outcome: 'should_wait',
      actionId: safetyNeed
        ? 'find_affordable_safe_alternative'
        : 'build_purchase_budget',
    };
  }

  if (behavioral.outcome === 'can_wait') {
    return base;
  }

  const unresolvedProductIssue =
    behavioral.unresolvedConflict ||
    behavioral.reasonIds.includes('product_fit_limitation') ||
    behavioral.reasonIds.includes('product_quality_or_fit_uncertain') ||
    behavioral.reasonIds.includes('impulse_risk_present');

  if (unresolvedProductIssue) {
    return base;
  }

  if (resilience?.status === 'confirmed_vulnerability' && resilience.finding !== null) {
    return {
      ...base,
      outcome: 'should_wait',
      actionId: safetyNeed ? 'find_affordable_safe_alternative' : 'build_purchase_budget',
    };
  }

  if (financial.status === 'not_assessed' || financial.status === 'insufficient_data' ||
      resilience?.paymentEvidence === 'provisional') {
    return base;
  }

  return {
    ...base,
    outcome: 'worth_buying',
    actionId: 'purchase_within_budget',
  };
}
