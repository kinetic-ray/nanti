import { describe, expect, it } from 'vitest';
import {
  assessFinancialReadiness, buildExplanation, combineAssessments,
  createDecisionSession, getNextQuestion, priceMinorToRupiah,
  resolveBehavioralDecision, setMotivation, submitAnswer, validateDecisionSession,
  type CombinedOutcome, type DecisionOutcome, type DecisionSession,
  type FinancialInput, type MotivationId, type PurchaseTerms,
} from '../shared/decision-engine/index.js';
import { estimateCredit } from '../shared/decision-engine/credit-estimation.js';
import { creditProviders } from '../shared/decision-engine/credit-rate-registry.js';
import { assessFinancialResilience } from '../shared/decision-engine/financial-resilience.js';

const stable: FinancialInput = {
  monthlyIncome: 12_000_000,
  monthlyExpenses: 5_000_000,
  monthlyDebtPayments: 500_000,
  monthlySavings: 1_000_000,
  availableCash: 30_000_000,
  protectedReserve: 10_000_000,
  incomeStability: 'steady',
};

const profiles: Record<string, FinancialInput> = {
  tight: { ...stable, monthlyIncome: 6_000_000, availableCash: 2_700_000, protectedReserve: 2_500_000 },
  debt: { ...stable, monthlyIncome: 7_000_000, monthlyDebtPayments: 650_000 },
  reserve: { ...stable, availableCash: 5_000_000, protectedReserve: 3_000_000 },
  incomplete: { ...stable, monthlyIncome: null },
  variable: { ...stable, incomeStability: 'variable' },
};

// Multiple outcomes allow legitimate ambiguity about timing or whether the
// evidence warrants a definite deferral. The reason and safety checks still apply.
type Scenario = [
  id: string, product: string, rupiah: number, motivation: MotivationId,
  circumstances: string, questionnaire: string, behavioral: DecisionOutcome[],
  acceptable: CombinedOutcome[], reasons: string[], fixture?: string,
];

