import { getAnswer } from './evidence-engine.js';
import type { QuestionId } from './question-registry.js';
import type { DecisionSession, MotivationId } from './types.js';

// Order by the next fact that could change the user's action. The first
// unanswered question wins. A reported unknown is evidence of uncertainty.
export function interviewCandidates(session: DecisionSession, main: MotivationId): QuestionId[] {
  const answer = (id: QuestionId) => getAnswer(session, id);
  const condition = answer('condition');
  const comfort = answer('comfort_safety');
  const delay = answer('delay_consequence');
  const fit = answer('product_fit');
  const safety = condition === 'unsafe' || comfort === 'safety' || comfort === 'both';
  const safetyCleared = answer('safety_detail') === 'preventive' ||
    getAnswer(session, 'clarify_safety') === 'preventive';
  const safetyConfirmed = answer('safety_detail') === 'experienced' ||
    answer('safety_detail') === 'potential' || getAnswer(session, 'clarify_safety') === 'yes';
  const candidates: QuestionId[] = [];
  const addOptional = (...questions: QuestionId[]) => {
    if (session.interviewFitFirst) {
      candidates.push('product_fit');
      if (fit === 'mismatch' || fit === 'partial') return;
    }
    candidates.push(...questions);
  };

  if (safety) candidates.push('safety_detail');
  if (answer('alternatives') === 'free_equivalent' && (!safety || safetyCleared || safetyConfirmed)) {
    return candidates;
  }

  switch (main) {
    case 'replacement':
      candidates.push('condition');
      if (condition === 'good') {
        candidates.push('additional_benefit');
        if (answer('additional_benefit') !== 'similar') candidates.push('delay_consequence');
      } else if (condition === 'broken' || condition === 'problematic' || condition === 'uncomfortable') {
        candidates.push('alternatives', 'delay_consequence');
        if (condition === 'problematic' && delay !== 'none') {
          candidates.push('repair');
          if (answer('repair') === 'yes') candidates.push('repair_willingness');
        }
        if (condition !== 'broken' && (delay === 'discomfort' || delay === 'unknown') &&
          answer('repair_willingness') !== 'accepted') {
          addOptional('problem_frequency');
        }
      }
      break;
    case 'functional':
      candidates.push('impact', 'ownership');
      if (answer('ownership') === 'insufficient') candidates.push('condition');
      if (answer('ownership') === 'adequate' || answer('ownership') === 'multiple') {
        candidates.push('additional_benefit');
      } else {
        candidates.push('alternatives');
      }
      candidates.push('delay_consequence');
      break;
    case 'comfort_safety':
      candidates.push('comfort_safety');
      if (comfort === 'discomfort') {
        candidates.push('alternatives', 'delay_consequence');
        addOptional('problem_frequency');
      }
      if (comfort === 'comfort') {
        candidates.push('delay_consequence');
        addOptional('usage_frequency');
      }
      break;
    case 'personal_satisfaction':
      candidates.push('personal_value');
      if (answer('personal_value') === 'reward') {
        candidates.push('reward_planning');
        if (answer('reward_planning') && answer('reward_planning') !== 'planned') candidates.push('reward_meaning');
      } else if (answer('personal_value') === 'appearance') {
        addOptional('desire_duration');
      }
      break;
    case 'hobby_collection':
      candidates.push('hobby_activity');
      if (answer('hobby_activity') === 'new' || answer('hobby_activity') === 'returning') {
        addOptional('hobby_experience', 'desire_duration');
      }
      break;
    case 'gift':
      candidates.push('gift_fit', 'gift_timing');
      break;
    case 'external_influence': {
      candidates.push('external_trigger', 'impact');
      const trigger = answer('external_trigger');
      if (trigger === 'promotion') candidates.push('promotion_dependency');
      if (trigger === 'social') candidates.push('social_influence');
      if (trigger === 'scarcity') candidates.push('scarcity');
      if (answer('impact') === 'disruption') candidates.push('alternatives', 'delay_consequence');
      if (answer('impact') === 'personal') candidates.push('personal_value');
      break;
    }
    case 'unclear':
      candidates.push('impact');
      if (answer('impact') === 'disruption') candidates.push('ownership', 'alternatives', 'delay_consequence');
      if (answer('impact') === 'functional') candidates.push('ownership', 'delay_consequence');
      if (answer('impact') === 'comfort') candidates.push('comfort_safety');
      if (answer('impact') === 'personal') candidates.push('personal_value');
      if (answer('ownership') === 'insufficient') candidates.push('condition');
      break;
  }

  if (safety && !safetyCleared) candidates.push('alternatives');
  if (delay === 'unknown') candidates.push('need_timing');

  const fitUnnecessary = (
    (!safety && answer('repair_willingness') === 'accepted') ||
    (!safety && (condition === 'good' || answer('ownership') === 'adequate') &&
      (answer('additional_benefit') === 'similar' ||
        (delay === 'none' && answer('additional_benefit') === 'appearance')) &&
      answer('impact') !== 'disruption') ||
    (main === 'external_influence' && answer('promotion_dependency') === 'no' && answer('impact') === 'unknown') ||
    (main === 'unclear' && answer('impact') === 'unknown') ||
    (main === 'gift' && answer('gift_timing') === 'future')
  );

  if (!fitUnnecessary) candidates.push('product_fit');
  return candidates;
}
