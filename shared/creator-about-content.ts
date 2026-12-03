import type { AboutBlock } from './creator-blocks.js';
import type { LegacyCreatorAboutBlock } from './creator-website.js';

export function httpsDestination(value: string) {
  const input = value.trim();
  if (!/^https:\/\/[^/\\]/iu.test(input) || /[\\\p{Cc}]/u.test(input) ||
      input.slice(8).split(/[/?#]/u, 1)[0]?.includes('@')) return null;
  return URL.parse(input);
}

export function aboutImage(value: string) {
  const url = httpsDestination(value);
  return url?.hostname === 'images.unsplash.com' && !url.port ? value.trim() : null;
}

export function youtubeVideoId(value: string) {
  const url = httpsDestination(value);
  if (!url || url.port) return null;
  const id = url.hostname === 'youtu.be' ? url.pathname.slice(1)
    : ['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(url.hostname)
      ? url.pathname === '/watch' ? url.searchParams.get('v') : /^\/shorts\/([^/]+)$/u.exec(url.pathname)?.[1]
      : null;
  return id && /^[a-z\d_-]{11}$/iu.test(id) ? id : null;
}

export function editableAboutBlocks(blocks: readonly (LegacyCreatorAboutBlock | AboutBlock)[]): AboutBlock[] {
  const used = new Set(blocks.flatMap(block => 'id' in block ? [block.id.toLowerCase()] : []));
  let sequence = 0;
  const legacyId = () => {
    let next: string;
    do next = '00000000-0000-4000-8000-' + String(++sequence).padStart(12, '0'); while (used.has(next));
    used.add(next);
    return next;
  };
  return blocks.map(block => {
    if ('id' in block) return block;
    const fields = { ...block, id: legacyId(), version: 1 as const, hidden: false, title: block.title ?? '' };
    switch (block.type) {
      case 'introduction': return { ...fields, type: 'introduction', text: block.text, image: null };
      case 'text': return { ...fields, type: 'story', text: block.text };
      case 'gallery': return { ...fields, type: 'gallery', images: block.images.map(item => ({ ...item, id: legacyId() })) };
      case 'links': return { ...fields, type: 'links', links: block.links.map(item => ({ ...item, id: legacyId() })) };
      case 'timeline': return { ...fields, type: 'timeline', entries: block.entries.map(item => ({ ...item, id: legacyId() })) };
      case 'faq': return { ...fields, type: 'faq', entries: block.entries.map(item => ({ ...item, id: legacyId() })) };
    }
  });
}
