import { z } from 'zod';
import { aboutBlockSchema, maxAboutBlocks } from './creator-blocks.js';

const safeUrl = z.string().trim().max(2048).refine(value => {
  try {
    const url = new URL(value);
    return /^https:\/\/[^/\\]/iu.test(value) && !/[\\\p{Cc}]/u.test(value) &&
      !value.slice(8).split(/[/?#]/u, 1)[0]?.includes('@') && url.protocol === 'https:' &&
      !url.username && !url.password;
  } catch {
    return false;
  }
}, 'Enter a valid HTTPS link.');

const title = z.string().max(100).optional();
const label = z.string().trim().min(1).max(100);
const aboutLabel = z.string().max(100).refine(value => value.trim().length > 0);
const text = z.string().max(5000);
const aboutUrl = z.string().max(2048).refine(value => safeUrl.safeParse(value).success);

const legacyAboutBlockSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('introduction'),
    title,
    text,
  }),
  z.strictObject({
    type: z.literal('text'),
    title,
    text,
  }),
  z.strictObject({
    type: z.literal('gallery'),
    title,
    images: z.array(z.strictObject({
      src: aboutUrl,
      alt: z.string().max(200),
    })).max(12),
  }),
  z.strictObject({
    type: z.literal('links'),
    title,
    links: z.array(z.strictObject({
      label: aboutLabel,
      url: aboutUrl,
    })).max(12),
  }),
  z.strictObject({
    type: z.literal('timeline'),
    title,
    entries: z.array(z.strictObject({
      label: aboutLabel,
      text: z.string().max(1000),
    })).max(20),
  }),
  z.strictObject({
    type: z.literal('faq'),
    title,
    entries: z.array(z.strictObject({
      question: z.string().max(200).refine(value => value.trim().length > 0),
      answer: z.string().max(2000),
    })).max(20),
  }),
]);
export const creatorAboutBlockSchema = z.union([aboutBlockSchema, legacyAboutBlockSchema]);

const identityFields = {
  tagline: z.string().max(100).trim().refine(value => !/[\r\n]/u.test(value)),
  biography: z.string().max(5000).transform(value => value.replace(/\r\n?/gu, '\n').trim()),
  socialLinks: z.array(z.strictObject({
    id: z.uuid(),
    label: z.string().max(100).pipe(label),
    url: safeUrl,
  })).max(12).refine(links => new Set(links.map(link => link.id.toLowerCase())).size === links.length,
    'Duplicate social link ID.'),
};

export const creatorIdentitySchema = z.strictObject(identityFields);
export const creatorWebsiteContentSchema = z.strictObject({
  version: z.literal(1),
  ...identityFields,
  about: z.array(creatorAboutBlockSchema).max(maxAboutBlocks).refine(blocks => {
    const ids = blocks.flatMap(block => 'id' in block ? [block.id.toLowerCase()] : []);
    return new Set(ids).size === ids.length;
  }),
});


export const maxCreatorContentBytes = 128 * 1024;

export function validateCreatorWebsiteContent(input: unknown) {
  const result = creatorWebsiteContentSchema.safeParse(input);
  if (!result.success) return result;

  const bytes = new TextEncoder().encode(
    JSON.stringify(result.data)
  ).byteLength;

  if (bytes > maxCreatorContentBytes) {
    return {
      success: false as const,
      error: new Error('Creator content exceeds the maximum size.'),
    };
  }

  return result;
}
