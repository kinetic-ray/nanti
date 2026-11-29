import { describe, expect, it } from 'vitest';
import {
  createDecisionSession,
  getNextQuestion,
  resolveBehavioralDecision,
  setMotivation,
  submitAnswer,
  validateDecisionSession,
  type MotivationId,
} from '../shared/decision-engine/index.js';

const start = (primary: MotivationId) =>
  setMotivation(createDecisionSession('adaptive'), { primary });

function answerPath(primary: MotivationId, path: [string, string][]) {
  let session = start(primary);
  for (const [id, option] of path) {
    expect(getNextQuestion(session)).toMatchObject({ status: 'question', question: { id } });
    session = submitAnswer(session, id, option);
    expect(validateDecisionSession(session)).toBe(true);
  }
  expect(getNextQuestion(session).status).toBe('complete');
  return session;
}

describe('adaptive behavioral routing', () => {
  it.each<[MotivationId, [string, string][]]>([
    ['replacement', [['condition', 'broken'], ['alternatives', 'none'], ['delay_consequence', 'serious'], ['product_fit', 'exact']]],
    ['functional', [['impact', 'functional'], ['ownership', 'none'], ['delay_consequence', 'minor'], ['product_fit', 'exact']]],
    ['comfort_safety', [['comfort_safety', 'discomfort'], ['problem_frequency', 'weekly'], ['product_fit', 'exact']]],
    ['personal_satisfaction', [['personal_value', 'confidence'], ['desire_duration', 'long_term'], ['product_fit', 'exact']]],
    ['hobby_collection', [['hobby_activity', 'active'], ['desire_duration', 'long_term'], ['product_fit', 'exact']]],
    ['gift', [['gift_fit', 'preference'], ['gift_timing', 'soon'], ['product_fit', 'exact']]],
    ['external_influence', [['external_trigger', 'promotion'], ['desire_duration', 'today'], ['promotion_dependency', 'no'], ['impact', 'unknown'], ['product_fit', 'exact']]],
    ['unclear', [['impact', 'unknown'], ['desire_duration', 'unknown'], ['product_fit', 'unknown'], ['quality', 'unknown']]],
  ])('%s asks relevant questions before completing', (primary, path) => {
    const result = resolveBehavioralDecision(answerPath(primary, path));
    if (primary === 'unclear') {
      expect(result.outcome).toBe('unclear_need');
      expect(result.scores.need).toBeNull();
      expect(result.scores.product_fit).toBeNull();
    }
    if (['personal_satisfaction', 'hobby_collection', 'gift'].includes(primary)) {
      expect(result.outcome).toBe('worth_considering');
    }
  });

  it('retains safety checks and discards their evidence when the condition changes', () => {
    const session = answerPath('replacement', [
      ['condition', 'unsafe'], ['safety_detail', 'potential'],
      ['alternatives', 'cheaper'], ['product_fit', 'mismatch'],
    ]);
    expect(resolveBehavioralDecision(session).actionId).toBe('find_suitable_safe_alternative');
    const changed = submitAnswer(session, 'condition', 'uncomfortable');
    expect(changed.answers).toEqual([{ questionId: 'condition', optionId: 'uncomfortable' }]);
    expect(getNextQuestion(changed)).toMatchObject({ question: { id: 'problem_frequency' } });
    expect(validateDecisionSession({ ...changed, answers: [...changed.answers, session.answers[1]!] })).toBe(false);
  });

  it('asks for clarification if disruption and delay answers conflict', () => {
    const session = answerPath('functional', [
      ['impact', 'disruption'], ['ownership', 'none'], ['delay_consequence', 'none'],
      ['clarify_impact_delay', 'unknown'], ['product_fit', 'exact'],
    ]);
    expect(resolveBehavioralDecision(session).unresolvedConflict).toBe(true);
  });

  it('asks about safe alternatives even when the risk is confirmed during clarification', () => {
    const session = answerPath('replacement', [
      ['condition', 'unsafe'], ['safety_detail', 'unknown'], ['clarify_safety', 'yes'],
      ['alternatives', 'cheaper'], ['product_fit', 'mismatch'],
    ]);
    expect(resolveBehavioralDecision(session).actionId).toBe('find_suitable_safe_alternative');
  });

  it('recognizes unsafe equipment on the functional route', () => {
    const session = answerPath('functional', [
      ['impact', 'functional'], ['ownership', 'insufficient'], ['condition', 'unsafe'],
      ['safety_detail', 'experienced'], ['alternatives', 'none'], ['product_fit', 'exact'],
    ]);
    const assessment = resolveBehavioralDecision(session);
    expect(assessment.reasonIds).toContain('confirmed_safety_need');
    expect(assessment.scores.urgency).toBe(5);
  });

  it('keeps a free equivalent viable after a breakdown', () => {
    const session = answerPath('replacement', [
      ['condition', 'broken'], ['alternatives', 'free_equivalent'],
      ['delay_consequence', 'none'], ['product_fit', 'exact'],
    ]);
    expect(resolveBehavioralDecision(session)).toMatchObject({
      outcome: 'not_needed',
      actionId: 'use_existing_alternative',
    });
  });

  it('checks timing if the impact of waiting is unclear after a breakdown', () => {
    const session = answerPath('replacement', [
      ['condition', 'broken'], ['alternatives', 'none'], ['delay_consequence', 'unknown'],
      ['need_timing', 'future'], ['product_fit', 'exact'],
    ]);
    expect(resolveBehavioralDecision(session)).toMatchObject({
      outcome: 'can_wait',
      actionId: 'review_closer_to_need',
    });
  });
});
