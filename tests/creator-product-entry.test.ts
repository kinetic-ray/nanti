import { describe, expect, it } from 'vitest';
import { affiliateDestination, productPriceMinor, normalizeCreatorPrice } from '../shared/creator-product-entry.js';
import { validateCreatorPhoto } from '../src/creator-photo.js';

describe('Creator product entry', () => {
  it('validates affiliate destinations without rewriting tracking parameters', () => {
    const url = 'https://shope.ee/fixture?deep=one%2Btwo&affiliate_id=0008&campaign=run%2006';
    expect(affiliateDestination(url)).toBe(url);
    expect(affiliateDestination('https://example.com/item?ref=studio')).toBe('https://example.com/item?ref=studio');
    for (const unsafe of ['http://example.com', 'https://user:password@example.com', 'https://@example.com', 'javascript:alert(1)']) {
      expect(affiliateDestination(unsafe)).toBeNull();
    }
  });

  it('keeps empty and zero prices distinct and uses exact minor units', () => {
    expect(productPriceMinor('')).toBeNull();
    expect(productPriceMinor('0')).toBe(0);
    expect(productPriceMinor(normalizeCreatorPrice('Rp 12.345,67', 'id'))).toBe(1234567);
    expect(productPriceMinor(normalizeCreatorPrice('12,345.67', 'en'))).toBe(1234567);
    expect(productPriceMinor(normalizeCreatorPrice('-10', 'id'))).toBeUndefined();
    expect(productPriceMinor('21474836.47')).toBe(2147483647);
    expect(productPriceMinor('21474836.48')).toBeUndefined();
  });

  it('rejects oversized raster headers before decoding', async () => {
    const bytes = new Uint8Array(24);
    bytes.set([137, 80, 78, 71]);
    bytes.set(new TextEncoder().encode('IHDR'), 12);
    const header = new DataView(bytes.buffer);
    header.setUint32(16, 10000);
    header.setUint32(20, 9000);
    await expect(validateCreatorPhoto(new Blob([bytes], { type: 'image/png' }))).rejects.toThrow('40 megapixels');
  });
});
