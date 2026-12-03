import type { AboutBlock } from './creator-blocks.js';

export type CreatorWebsitePage = 'home' | 'about' | 'shop';

// The bare storefront address stays an alias for Shop.
export const creatorWebsitePattern = /^\/store\/([^/]+)(?:\/(home|about|shop))?\/?$/u;

export function matchCreatorWebsite(pathname: string): { handle: string; page: CreatorWebsitePage } | null {
  const match = creatorWebsitePattern.exec(pathname);
  if (!match?.[1]) return null;
  return { handle: match[1], page: (match[2] ?? 'shop') as CreatorWebsitePage };
}

export type LegacyCreatorAboutBlock = { title?: string } & (
  | { type: 'introduction' | 'text'; text: string }
  | { type: 'gallery'; images: { src: string; alt: string }[] }
  | { type: 'links'; links: { label: string; url: string }[] }
  | { type: 'timeline'; entries: { label: string; text: string }[] }
  | { type: 'faq'; entries: { question: string; answer: string }[] }
);
export type CreatorAboutBlock = LegacyCreatorAboutBlock | AboutBlock;


export type CreatorSocialLink = {
  id: string;
  label: string;
  url: string;
};

export type CreatorWebsiteContent = {
  version: 1;
  tagline: string;
  biography: string;
  socialLinks: CreatorSocialLink[];
  about: CreatorAboutBlock[];
};

export type CreatorIdentity = Pick<CreatorWebsiteContent, 'tagline' | 'biography' | 'socialLinks'>;

export type SavedCreatorContent = { content: CreatorWebsiteContent; revision: string | null };

export function creatorIdentity({ tagline, biography, socialLinks }: CreatorIdentity): CreatorIdentity {
  return { tagline, biography, socialLinks };
}

export function emptyCreatorWebsiteContent(): CreatorWebsiteContent {
  return {
    version: 1,
    tagline: '',
    biography: '',
    socialLinks: [],
    about: [],
  };
}


export type CreatorIdentityDraft = {
  version: 2;
  baseRevision: string | null | 'unknown';
  identity: CreatorIdentity;
  removedLinks: { link: CreatorSocialLink; index: number }[];
  legacyAbout?: CreatorAboutBlock[];
};
