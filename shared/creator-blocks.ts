import { z } from 'zod';
import { aboutImage, httpsDestination, youtubeVideoId } from './creator-about-content.js';

export const maxAboutBlocks = 20;

const id = z.uuid();
const title = z.string().max(100);
const address = z.string().max(2048);
const image = z.strictObject({ id, src: address, alt: z.string().max(200) });
const link = z.strictObject({ id, label: title, url: address });
const milestone = z.strictObject({ id, label: title, text: z.string().max(1000) });
const question = z.strictObject({ id, question: z.string().max(200), answer: z.string().max(2000) });
const base = { id, version: z.literal(1), hidden: z.boolean(), title };
const narrative = z.string().max(5000);
const unique = (items: { id: string }[]) => new Set(items.map(item => item.id.toLowerCase())).size === items.length;
const ordered = <T extends z.ZodType<{ id: string }>>(schema: T, max: number) =>
  z.array(schema).max(max).refine(unique, 'Duplicate item.');

export const aboutBlockRegistry = {
  introduction: { schema: z.strictObject({ ...base, type: z.literal('introduction'), text: narrative, image: image.nullable() }), initial: { text: '', image: null } },
  story: { schema: z.strictObject({ ...base, type: z.literal('story'), text: narrative }), initial: { text: '' } },
  gallery: { schema: z.strictObject({ ...base, type: z.literal('gallery'), images: ordered(image, 12) }), initial: { images: [] } },
  timeline: { schema: z.strictObject({ ...base, type: z.literal('timeline'), entries: ordered(milestone, 20) }), initial: { entries: [] } },
  faq: { schema: z.strictObject({ ...base, type: z.literal('faq'), entries: ordered(question, 20) }), initial: { entries: [] } },
  links: { schema: z.strictObject({ ...base, type: z.literal('links'), links: ordered(link, 12) }), initial: { links: [] } },
  collaboration: { schema: z.strictObject({ ...base, type: z.literal('collaboration'), text: narrative, contact: link.nullable() }), initial: { text: '', contact: null } },
  featured: { schema: z.strictObject({ ...base, type: z.literal('featured'), productIds: z.array(id).max(12).refine(ids => new Set(ids.map(value => value.toLowerCase())).size === ids.length) }), initial: { productIds: [] } },
  video: { schema: z.strictObject({ ...base, type: z.literal('video'), url: address }), initial: { url: '' } },
};
export type AboutBlockType = keyof typeof aboutBlockRegistry;
const structuralBlock = z.discriminatedUnion('type', [
  aboutBlockRegistry.introduction.schema, aboutBlockRegistry.story.schema, aboutBlockRegistry.gallery.schema,
  aboutBlockRegistry.timeline.schema, aboutBlockRegistry.faq.schema, aboutBlockRegistry.links.schema,
  aboutBlockRegistry.collaboration.schema, aboutBlockRegistry.featured.schema, aboutBlockRegistry.video.schema,
]);
export type AboutBlock = z.infer<typeof structuralBlock>;

export const aboutBlockSchema = structuralBlock.superRefine((block, context) => {
  const require = (valid: unknown, path: (string | number)[]) => {
    if (!valid) context.addIssue({ code: 'custom', path, message: 'Check this field.' });
  };
  const checkImage = (item: z.infer<typeof image>, path: (string | number)[]) => {
    require(aboutImage(item.src), [...path, 'src']);
    require(item.alt.trim(), [...path, 'alt']);
  };
  const checkLink = (item: z.infer<typeof link>, path: (string | number)[]) => {
    require(item.label.trim(), [...path, 'label']);
    require(httpsDestination(item.url), [...path, 'url']);
  };
  if ('text' in block) require(block.text.trim(), ['text']);
  if (block.type === 'introduction' && block.image) checkImage(block.image, ['image']);
  if (block.type === 'gallery') block.images.forEach((item, index) => checkImage(item, ['images', index]));
  if (block.type === 'links') block.links.forEach((item, index) => checkLink(item, ['links', index]));
  if (block.type === 'timeline') block.entries.forEach((entry, index) => {
    require(entry.label.trim(), ['entries', index, 'label']);
    require(entry.text.trim(), ['entries', index, 'text']);
  });
  if (block.type === 'faq') block.entries.forEach((entry, index) => {
    require(entry.question.trim(), ['entries', index, 'question']);
    require(entry.answer.trim(), ['entries', index, 'answer']);
  });
  if (block.type === 'collaboration') {
    require(block.title.trim(), ['title']);
    if (block.contact) checkLink(block.contact, ['contact']);
  }
  if (block.type === 'video') require(youtubeVideoId(block.url), ['url']);
});

export const aboutBlocksSchema = ordered(aboutBlockSchema, maxAboutBlocks);
export const aboutDraftSchema = z.strictObject({
  version: z.literal(1),
  revision: id.nullable(),
  baseline: z.string().regex(/^[a-f\d]{64}$/u),
  blocks: ordered(structuralBlock, maxAboutBlocks),
  removed: z.array(z.strictObject({ block: structuralBlock, index: z.number().int().min(0).max(maxAboutBlocks - 1) })).max(maxAboutBlocks),
}).refine(draft => unique([...draft.blocks, ...draft.removed.map(item => item.block)]));
export type AboutDraft = z.infer<typeof aboutDraftSchema>;

export function newAboutBlock(type: AboutBlockType): AboutBlock {
  return structuralBlock.parse({ id: crypto.randomUUID(), version: 1, hidden: false, title: '', type, ...aboutBlockRegistry[type].initial });
}

export function scrubAboutBlock(block: AboutBlock, clean: (value: string) => string): AboutBlock {
  switch (block.type) {
    case 'introduction': return { ...block, image: block.image && { ...block.image, src: clean(block.image.src) } };
    case 'gallery': return { ...block, images: block.images.map(item => ({ ...item, src: clean(item.src) })) };
    case 'links': return { ...block, links: block.links.map(item => ({ ...item, url: clean(item.url) })) };
    case 'collaboration': return { ...block, contact: block.contact && { ...block.contact, url: clean(block.contact.url) } };
    case 'video': return { ...block, url: clean(block.url) };
    default: return block;
  }
}