const scenarios: Scenario[] = [
  ["A01","SNI full-face helmet",650000,"replacement","Shell cracked in a crash and needed for the daily commute","condition=unsafe safety_detail=potential alternatives=none product_fit=exact",["worth_considering"],["worth_buying"],["confirmed_safety_need"]],
  ["A02","Commuter helmet",1000000,"replacement","Working helmet causes pain on the daily commute","condition=uncomfortable problem_frequency=daily delay_consequence=discomfort product_fit=exact",["worth_considering"],["worth_buying","worth_considering"],["daily_discomfort"],"installment"],
  ["A03","New smartphone",5500000,"replacement","Current phone works normally and the new finish is the only draw","condition=good additional_benefit=appearance delay_consequence=none product_fit=exact",["can_wait","unclear_need"],["can_wait","unclear_need"],["limited_purchase_benefit","unclear_purchase_motivation"]],
  ["A04","Work laptop",7500000,"replacement","Recurring crashes stop paid freelance work and repair is unavailable","condition=problematic problem_frequency=daily repair=no delay_consequence=serious product_fit=exact",["worth_considering"],["worth_buying"],["strong_functional_benefit"]],
  ["A05","Washing machine",2800000,"replacement","Recurring drain fault can be fixed for Rp350000 and repair is acceptable","condition=problematic problem_frequency=weekly repair=yes repair_willingness=accepted delay_consequence=minor product_fit=exact",["not_needed"],["not_needed"],["repair_meets_need"]],
  ["B01","First laptop",6200000,"functional","Owns no laptop and needs one to begin a confirmed remote job","impact=disruption ownership=none delay_consequence=serious product_fit=exact",["worth_considering"],["worth_buying"],["strong_functional_benefit"]],
  ["B02","Second monitor",1850000,"functional","Laptop display works but an extra screen improves daily design work","impact=functional ownership=adequate additional_benefit=efficiency delay_consequence=minor product_fit=exact",["worth_considering"],["worth_buying","worth_considering"],["efficiency_gain","strong_functional_benefit"]],
  ["B03","Professional camera",12000000,"functional","Existing phone meets the needs of occasional family photography","impact=functional ownership=adequate additional_benefit=similar delay_consequence=none product_fit=excessive quality=verified",["can_wait","not_needed"],["can_wait","not_needed"],["existing_item_still_adequate"]],
  ["B04","Work shoes",420000,"functional","No suitable shoes and uniform requires a pair before the first shift","impact=disruption ownership=none delay_consequence=serious product_fit=exact",["worth_considering"],["worth_buying"],["strong_functional_benefit"]],
  ["B05","Second keyboard",430000,"functional","Current keyboard works well and there is no second workstation","impact=unknown ownership=adequate additional_benefit=similar delay_consequence=none product_fit=exact",["can_wait","not_needed"],["can_wait","not_needed"],["existing_item_still_adequate"]],
  ["C01","Ergonomic chair",2100000,"comfort_safety","Current chair causes pain during daily eight-hour shifts","comfort_safety=discomfort problem_frequency=daily product_fit=exact",["worth_considering"],["worth_buying"],["daily_discomfort"]],
  ["C02","Premium headphones",2400000,"personal_satisfaction","Owns working earbuds but listens daily and has wanted this upgrade for a year","personal_value=emotional desire_duration=long_term product_fit=exact",["worth_considering"],["worth_buying"],["strong_personal_value"]],
  ["C03","Personal reward fountain pen",310000,"personal_satisfaction","Planned a modest reward for months after finishing training","personal_value=reward reward_meaning=achievement reward_planning=planned product_fit=exact",["worth_considering"],["worth_buying"],["strong_personal_value"]],
  ["C04","Decorative sculpture",6800000,"personal_satisfaction","Has adequate decor and cannot identify lasting interest or meaningful benefit","personal_value=unknown desire_duration=unknown product_fit=unknown quality=unknown",["unclear_need"],["unclear_need"],["insufficient_evidence","unclear_purchase_motivation"]],
  ["C05","Replacement mattress",3200000,"replacement","Current mattress works but causes discomfort every night","condition=uncomfortable problem_frequency=daily delay_consequence=discomfort product_fit=exact",["worth_considering"],["worth_buying"],["daily_discomfort"]],
  ["D01","Cycling equipment",1600000,"hobby_collection","Existing basic gear works and rider cycles every weekend","hobby_activity=active desire_duration=long_term product_fit=exact",["worth_considering"],["worth_buying"],["strong_personal_value"]],
  ["D02","Professional pottery wheel",8900000,"hobby_collection","Owns no wheel and has never tried pottery","hobby_activity=new desire_duration=recent hobby_experience=unknown product_fit=excessive quality=unknown",["can_wait","unclear_need"],["can_wait","unclear_need"],["limited_purchase_benefit","insufficient_evidence","unclear_purchase_motivation"]],
  ["D03","Birthday batik scarf",375000,"gift","Recipient likes batik and birthday is next weekend","gift_fit=preference gift_timing=soon product_fit=exact",["worth_considering"],["worth_buying"],["strong_personal_value"]],
  ["D04","Viral tumbler",320000,"external_influence","Owns a working bottle and first saw the tumbler in a viral video today","external_trigger=social desire_duration=today social_influence=trend impact=unknown product_fit=exact",["not_needed","unclear_need"],["not_needed","unclear_need"],["impulse_without_clear_benefit","insufficient_evidence","unclear_purchase_motivation"]],
  ["D05","Discounted blender",540000,"external_influence","Existing kitchen equipment suffices and the discount is the only draw","external_trigger=promotion desire_duration=today promotion_dependency=no impact=unknown product_fit=exact",["not_needed"],["not_needed"],["promotion_without_clear_benefit"]],
  ["E01","Work laptop",6200000,"functional","No laptop for a confirmed job and buying now would consume essential living funds","impact=disruption ownership=none delay_consequence=serious product_fit=exact",["worth_considering"],["do_not_buy_now"],["purchase_exceeds_safe_cash"],"tight"],
  ["E02","Concert headphones",650000,"personal_satisfaction","Existing set works but the new sound brings sustained enjoyment and reserves are protected","personal_value=emotional desire_duration=long_term product_fit=exact",["worth_considering"],["worth_buying"],["strong_personal_value"]],
  ["E03","Home office monitor",2400000,"functional","Useful daily and the Rp450000 payment exceeds surplus after other installments","impact=functional ownership=none delay_consequence=minor product_fit=exact",["worth_considering","can_wait"],["do_not_buy_now"],["installment_exceeds_monthly_surplus"],"debt"],
  ["E04","Ergonomic chair",3200000,"comfort_safety","Sufficient account balance but paying would draw Rp1200000 from emergency reserves","comfort_safety=discomfort problem_frequency=daily product_fit=exact",["worth_considering"],["do_not_buy_now"],["purchase_exceeds_safe_cash"],"reserve"],
  ["E05","Work shoes",420000,"functional","No suitable pair for a confirmed job and monthly income is unconfirmed","impact=disruption ownership=none delay_consequence=serious product_fit=exact",["worth_considering"],["worth_considering"],["financial_information_incomplete"],"incomplete"],
  ["F01","Replacement phone",2500000,"replacement","Legacy answers say the current phone is adequate and broken and clarification remains unknown","ownership=adequate condition=broken clarify_ownership=unknown impact=disruption additional_benefit=similar alternatives=none product_fit=exact",["unclear_need","can_wait"],["unclear_need","can_wait"],["unresolved_evidence_conflict"],"legacy"],
  ["F02","Flash-sale rice cooker",400000,"external_influence","Owns a working cooker and sale expiry has no practical consequence","external_trigger=promotion desire_duration=today promotion_dependency=no impact=unknown product_fit=exact",["not_needed"],["not_needed"],["promotion_without_clear_benefit"]],
  ["F03","Work laptop without required GPU",6800000,"replacement","Old laptop is broken and selected model cannot run required work software","condition=broken alternatives=none delay_consequence=serious product_fit=mismatch",["worth_considering"],["worth_considering"],["product_fit_limitation"]],
  ["F04","Daily replacement helmet",1000000,"replacement","Old helmet causes discomfort and user confirmed Rp190000 per month after provider charges were uncertain","condition=uncomfortable problem_frequency=daily delay_consequence=discomfort product_fit=exact",["worth_considering"],["worth_buying"],["daily_discomfort"],"manual"],
  ["F05","Replacement smartphone",2900000,"replacement","User edits broken to good and the only remaining motivation is appearance","condition=good additional_benefit=appearance delay_consequence=none product_fit=exact",["can_wait","unclear_need"],["can_wait","unclear_need"],["limited_purchase_benefit","unclear_purchase_motivation"],"edit"],
];

