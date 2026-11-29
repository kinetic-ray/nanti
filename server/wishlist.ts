import type { Currency, Item, ItemWriteInput, WishlistSummary } from '../shared/wishlist.js';
import type { ProductPreferences } from '../shared/product-preferences.js';

export type ScopedWishlist = WishlistSummary & { items: Item[]; scopeId?: string };
export type WishlistItemMedia = Pick<Item, 'id' | 'url' | 'imageKey' | 'imageRecoveryDisabled'> & {
  scopeId?: string;
  storedImageId?: string | null;
  listingUrl?: string | null;
};

export interface WishlistRepository {
  list(ownerId: string): Promise<WishlistSummary[]>;
  find(ownerId: string, id: string, options?: { includeAttachedImages?: boolean; includeProductPreferences?: boolean }): Promise<ScopedWishlist | null>;
  findItemMedia?(ownerId: string, listId: string, itemId: string): Promise<WishlistItemMedia | null>;
  recoverItemImage?(ownerId: string, listId: string, item: WishlistItemMedia, photo?: Buffer): Promise<string | null>;
  create(ownerId: string, data: { name: string; currency: Currency }, guest?: boolean): Promise<WishlistSummary>;
  rename(ownerId: string, id: string, name: string): Promise<boolean>;
  remove(ownerId: string, id: string): Promise<boolean>;
  addItem(ownerId: string, listId: string, data: ItemWriteInput, requestId?: string, photo?: Buffer,
    publicMetadata?: { title?: string; priceCurrency?: Currency; marketplacePhoto?: boolean; listingUrl?: string }): Promise<boolean>;
  updateItem(ownerId: string, listId: string, id: string, data: ItemWriteInput): Promise<boolean>;
  updateProductPreferences?(ownerId: string, listId: string, id: string, preferences: ProductPreferences): Promise<boolean>;
  removeItem(ownerId: string, listId: string, id: string): Promise<boolean>;
}

export async function readWishlist(repository: WishlistRepository, ownerId: string, id: string) {
  const list = await repository.find(ownerId, id, { includeAttachedImages: true, includeProductPreferences: true });
  if (!list) return null;

  let totalMinor = 0n;
  let unpriced = 0;
  for (const item of list.items) {
    if (item.priceMinor === null) unpriced++;
    else totalMinor += BigInt(item.priceMinor) * BigInt(item.quantity);
  }
  const { id: listId, name, currency, items } = list;
  return { id: listId, name, currency, items, totalMinor: totalMinor.toString(), unpriced };
}
