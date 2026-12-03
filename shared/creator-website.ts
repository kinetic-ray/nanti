export type CreatorWebsitePage = 'home' | 'about' | 'shop';

// The bare storefront address stays an alias for Shop.
export const creatorWebsitePattern = /^\/store\/([^/]+)(?:\/(home|about|shop))?\/?$/u;

export function matchCreatorWebsite(pathname: string): { handle: string; page: CreatorWebsitePage } | null {
  const match = creatorWebsitePattern.exec(pathname);
  if (!match?.[1]) return null;
  return { handle: match[1], page: (match[2] ?? 'shop') as CreatorWebsitePage };
}

/** Content from a future published website revision. Text is rendered as plain text. */
export type CreatorAboutBlock = { title?: string } & (
  | { type: 'introduction' | 'text'; text: string }
  | { type: 'gallery'; images: { src: string; alt: string }[] }
  | { type: 'links'; links: { label: string; url: string }[] }
  | { type: 'timeline'; entries: { label: string; text: string }[] }
  | { type: 'faq'; entries: { question: string; answer: string }[] }
);
