import type { CreatorDesign } from './creator-design.js';
import type { CreatorAboutBlock, CreatorSocialLink } from './creator-website.js';
import type { Currency } from './wishlist.js';

export type CreatorProductInput = {
  title: string;
  url: string;
  description: string;
  category: string;
  color?: string | null;
  productType?: string | null;
  priceMinor?: number | null;
  currency?: Currency | null;
  featured?: boolean;
};

export type StorefrontProduct = CreatorProductInput & { id: string; image: string | null };
export type CatalogProduct = StorefrontProduct & { published: boolean; live?: boolean; createdAt?: string; editRevision?: number };
export type CreatorCollectionInput = {
  name: string;
  description: string;
  published: boolean;
  coverProductId: string | null;
  productIds: string[];
};
export type CreatorCollection = CreatorCollectionInput & { id: string; revision: number };
export type PublicCreatorCollection = Pick<CreatorCollection, 'id' | 'name' | 'description' | 'productIds'> & { cover: string | null };
export type CreatorCatalog = {
  name: string;
  handle: string;
  publishedDesign: CreatorDesign | null;
  contentRevision: string | null;
  publishedContentRevision: string | null;
  publicationRevision: string;
  hasUnpublishedChanges: boolean;
  products: CatalogProduct[];
  collections?: CreatorCollection[];
};
export type PublicStorefront = {
  name: string;
  design: CreatorDesign;
  products: StorefrontProduct[];
  tagline?: string;
  biography?: string;
  socialLinks?: CreatorSocialLink[];
  about?: CreatorAboutBlock[];
  collections?: PublicCreatorCollection[];
};
