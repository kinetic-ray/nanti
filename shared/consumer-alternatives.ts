import type { Currency } from './wishlist.js';

export type ConsumerAlternativeOutcome =
  | 'ranked'
  | 'unavailable'
  | 'no_eligible_alternatives'
  | 'no_financially_appropriate_alternatives'
  | 'insufficient_financial_evidence'
  | 'insufficient_product_evidence'
  | 'no_material_improvement'
  | 'inappropriate_context';
export interface ConsumerAlternative {
  id: string;
  title: string;
  priceMinor: number;
  currency: Currency;
  image?: string;
  destination: string;
  reason: string;
  note?: string;
  financialStatus: 'within_assessed_budget';
}
export interface ConsumerAlternatives {
  outcome: ConsumerAlternativeOutcome;
  message?: string;
  alternatives: ConsumerAlternative[];
}