function answerPath(session: DecisionSession, path: string) {
  for (const entry of path.split(' ')) {
    const [question, option] = entry.split('=') as [string, string];
    expect(getNextQuestion(session)).toMatchObject({ status: 'question', question: { id: question } });
    session = submitAnswer(session, question, option);
    expect(validateDecisionSession(session)).toBe(true);
  }
  expect(getNextQuestion(session).status).toBe('complete');
  return session;
}

function start(primary: MotivationId, legacy = false) {
  return setMotivation(createDecisionSession(legacy ? undefined : 'adaptive'), { primary });
}

function evaluate(scenario: Scenario) {
  const [, , rupiah, motivation, , path, , , , fixture] = scenario;
  const priceMinor = BigInt(rupiah) * 100n;
  const price = priceMinorToRupiah(priceMinor.toString())!;
  expect(price).toBe(rupiah);
  const initial = start(motivation, fixture === 'legacy');
  let session: DecisionSession;
  if (fixture === 'edit') {
    const broken = answerPath(initial, 'condition=broken alternatives=none delay_consequence=serious product_fit=exact');
    const edited = submitAnswer(broken, 'condition', 'good');
    expect(edited.answers).toEqual([{ questionId: 'condition', optionId: 'good' }]);
    session = answerPath(edited, path.split(' ').slice(1).join(' '));
  } else {
    session = answerPath(initial, path);
  }

  const profile = (fixture && profiles[fixture]) || stable;
  const terms: PurchaseTerms = ['installment', 'manual', 'debt'].includes(fixture ?? '')
    ? { method: 'installment', price, downPayment: 0,
        monthlyPayment: fixture === 'debt' ? 450_000 : 190_000, months: 6 }
    : { method: 'cash', price };
  const behavioral = resolveBehavioralDecision(session);
  if (fixture === 'manual') {
    const account = creditProviders.find(provider => provider.id === 'akulaku')!.accounts[0]!;
    expect(estimateCredit({ account, priceMinor, downPaymentMinor: 0n, months: 6 }))
      .toEqual({ kind: 'manual_required' });
    expect(assessFinancialReadiness(profile, {
      method: 'installment', price, downPayment: 0, monthlyPayment: null, months: 6, estimated: true,
    })).toMatchObject({ status: 'insufficient_data', totalPurchaseCost: null });
  }
  const readiness = assessFinancialReadiness(profile, terms);
  return combineAssessments(behavioral, readiness, assessFinancialResilience(profile, terms, readiness));
}

