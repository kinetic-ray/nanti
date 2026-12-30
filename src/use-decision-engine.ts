import { useMemo, useState } from 'react';

import {
  createDecisionSession,
  setMotivation,
  submitAnswer,
  goBack,
  getNextQuestion,
  resolveBehavioralDecision,
  validateDecisionSession,
  adaptFinancialProfile,
  adaptResilienceExpenses,
  assessFinancialReadiness,
  combineAssessments,
  buildExplanation,
  type DecisionSession,
  type MotivationSelection,
  type FinancialProfileSource,
  type PurchaseTerms,
} from '../shared/decision-engine/index.js';
import { projectCredit } from '../shared/decision-engine/credit-projection.js';
import { assessFinancialResilience } from '../shared/decision-engine/financial-resilience.js';
import { assessOpportunityCost } from '../shared/decision-engine/opportunity-cost.js';

type DecisionEngineOptions = {
  profile: FinancialProfileSource | null;
  interviewFitFirst?: boolean;
  purchase: PurchaseTerms | null;
  language?: 'id' | 'en';
  estimatedPrice?: boolean;
  cashPriceMinor?: bigint | null;
  credit?: Omit<Parameters<typeof projectCredit>[0], 'profile'>;
  lowerRepaymentMinor?: bigint;
};

export function useDecisionEngine({
  profile,
  interviewFitFirst,
  purchase,
  language = 'id',
  estimatedPrice,
  cashPriceMinor,
  credit,
  lowerRepaymentMinor,
}: DecisionEngineOptions) {
  const [session, setSession] = useState<DecisionSession>(
    () => createDecisionSession('interview', interviewFitFirst),
  );

  const next = useMemo(
    () => getNextQuestion(session),
    [session],
  );

  const behavioral = useMemo(() => {
    if (next.status !== 'complete') return null;
    if (!validateDecisionSession(session)) return null;

    return resolveBehavioralDecision(session);
  }, [session, next]);

  const financialInput = useMemo(
    () => adaptFinancialProfile(profile, {
      debtExcludedFromExpenses: true,
      reserveIncludedInCash: false,
    }),
    [profile],
  );

  const financial = useMemo(() => {
    if (!behavioral || !purchase) return null;

    return assessFinancialReadiness(
      financialInput,
      purchase,
    );
  }, [behavioral, financialInput, purchase]);

  const creditProjection = behavioral && credit
    ? projectCredit({ ...credit, profile: financialInput })
    : null;
  const assessment = useMemo(() => {
    if (!behavioral || !financial || !purchase) return null;

    const resilience = assessFinancialResilience(financialInput, purchase, financial, {
      expenses: adaptResilienceExpenses(profile?.expenses ?? null),
      estimatedPrice,
    });
    const opportunityCost = assessOpportunityCost(profile?.additional?.goals ?? null, purchase, {
      aggregateMonthlySavings: financialInput?.monthlySavings,
      cashPriceMinor,
      credit: creditProjection,
      estimatedPrice,
    });
    return combineAssessments(behavioral, financial, resilience, opportunityCost);
  }, [behavioral, financial, financialInput, purchase, profile, estimatedPrice, cashPriceMinor, creditProjection]);

  const explanation = useMemo(
    () => assessment ? buildExplanation(assessment, language) : null,
    [assessment, language],
  );
  const lowerCreditProjection = behavioral && credit && lowerRepaymentMinor !== undefined
    ? projectCredit({ ...credit, repaymentMinor: lowerRepaymentMinor, profile: financialInput })
    : null;

  function selectMotivation(selection: MotivationSelection) {
    setSession(current => setMotivation(current, selection));
  }

  function answer(questionId: string, optionId: string) {
    setSession(current => {
      const currentStep = getNextQuestion(current);

      if (
        currentStep.status !== 'question' ||
        currentStep.question.id !== questionId
      ) {
        return current;
      }

      if (
        !currentStep.question.options.some(
          option => option.id === optionId,
        )
      ) {
        return current;
      }

      return submitAnswer(current, questionId, optionId);
    });
  }

  function back() {
    setSession(current => goBack(current));
  }

  function restart() {
    setSession(createDecisionSession('interview', interviewFitFirst));
  }

  return {
    session,
    next,
    behavioral,
    financialInput,
    financial,
    assessment,
    explanation,
    creditProjection,
    lowerCreditProjection,
    answeredCount:
      session.answers.length + (session.motivation ? 1 : 0),
    hasFinancialProfile: financialInput !== null,
    isComplete: next.status === 'complete',
    selectMotivation,
    answer,
    back,
    restart,
  };
}
