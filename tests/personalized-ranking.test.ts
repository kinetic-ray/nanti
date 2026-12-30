import { describe, expect, it, vi } from 'vitest';
import { rankPersonalizedAlternatives as rank, type PersonalizedRankingInput } from '../server/personalized-ranking.js';
import { productIntelligenceForCandidate } from '../server/product-intelligence.js';
import { buildProductIntelligence, type ProductAttributeInput } from '../shared/product-intelligence/attributes.js';
import { assessFinancialReadiness } from '../shared/decision-engine/financial-assessment.js';

const now = Date.UTC(2026,10,30);
const ram = { attribute: 'memory', operator: 'at_least', value: '16 GB', preference: 'specifications' } as const;
const color = { attribute: 'color', operator: 'equals', value: 'red', preference: 'design' } as const;
const funding = { monthlyIncome: 5000000, monthlyExpenses: 1000000, monthlyDebtPayments: 0, monthlySavings: 500000,
  availableCash: 5000000, protectedReserve: 500000, incomeStability: 'steady' } as const;
function row(id: string, memory?: string, color = 'blue', priceMinor = 10000000, category = 'electronics') {
  const row = { id, title: 'Synthetic model', url: 'https://shopee.co.id/product/12/' + id, category,
    priceMinor, priceVerified: true, priceVerifiedAt: new Date(now), published: true,
    archivedAt: null, productIdentityId: null, currency: 'IDR' };
  const base = productIntelligenceForCandidate(row);
  const scope = { kind: 'listing', lookupKey: base.identity.listing!.lookupKey } as const;
  const source = { kind: 'independently_verified', sourceId: 'fixture-' + id } as const;
  const inputs: ProductAttributeInput[] = [{ attribute: 'category', value: category, scope, source },
    { attribute: 'price', value: {priceMinor, currency:'IDR'}, scope, source: {...source, observedAt: new Date(now).toISOString()} },
    { attribute: 'color', value: color, scope, source }];
  if (memory) inputs.push({ attribute:'memory', value:memory, scope, source });
  return { ...row, evidence:buildProductIntelligence(base.identity, inputs) };
}
function fixture(): PersonalizedRankingInput {
  const original = row('100','8 GB','blue',20000000);
  return { original: { product: {...original.evidence, identity: {...original.evidence.identity, wishlistItemId: original.id}},
    matching: { sourceItemId: original.id, preferences:{ selected:['specifications','design'], primary:'specifications' } } },
    sourceListing:original, asOf:now, financial:funding, quantity:1, expenses:{ essential:1000000,obligation:0,flexible:0,unclassified:0 },
    assessment:{ outcome:'worth_buying', mode:'full', actionId:'purchase_within_budget',
      behavioral:{ version:'2.0.0', outcome:'worth_considering', actionId:'consider', scores:{need:null,personal_value:null,
        urgency:null,impulse:null,product_fit:null,evidence:null}, evidence:[],reasonIds:[],unresolvedConflict:false },
      financial:assessFinancialReadiness(funding,{method:'cash',price:200000}) }, candidates:[row('200','16 GB')],
    mandatory:[ram], preferenceCriteria:[], paymentMethod:'cash' };
}
describe('private personalized alternatives', () => {
  it('requires confirmed improvements and keeps ranking independent of candidate order, commercial priority and price', () => {
    const input=fixture();
    input.mandatory=[]; input.preferenceCriteria=[ram,color];
    input.candidates=[{...row('201','8 GB','red',8000000),priority:999},row('200','16 GB')];
    const result=rank(input);
    expect(result.alternatives).toEqual([{id:'200',position:1},{id:'201',position:2}]);
    expect(rank({...input,candidates:[...input.candidates].reverse()})).toEqual(result);
  });
  it.each([['16 GB','ranked'],['8 GB','no_eligible_alternatives'],[undefined,'insufficient_product_evidence']] as const)(
    'compares a concrete RAM requirement against %s', (memory,outcome) => {
      expect(rank({...fixture(),candidates:[row('200',memory)]}).outcome).toBe(outcome);
    });
  it.each(['missing','cleared','unsure','general'] as const)('keeps %s preferences neutral without a concrete criterion', state => {
    const input=fixture(); input.mandatory=[];
    input.original.matching.preferences=state==='missing'?undefined:{ selected:state==='unsure'?['unsure']:state==='general'?['specifications']:[],primary:null };
    expect(rank(input).outcome).toBe('insufficient_product_evidence');
  });
  it('rejects unavailable, duplicate-original, stale, unsafe and incompatible listings', () => {
    const a=row('201','16 GB');
    for (const r of [{...a,archivedAt:new Date(now)},{...a,published:false},row('100','16 GB'),
      {...a,priceVerifiedAt:new Date(now-8*86400000)},row('202','16 GB','red',10000000,'helmets')]) {
      expect(rank({...fixture(),candidates:[r]}).outcome).toBe('no_eligible_alternatives');
    }
    expect(rank({...fixture(),candidates:[{...a,url:'https://example.org'}]}).alternatives).toEqual([]);
  });
  it('deduplicates listings and validates item and listing evidence bindings', () => {
    const a=row('200','16 GB');
    expect(rank({...fixture(),candidates:[a,{...a,id:'300'}]}).alternatives).toHaveLength(1);
    expect(rank({...fixture(),candidates:[{...a,evidence:row('300','16 GB').evidence}]}).alternatives).toHaveLength(0);
    const input=fixture(); input.original.matching.sourceItemId='someone-else';
    expect(rank(input).assessments).toEqual([]);
  });
  it('checks reserves, budget and payment evidence for every candidate', () => {
    for (const override of [{financial:null},{paymentMethod:'installment' as const},{confirmedBudgetMinor:5},
      {financial:{...funding,availableCash:funding.protectedReserve}}]) {
      expect(rank({...fixture(),...override}).outcome).toBe('no_financially_appropriate_alternatives');
    }
  });
  it('preserves behavioral context and private finances without network access', () => {
    const input=fixture();
    const fetch=vi.spyOn(globalThis,'fetch');
    try {
      const json=JSON.stringify(rank(input));
      for (const field of ['monthlyIncome','availableCash','protectedReserve','safeCash']) expect(json).not.toContain(field);
      input.assessment.behavioral.outcome='unclear_need';
      expect(rank(input).outcome).toBe('inappropriate_context');
      expect(fetch).not.toHaveBeenCalled();
    } finally {fetch.mockRestore();}
  });
  it('preserves a confirmed design trade-off when primary specifications improve', () => {
    const input=fixture(); input.preferenceCriteria=[ram,{...color,value:'blue'}]; input.mandatory=[];
    input.candidates=[row('201','16 GB','red')];
    expect(rank(input).assessments[0]).toMatchObject({ reasons:['primary_improvement'],tradeOffs:[1] });
  });
  it('requires evidence of comparable suitability for a price-only improvement', () => {
    const input=fixture(); input.original.matching.preferences=undefined;
    input.mandatory=[{...ram,value:'8 GB'}];
    expect(rank(input).assessments[0]?.reasons).toContain('comparable_at_lower_price');
    input.original.matching.preferences={selected:['comfort'],primary:'comfort'};
    expect(rank(input).outcome).toBe('no_material_improvement');
  });
  it('returns no confident helmet alternative for design attraction, discomfort and unconfirmed installments', () => {
    const input=fixture(), helmet=row('100',undefined,'blue',120000000,'helmets');
    input.original.product={...helmet.evidence,identity:{...helmet.evidence.identity,wishlistItemId:helmet.id}};
    input.original.matching.preferences={selected:['comfort','design'],primary:'comfort'};
    Object.assign(input,{sourceListing:{...helmet,title:'KYT R2R'}, mandatory:[], paymentMethod:'installment',
      confirmedBudgetMinor:100000000,candidates:[{...row('200',undefined,'red',75000000,'helmets'),title:'KYT R2R alternative'}]});
    expect(rank(input).outcome).toBe('insufficient_product_evidence');
  });
});

