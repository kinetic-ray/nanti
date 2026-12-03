import { useId, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import type { StorefrontProduct } from '../shared/creator-catalog.js';
import type { CreatorDesign } from '../shared/creator-design.js';
import { formatPrice } from '../shared/wishlist.js';
import { CreatorProductDialog, CreatorProductTile } from './creator-product-tile.js';
import { useLocale } from './locale.js';

export type CreatorShopFilters = { search: string; category: string; sort?: 'name' | 'price' };

const normalized = (value: string) => value.toLocaleLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export function CreatorShop({ name, products, design, filters, onFilter, productId, onCloseProduct,
  collectionName, collectionDescription, collectionLinks }: {
  name: string; products: StorefrontProduct[]; design: CreatorDesign; filters: CreatorShopFilters;
  onFilter: (filters: CreatorShopFilters) => void; productId: string | null; onCloseProduct: () => void;
  collectionName?: string; collectionDescription?: string; collectionLinks?: ReactNode;
}) {
  const { language, locale } = useLocale();
  const id = language === 'id';
  const instance = useId();
  const searchFieldId = instance + '-search';
  const listingId = instance + '-products';
  const [openProduct, setOpenProduct] = useState<string | null>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const collections = [...new Set(products.map(product => product.category).filter(Boolean))];
  const active = collections.includes(filters.category) ? filters.category : 'all';
  const search = filters.search;
  const query = normalized(search);
  const exactCategory = collections.find(category => normalized(category) === query);
  const results = products.filter(product => {
    if (active !== 'all' && product.category !== active) return false;
    if (!query) return true;
    if (exactCategory) return product.category === exactCategory;
    return [product.title, product.description, product.category].some(value => normalized(value).includes(query));
  });
  if (filters.sort === 'name') results.sort((a, b) => a.title.localeCompare(b.title, locale));
  if (filters.sort === 'price') results.sort((a, b) => {
    if (a.priceMinor == null || b.priceMinor == null) return Number(a.priceMinor == null) - Number(b.priceMinor == null);
    return (a.currency ?? '').localeCompare(b.currency ?? '') || a.priceMinor - b.priceMinor;
  });
  const labelCount = results.length + (id ? ' produk' : results.length === 1 ? ' product' : ' products');
  const selectedProduct = products.find(item => item.id === (openProduct ?? productId));
  const selected = selectedProduct ? { ...selectedProduct, photo: selectedProduct.image,
    price: selectedProduct.priceMinor != null && selectedProduct.currency ? formatPrice(selectedProduct.priceMinor, selectedProduct.currency, locale) : '' } : undefined;
  const style = { '--sf-accent': design.accent, '--sf-columns': design.columns } as CSSProperties;
  const filter = (search: string, category: string) => onFilter({ ...filters, search, category: category === 'all' ? '' : category });
  function closeProduct() {
    setOpenProduct(null);
    if (productId) onCloseProduct();
    (trigger.current ?? searchInput.current)?.focus({ preventScroll: true });
  }

    return <div className={`storefront cw-shop storefront-theme-${design.colorPreset} storefront-layout-${design.layoutPreset}`} style={style}>
      <div className="cw-container">
        <header className="cw-section cw-shop-header">
          <p className="cw-kicker">{collectionName ? (id ? 'Koleksi pilihan' : 'Curated collection') : (id ? 'Etalase' : 'Shop')}</p>
          <h1 className="cw-heading cw-heading-page">{collectionName || name}</h1>
          {collectionDescription && <p className="cw-description cw-curated-description">{collectionDescription}</p>}
        </header>
        {collectionLinks}
        {design.sections.includes('products') && <section className="cw-shop-listing" aria-labelledby={listingId}>
          <div className="cw-shop-toolbar">
            <div className="cw-shop-search" role="search">
              <label htmlFor={searchFieldId}>{id ? 'Cari produk' : 'Search products'}</label>
              <div className="cw-search-row">
                <input ref={searchInput} id={searchFieldId} type="search" value={search}
                  placeholder={id ? 'Nama produk atau kategori' : 'Product or category name'} autoComplete="off"
                  onChange={event => filter(event.target.value, active)} />
                {search && <button type="button" aria-label={id ? 'Hapus pencarian' : 'Clear search'}
                  onClick={() => { filter('', active); searchInput.current?.focus(); }}>×</button>}
              </div>
            </div>
            <label className="cw-shop-sort">{id ? 'Urutkan' : 'Sort by'}
              <select value={filters.sort ?? ''} onChange={event => onFilter({
                ...filters, sort: event.target.value === 'name' ? 'name' : event.target.value === 'price' ? 'price' : undefined,
              })}>
                <option value="">{collectionName ? (id ? 'Urutan koleksi' : 'Collection order') : (id ? 'Pilihan kreator' : 'Creator order')}</option>
                <option value="name">{id ? 'Nama A–Z' : 'Name A–Z'}</option>
                <option value="price">{id ? 'Harga per mata uang' : 'Price by currency'}</option>
              </select>
            </label>
          </div>
          {collections.length > 0 && <div className="cw-shop-filters" role="group" aria-label={id ? 'Filter kategori' : 'Filter categories'}>
            <button type="button" aria-pressed={active === 'all'} onClick={() => filter(search, 'all')}>{id ? 'Semua' : 'All'}</button>
            {collections.map(collection => <button type="button" key={collection} aria-pressed={active === collection}
              onClick={() => filter(search, collection)}>{collection}</button>)}
          </div>}
          <div className="cw-shop-results">
            <h2 id={listingId} className="cw-heading cw-heading-section">{query ? (id ? 'Hasil pencarian' : 'Search results')
              : active !== 'all' ? active : (id ? 'Daftar produk' : 'Products')}</h2>
            <span role="status">{labelCount}</span>
          </div>
          {results.length > 0 ? <div className="cw-product-grid cw-shop-grid" data-count={Math.min(results.length, 5)}
            data-last-alone={results.length > design.columns && results.length % design.columns === 1}>
            {results.map(product => <CreatorProductTile key={product.id} product={product} shop
              showPrices={design.showPrices} showCategories={design.showCategories}
              action={<button className="cw-button cw-button-secondary" type="button"
                aria-label={(id ? 'Lihat produk ' : 'View product ') + product.title}
                onClick={event => { trigger.current = event.currentTarget; setOpenProduct(product.id); }}>
                {id ? 'Lihat produk' : 'View product'} <span aria-hidden="true">↗</span>
              </button>} />)}
          </div> : <div className="cw-shop-empty" role="status">
            <p>{products.length === 0 ? (id ? 'Belum ada produk.' : 'No products yet.')
              : id ? 'Tidak ada produk yang cocok. Coba kode atau nama koleksi lain.' : 'No matching products. Try another code or collection name.'}</p>
            {(query || active !== 'all') && <button className="cw-button cw-button-secondary" type="button" onClick={() => filter('', 'all')}>{id ? 'Hapus filter' : 'Clear filters'}</button>}
          </div>}
        </section>}
      </div>
      {selected?.url && <CreatorProductDialog key={selected.id} product={selected} close={closeProduct} showPrices={design.showPrices} website />}
    </div>;
}
