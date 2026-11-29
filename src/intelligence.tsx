import { useRef, useState } from 'react';
import type { ScreeningAnswers } from '../shared/screening.js';
import type { Item, Wishlist, WishlistSummary } from '../shared/wishlist.js';
import { Dialog } from './forms.js';
import { GuidedPurchaseDecision } from './guided-purchase-decision.js';
import { PurchaseTiming } from './purchase-timing.js';
import { ValueRanker } from './value-ranker.js';
import { useLocale } from './locale.js';
import { BuyLink } from './buy-link.js';
import { Icon, ProductMedia } from './visual.js';
import { safeProductUrl } from '../shared/wishlist.js';
import { PriceDetails } from './price-tools.js';
import { preferenceStepTitles, ProductPreferenceFlow, ProductPreferenceSummary } from './product-preferences.js';
import type { PreferenceStep, ProductPreferencesSaved } from './product-preferences.js';

export type IntelligenceSelection =
  | { kind: 'product'; item: Item; initialTool?: 'decision' }
  | { kind: 'comparison' }
  | { kind: 'timing' };

export type IntelligenceDrafts = { impulse: Map<string, ScreeningAnswers> };

export function PurchaseTools({ list, lists, selection, close, drafts, onPriceUpdate, onPreferencesSaved }: {
  list: Wishlist; lists: WishlistSummary[]; selection: IntelligenceSelection; close: () => void; drafts: IntelligenceDrafts; onPriceUpdate: () => void;
  onPreferencesSaved: ProductPreferencesSaved;
}) {
  const path = `/intelligence/wishlists/${list.id}`;
  if (selection.kind === 'comparison') return <ValueRanker list={list} lists={lists} path={path} close={close} />;
  if (selection.kind === 'timing') return <PurchaseTiming list={list} path={path} close={close} />;
  const item = list.items.find(entry => entry.id === selection.item.id) ?? selection.item;
  return <ProductDetails list={list} item={item} path={`${path}/items/${item.id}`} close={close}
    drafts={drafts.impulse} onPriceUpdate={onPriceUpdate} onPreferencesSaved={onPreferencesSaved} initialTool={selection.initialTool} />;
}

function ProductDetails({ list, item, path, close, drafts, onPriceUpdate, onPreferencesSaved, initialTool }: {
  list: Wishlist; item: Item; path: string; close: () => void; drafts: IntelligenceDrafts['impulse']; onPriceUpdate: () => void; initialTool?: 'decision';
  onPreferencesSaved: ProductPreferencesSaved;
}) {
  const { t, money, number, language } = useLocale();
  const [tool, setTool] = useState<'decision' | 'prices' | null>(initialTool ?? null);
  const [preferenceStep, setPreferenceStep] = useState<PreferenceStep | null>(null);
  const [savingPreferences, setSavingPreferences] = useState(false);
  const editPreferences = useRef<HTMLButtonElement>(null);
  const merchant = item.url ? safeProductUrl(item.url) : null;
  const title = preferenceStep ? t(preferenceStepTitles[preferenceStep])
    : tool === 'decision' ? (language === 'id' ? 'Pertimbangkan beli' : 'Help me decide') : item.name;
  return <Dialog title={title} busy={savingPreferences} close={close} focusHeading focusTitleOnChange={preferenceStep !== null}
    className={preferenceStep ? 'product-preference-dialog' : 'decision product-dialog'}>
    {preferenceStep ? <ProductPreferenceFlow item={item} listId={list.id} currency={list.currency}
      step={preferenceStep} setStep={setPreferenceStep} busy={savingPreferences} onBusy={setSavingPreferences} onSaved={onPreferencesSaved}
      close={close} editing skip={() => {
        setPreferenceStep(null);
        requestAnimationFrame(() => editPreferences.current?.focus());
      }} /> : tool === 'decision' ? <GuidedPurchaseDecision list={list} item={item} close={() => setTool(null)} /> : <>
    <div className="product-overview">
      <ProductMedia item={item} listId={list.id} />
      <div className="product-facts">
        <p className="hint">{list.name}</p>
        <strong>{item.priceMinor === null ? t('Price unknown') :
          money((BigInt(item.priceMinor) * BigInt(item.quantity)).toString(), list.currency)}</strong>
        <p className="hint">{t('Qty {n}', { n: number(item.quantity) })}
          {item.priceMinor !== null && item.quantity > 1 &&
            ` · ${t('{price} each', { price: money(item.priceMinor, list.currency) })}`}</p>
        {merchant && <span className="merchant">{merchant.hostname.replace(/^www\./u, '')}</span>}
      </div>
    </div>
    <BuyLink key={item.url ?? item.id} listId={list.id} item={item} />
    <section className="product-preference-details">
      <h3>{t('Product preferences')}</h3>
      <ProductPreferenceSummary preferences={item.productPreferences} category={item.productPreferenceCategory} />
      <button ref={editPreferences} type="button" onClick={() => setPreferenceStep('selection')}>{t('Edit preferences')}</button>
    </section>
    <h3 className="product-decision-title">{t('Purchase decisions')}</h3>
    <div className="product-decision-tools">
      <button type="button" onClick={() => setTool('decision')}><Icon name="bookmark" />{language === 'id' ? 'Pertimbangkan beli' : 'Help me decide'}<Icon name="arrow" /></button>
      <button type="button" onClick={() => setTool('prices')}><Icon name="bell" />{t('Price history and alerts')}<Icon name="arrow" /></button>
    </div>
    <div className="form-actions detail-footer"><button type="button" onClick={close}>{t('Close')}</button></div>
    {tool === 'prices' && <PriceDetails listId={list.id} item={item} close={() => setTool(null)} onUpdate={onPriceUpdate} />}
    </>}
  </Dialog>;
}