describe('owner scope and financial calibration', () => {
  it('returns before reading private assessments for another owner', async () => {
    const { rankOwnedWishlistAlternatives } = await import('../server/personalized-ranking.js');
    const find = vi.fn(async () => null);
    const load = vi.fn(async () => fixture());
    expect(await rankOwnedWishlistAlternatives({ find }, 'other-owner','list','100',load)).toBeNull();
    expect(find).toHaveBeenCalledWith('other-owner','list',{includeProductPreferences:true});
    expect(load).not.toHaveBeenCalled();
  });
  it('reports relief only for confirmed original financial pressure', async () => {
    const { assessFinancialResilience } = await import('../shared/decision-engine/financial-resilience.js');
    const input=fixture();
    const purchase={method:'cash' as const,price:200000};
    input.financial={...funding,availableCash:650000, monthlyExpenses:10000};
    input.expenses={essential:10000,obligation:0,flexible:0,unclassified:0};
    input.assessment.financial=assessFinancialReadiness(input.financial,purchase);
    input.assessment.resilience=assessFinancialResilience(input.financial,purchase,input.assessment.financial,{expenses:input.expenses});
    expect(rank(input).assessments[0]?.reasons).toContain('reduced_financial_pressure');
    input.assessment.financial.estimated=true;
    expect(rank(input).assessments[0]?.reasons).not.toContain('reduced_financial_pressure');
  });
  it('does not classify a provisional installment quote as safe', () => {
    const input=fixture(), candidate=row('200','16 GB');
    input.paymentMethod='installment';
    input.candidates=[{...candidate,installmentQuote:{listingKey:candidate.evidence.identity.listing!.lookupKey,
      quantity:1,observedAt:now,terms:{method:'installment',price:100000,downPayment:0,monthlyPayment:10000,
        months:10,transactionPriceMinor:10000000n,repaymentMinor:10000000n,estimated:true}}}];
    expect(rank(input).outcome).toBe('no_financially_appropriate_alternatives');
  });
  it('keeps unaffordable candidates out even when their suitability improves', () => {
    const input=fixture(); input.confirmedBudgetMinor=12000000;
    input.candidates=[row('200','16 GB'),row('201','32 GB','blue',15000000)];
    expect(rank(input).alternatives).toEqual([{id:'200',position:1}]);
  });
  it('keeps empty catalog and uncertain safety certification distinct', () => {
    const input=fixture();
    expect(rank({...input,candidates:[]}).outcome).toBe('no_eligible_alternatives');
    input.assessment.behavioral.reasonIds=['confirmed_safety_need'];
    input.mandatory=[{attribute:'certification',operator:'includes_all',value:['fixture-standard']}];
    expect(rank(input).alternatives).toHaveLength(0);
  });
});

it('handles contradictory duplicate rows independently of order', () => {
  const candidates = [row('200','16 GB'),row('200','8 GB')];
  const result = rank({...fixture(), candidates});
  expect(result.outcome).toBe('insufficient_product_evidence');
  expect(rank({...fixture(), candidates: candidates.reverse()})).toEqual(result);
});

it('qualifies cash readiness when the reconciled price lacks a verified observation', () => {
  const candidate = row('200','16 GB');
  const {price, ...other} = candidate.evidence.attributes;
  const evidence = {...candidate.evidence, attributes:other};
  expect(price).toBeDefined();
  expect(rank({...fixture(), candidates:[{...candidate,evidence}]}).assessments[0]).toMatchObject({
    disposition:'insufficient_product_evidence', paymentEvidence:'provisional',
  });
});
