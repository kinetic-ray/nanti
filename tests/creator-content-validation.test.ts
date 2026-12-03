import { describe, expect, it } from 'vitest';
import { creatorWebsiteContentSchema } from '../shared/creator-content-validation.js';
import { emptyCreatorWebsiteContent } from '../shared/creator-website.js';

describe('Creator website content', () => {
  it('accepts empty content', () => {
    expect(creatorWebsiteContentSchema.safeParse(
      emptyCreatorWebsiteContent()
    ).success).toBe(true);
  });

  it('rejects unsupported versions', () => {
    expect(creatorWebsiteContentSchema.safeParse({
      ...emptyCreatorWebsiteContent(),
      version: 2,
    }).success).toBe(false);
  });

  it('rejects oversized taglines', () => {
    expect(creatorWebsiteContentSchema.safeParse({
      ...emptyCreatorWebsiteContent(),
      tagline: 'a'.repeat(101),
    }).success).toBe(false);
  });

  it.each([
    'javascript:alert(1)',
    'data:text/html,test',
    'https://user:password@example.com',
  ])('rejects unsafe URL %s', url => {
    expect(creatorWebsiteContentSchema.safeParse({
      ...emptyCreatorWebsiteContent(),
      socialLinks: [{
        id: crypto.randomUUID(),
        label: 'Website',
        url,
      }],
    }).success).toBe(false);
  });

  it('accepts a valid FAQ block', () => {
    expect(creatorWebsiteContentSchema.safeParse({
      ...emptyCreatorWebsiteContent(),
      about: [{
        type: 'faq',
        entries: [{
          question: 'About your recommendations?',
          answer: 'Personally curated products.',
        }],
      }],
    }).success).toBe(true);
  });
});