function scenarioById(id: string): Scenario {
  const scenario = scenarios.find(entry => entry[0] === id);
  if (!scenario) throw new Error(`Unknown calibration scenario ${id}`);
  return scenario;
}

describe('Indonesian purchase calibration', () => {
  it.each(scenarios)('%s %s', (...scenario: Scenario) => {
    const [id, , , , , , behavioral, acceptable, reasons] = scenario;
    const result = evaluate(scenario);
    if (process.env.NANTI_CALIBRATION_TRACE === '1') {
      console.log(JSON.stringify({
        id, behavioral: result.behavioral.outcome, scores: result.behavioral.scores,
        final: result.outcome, financial: result.financial.status, action: result.actionId,
        reasons: [...result.behavioral.reasonIds, ...result.financial.reasonIds],
      }));
    }
    expect.soft(behavioral).toContain(result.behavioral.outcome);
    expect.soft(acceptable).toContain(result.outcome);
    expect.soft(reasons.some(reason => result.behavioral.reasonIds.includes(reason)
      || result.financial.reasonIds.includes(reason))).toBe(true);
    expect(buildExplanation(result).action).toBeTruthy();
    if (id === 'F01') {
      expect(result.behavioral.unresolvedConflict).toBe(true);
      expect(result.behavioral.scores.need).toBeNull();
      expect(result.behavioral.scores.urgency).toBeNull();
    }
    if (id === 'F02') expect(result.behavioral.scores.urgency ?? 0).toBeLessThan(3);
    if (id === 'F03') expect(result.actionId).toBe('compare_more_suitable_products');
    if (id === 'F04') expect(result.financial.totalPurchaseCost).toBe(1_140_000);
    if (id === 'E03') expect(result.financial.remainingMonthlySurplus).toBe(-100_000);
    if (id === 'E04') expect(result.financial.remainingCash).toBe(-1_200_000);
    if (id === 'E05') {
      expect(result.financial.status).toBe('insufficient_data');
      expect(result.financial.monthlySurplus).toBeNull();
    }
  });

  it('warns when an estimated payment already exceeds the monthly budget', () => {
    const behavioral = evaluate(scenarioById('B02')).behavioral;
    const financial = assessFinancialReadiness(profiles.debt!, {
      method: 'installment', price: 2_400_000, downPayment: 0,
      monthlyPayment: 450_000, months: 6, estimated: true,
    });
    expect(financial.status).toBe('risky');
    expect(combineAssessments(behavioral, financial).outcome).toBe('should_wait');
  });
});

