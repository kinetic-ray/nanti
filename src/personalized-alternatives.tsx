import { useEffect, useRef, useState } from 'react';
import type { ConsumerAlternatives } from '../shared/consumer-alternatives.js';
import type { DecisionSession, PurchaseTerms } from '../shared/decision-engine/index.js';
import { accountVerification, api, sessionInvalidated, onFinancialProfileChange } from './api.js';
import { useLocale } from './locale.js';

type State = 'idle' | 'loading' | 'error' | ConsumerAlternatives;
export function PersonalizedAlternatives({
  listId,
  itemId,
  session,
  method,
}: {
  listId: string;
  itemId: string;
  session: DecisionSession;
  method: PurchaseTerms['method'];
}) {
  const { language, money } = useLocale();
  const copy = (id: string, en: string) => (language === 'id' ? id : en);
  const [state, setState] = useState<State>('idle');
  const active = useRef<AbortController | null>(null);
  useEffect(() => {
    function invalidate() {
      active.current?.abort();
      active.current = null;
      setState('idle');
    }
    const hidden = () => {
      if (document.visibilityState === 'hidden') invalidate();
    };
    const unsubscribe = onFinancialProfileChange(invalidate);
    window.addEventListener(sessionInvalidated, invalidate);
    window.addEventListener('pagehide', invalidate);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      active.current?.abort();
      active.current = null;
      unsubscribe();
      window.removeEventListener(sessionInvalidated, invalidate);
      window.removeEventListener('pagehide', invalidate);
      document.removeEventListener('visibilitychange', hidden);
    };
  }, []);
  async function load() {
    if (active.current) return;
    const controller = new AbortController();
    const scope = accountVerification()?.scope ?? null;
    let responseScope: string | null = null;
    active.current = controller;
    setState('loading');
    const timeout = window.setTimeout(() => controller.abort(), 10000);
    try {
      const result = await api<ConsumerAlternatives>('/recommendations/alternatives/v2', {
        method: 'POST',
        data: { wishlistId: listId, itemId, session, method, language },
        signal: controller.signal,
        onHeaders: (headers) => {
          responseScope = headers.get('X-Nanti-Session-Scope');
        },
      });
      if (active.current === controller)
        setState((accountVerification()?.scope ?? null) === scope && responseScope === scope ? result : 'idle');
    } catch {
      if (active.current === controller) setState('error');
    } finally {
      clearTimeout(timeout);
      if (active.current === controller) active.current = null;
    }
  }
  return (
    <section
      className="decision-v2-group alternative-recommendations personalized-alternatives"
      aria-label={copy('Pilihan lain', 'Alternatives')}
    >
      {state === 'idle' ? (
        <button type="button" onClick={load}>
          {copy('Bandingkan pilihan lain', 'Compare alternatives')}
        </button>
      ) : state === 'loading' ? (
        <p role="status">{copy('Sedang membandingkan pilihan…', 'Comparing alternatives…')}</p>
      ) : state === 'error' ? (
        <>
          <p role="status">{copy('Pilihan lain belum bisa dimuat.', 'Alternatives couldn’t be loaded.')}</p>
          <button type="button" onClick={load}>
            {copy('Coba lagi', 'Try again')}
          </button>
        </>
      ) : state.outcome === 'ranked' ? (
        <>
          <h4>{copy('Pilihan lain untukmu', 'Alternatives for you')}</h4>
          <p className="hint">
            {copy(
              'Pilihan ini sesuai dengan anggaran yang dinilai.',
              'These options fit your assessed budget.',
            )}
          </p>
          <ul>
            {state.alternatives.map((card) => (
              <li key={card.id}>
                {card.image && (
                  <img
                    loading="lazy"
                    src={card.image}
                    width="64"
                    height="64"
                    alt=""
                    referrerPolicy="no-referrer"
                  />
                )}
                <h5>{card.title}</h5>
                <p>{money(card.priceMinor, card.currency)}</p>
                <p>
                  <strong>{card.reason}</strong>
                </p>
                {card.note && <p>{card.note}</p>}
                <a href={card.destination} target="_blank" rel="noopener noreferrer">
                  {copy('Lihat produk', 'View product')}
                </a>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p role="status">{state.message}</p>
      )}
    </section>
  );
}
