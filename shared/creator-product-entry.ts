import { safeImportUrl } from './product-import.js';

export function affiliateDestination(value: string) {
  const input = value.trim();
  if (!/^https:\/\/[^/]/iu.test(input) || input.slice(8).split(/[/?#]/u, 1)[0]?.includes('@')) return null;
  const url = safeImportUrl(input);
  return url?.protocol === 'https:' ? input : null;
}

export function normalizeCreatorPrice(raw: string, language: 'id' | 'en') {
  const value = raw.trim().replace(/^(?:Rp|IDR|USD|\$)\s*/iu, '').replace(/[\u00a0\u202f ]/gu, '');
  const decimal = language === 'id' ? ',' : '.';
  const grouping = language === 'id' ? '.' : ',';
  const dot = value.lastIndexOf('.');
  const comma = value.lastIndexOf(',');
  if (dot >= 0 && comma >= 0) {
    const mark = dot > comma ? '.' : ',';
    const [whole, fraction, ...extra] = value.split(mark);
    const groups = whole!.split(mark === '.' ? ',' : '.');
    if (extra.length || !groups.slice(1).every(group => /^\d{3}$/u.test(group))) return value + '!';
    return groups.join('') + '.' + fraction;
  }
  if (!value.includes(grouping)) return value.replace(decimal, '.');
  const parts = value.split(grouping);
  if (parts.length === 2 && /^[0-9]{1,2}$/u.test(parts[1]!)) return parts.join('.');
  if (parts.slice(1).every(part => /^\d{3}$/u.test(part))) return parts.join('');
  return value.replace(grouping, '!');
}

export function productPriceMinor(value: string): number | null | undefined {
  if (!value.trim()) return null;
  const match = /^(\d{1,8})(?:\.(\d{0,2}))?$/u.exec(value);
  if (!match) return undefined;
  const minor = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  return minor <= 2147483647 ? minor : undefined;
}