describe('Decision calibration counterfactuals', () => {
  const cash = { method: 'cash', price: 650_000 } as const;

  it('adding an existing installment cannot improve readiness', () => {
    const terms = { method: 'installment', price: 2_400_000, downPayment: 0, monthlyPayment: 450_000, months: 6 } as const;
    const profile = profiles.debt!;
    expect(assessFinancialReadiness({ ...profile, monthlyDebtPayments: 0 }, terms).status).toBe('affordable');
    expect(assessFinancialReadiness(profile, terms).status).toBe('risky');
  });

  it('improving available cash changes readiness without changing behavioral necessity', () => {
    const scenario = scenarioById('E04');
    const constrained = evaluate(scenario);
    const profile = { ...profiles.reserve!, availableCash: 12_000_000 };
    const ready = combineAssessments(constrained.behavioral, assessFinancialReadiness(profile, {
      method: 'cash', price: scenario[2],
    }));
    expect(ready.outcome).toBe('worth_buying');
    expect(ready.behavioral).toEqual(constrained.behavioral);
  });

  it('confirming a safety concern increases urgency over a precaution alone', () => {
    const compare = (detail: string) => resolveBehavioralDecision(answerPath(start('comfort_safety'),
      `comfort_safety=safety safety_detail=${detail} ${detail === 'potential' ? 'alternatives=none ' : ''}product_fit=exact`));
    expect(compare('potential').scores.urgency).toBeGreaterThan(compare('preventive').scores.urgency ?? 0);
  });

  it('replacing a suitable selection with a mismatch keeps the need and blocks approval', () => {
    const mismatch = scenarioById('F03');
    const suitable: Scenario = [...mismatch];
    suitable[5] = suitable[5].replace('product_fit=mismatch', 'product_fit=exact');
    const before = evaluate(suitable);
    const after = evaluate(mismatch);
    expect(before.outcome).toBe('worth_buying');
    expect(after.outcome).toBe('worth_considering');
    expect(after.behavioral.scores.need).toBe(before.behavioral.scores.need);
    expect(after.financial).toEqual(before.financial);
  });

  it('requires a real consequence for urgency even with the same promotion', () => {
    const noDeadline = scenarioById('F02');
    const deadline: Scenario = [...noDeadline];
    deadline[5] = deadline[5].replace('impact=unknown', 'impact=disruption delay_consequence=serious');
    expect(evaluate(deadline).behavioral.scores.urgency)
      .toBeGreaterThan(evaluate(noDeadline).behavioral.scores.urgency ?? 0);
  });

  it('a working item cannot carry the same replacement need as a broken one', () => {
    const edited = evaluate(scenarioById('F05'));
    const broken = resolveBehavioralDecision(answerPath(start('replacement'),
      'condition=broken alternatives=none delay_consequence=serious product_fit=exact'));
    expect(broken.scores.need).toBeGreaterThan(edited.behavioral.scores.need ?? 0);
    expect(edited.behavioral.evidence.map(item => item.flagId)).not.toContain('replacement_confirmed');
  });

  it('raising the cash price cannot improve affordability', () => {
    const profile = profiles.reserve!;
    expect(assessFinancialReadiness(profile, cash).status).toBe('affordable');
    expect(assessFinancialReadiness(profile, { ...cash, price: 3_200_000 }).status).toBe('risky');
  });

  it('keeps the comfort assessment while allowing more headroom for variable income', () => {
    const behavioral = evaluate(scenarioById('A02')).behavioral;
    const terms = { method: 'installment', price: 1_000_000, downPayment: 0, monthlyPayment: 190_000, months: 6 } as const;
    const financial = assessFinancialReadiness(profiles.variable!, terms);
    expect(financial).toMatchObject({ status: 'limited', reasonIds: ['income_not_steady'] });
    expect(combineAssessments(behavioral, financial)).toMatchObject({ behavioral, outcome: 'should_wait' });
  });

  it('removing financial information preserves uncertainty', () => {
    const behavioral = evaluate(scenarioById('E02')).behavioral;
    expect(combineAssessments(behavioral, assessFinancialReadiness(stable, cash)).outcome).toBe('worth_buying');
    for (const profile of [profiles.incomplete!, null]) {
      const result = combineAssessments(behavioral, assessFinancialReadiness(profile, cash));
      expect(result.outcome).toBe('worth_considering');
      expect(result.financial.monthlySurplus).toBeNull();
      expect(buildExplanation(result).financialNotice).toBeTruthy();
    }
  });

  it('documented personal value supports a purchase even when a promotion introduced it', () => {
    const promoted = scenarioById('F02');
    const meaningful: Scenario = [...promoted];
    meaningful[5] = meaningful[5].replace('impact=unknown', 'impact=personal personal_value=emotional');
    const result = evaluate(meaningful);
    expect(result.behavioral.scores.personal_value)
      .toBeGreaterThan(evaluate(promoted).behavioral.scores.personal_value ?? 0);
    expect(result.behavioral.reasonIds).toContain('strong_personal_value');
  });
});
