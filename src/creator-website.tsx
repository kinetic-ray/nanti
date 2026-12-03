import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { Menu, X, Package } from 'lucide-react';
import type { PublicStorefront } from '../shared/creator-catalog.js';
import type { CreatorWebsitePage } from '../shared/creator-website.js';
import { formatPrice } from '../shared/wishlist.js';
import { api } from './api.js';
import { creatorAboutSections } from './creator-about.js';
import { CreatorStorefront } from './creator-storefront.js';
import { LanguagePicker, useLocale } from './locale.js';
import { navigateTo } from './navigation.js';
import './creator-website.css';

type PageProps = { handle: string; page: CreatorWebsitePage; search: string };
type ShopFilters = { search: string; category: string };

export function CreatorWebsite(props: PageProps) {
  const { language } = useLocale();
  const [site, setSite] = useState<PublicStorefront>();
  const [error, setError] = useState<'missing' | 'network'>();
  const [retry, setRetry] = useState(0);
  const { handle } = props;

  useEffect(() => {
    const controller = new AbortController();
    void api<PublicStorefront>('/account/creator/storefront/' + handle, { signal: controller.signal }).then(data => {
      if (!controller.signal.aborted) setSite(data);
    }, problem => {
      if (!controller.signal.aborted) setError(problem?.status === 404 ? 'missing' : 'network');
    });
    return () => controller.abort();
  }, [handle, retry]);

  if (site) return <PublishedWebsite {...props} site={site} />;
  const id = language === 'id';
  return <div className="creator-website">
    <main className="cw-main cw-container cw-section" aria-busy={!error}>
      {error ? <>
        <h1 className="cw-heading cw-heading-page">{id ? 'Etalase tidak tersedia' : 'Storefront unavailable'}</h1>
        {error === 'network' && <p className="cw-actions"><button type="button" className="cw-button cw-button-primary" onClick={() => {
          setError(undefined);
          setRetry(value => value + 1);
        }}>{id ? 'Coba lagi' : 'Try again'}</button></p>}
        <a className="cw-button cw-button-text" href="/creator">{id ? 'Kembali ke Nanti Kreator' : 'Back to Nanti Creator'}</a>
      </> : <p role="status">{id ? 'Membuka etalase…' : 'Loading storefront…'}</p>}
    </main>
  </div>;
}

function shopQuery(filters: ShopFilters, product?: string) {
  const query = new URLSearchParams();
  if (filters.search) query.set('q', filters.search);
  if (filters.category) query.set('collection', filters.category);
  if (product) query.set('product', product);
  return query.size ? '?' + query : '';
}

function PublishedWebsite({ handle, page, search, site }: PageProps & { site: PublicStorefront }) {
  const { language } = useLocale();
  const id = language === 'id';
  const base = '/store/' + handle;
  const main = useRef<HTMLElement>(null);
  const previousPage = useRef(page);
  const lastFilters = useRef<ShopFilters>({ search: '', category: '' });
  const params = new URLSearchParams(search);
  const filters = { search: params.get('q') ?? '', category: params.get('collection') ?? '' };
  useLayoutEffect(() => {
    if (page === 'shop') lastFilters.current = filters;
    if (previousPage.current !== page) {
      window.scrollTo({ top: 0, behavior: 'instant' });
      main.current?.focus({ preventScroll: true });
    }
    previousPage.current = page;
  });

  const about = creatorAboutSections(site.about);
  const shop = base + '/shop';
  const shopHref = shop + shopQuery(page === 'shop' ? filters : lastFilters.current);
  const nav = [
    { page: 'home', label: id ? 'Beranda' : 'Home', href: base + '/home' },
    ...(about.length ? [{ page: 'about', label: id ? 'Tentang Saya' : 'About Me', href: base + '/about' }] : []),
    { page: 'shop', label: id ? 'Etalase' : 'Shop', href: shopHref },
  ];
  const font = site.design.headingFont;
  const theme = {
    '--cw-font-heading': font === 'mono' ? 'ui-monospace, monospace' : font === 'sans' ? 'var(--cw-font-body)' : undefined,
  } as CSSProperties;
  function updateSearch(next: ShopFilters) {
    navigateTo(location.pathname + shopQuery(next) + location.hash, { replace: true });
  }

  return <div className="creator-website" data-creator-theme={site.design.colorPreset} style={theme}>
    <WebsiteHeader key={page} name={site.name} page={page} links={nav} />
    <main ref={main} tabIndex={-1} className="cw-main">
      {page === 'shop' && <CreatorStorefront design={site.design} catalog={site} website={{
        filters, onFilter: updateSearch, product: params.get('product'), onCloseProduct: () => updateSearch(filters),
      }} />}
      {page === 'home' && <CreatorHome site={site} shop={shop} shopHref={shopHref}
        productHref={product => shop + shopQuery(lastFilters.current, product)} aboutHref={about.length ? base + '/about' : undefined} />}
      {page === 'about' && <div className="cw-container">
        <header className="cw-section cw-reading-width">
          <h1 className="cw-heading cw-heading-page">{id ? 'Tentang Saya' : 'About Me'}</h1>
          <p className="cw-description">{site.name}</p>
          {about.length === 0 && <>
            <p className="cw-description">{id ? 'Belum ada cerita yang diterbitkan.' : 'No About Me content has been published yet.'}</p>
            <a href={shopHref} className="cw-button cw-button-primary">{id ? 'Jelajahi etalase' : 'Explore the shop'}</a>
          </>}
        </header>
        {about}
      </div>}
    </main>
    <footer className="cw-footer"><div className="cw-container cw-footer-inner">
      <span>{site.name}</span>
      <a href="/creator">Nanti</a>
    </div></footer>
  </div>;
}

function WebsiteHeader({ name, page, links }: {
  name: string; page: CreatorWebsitePage; links: { page: string; label: string; href: string }[];
}) {
  const { language } = useLocale();
  const id = language === 'id';
  const [expanded, setExpanded] = useState(false);
  const mobileId = useId();
  const toggle = useRef<HTMLButtonElement>(null);
  function navLinks(mobile = false): ReactNode {
    return links.map(link => <a key={link.page} className="cw-nav-link" href={link.href}
      aria-current={link.page === page ? 'page' : undefined} onClick={mobile ? event => {
        if (event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        setExpanded(false);
        if (link.page === page) toggle.current?.focus();
      } : undefined}>{link.label}</a>);
  }
  return <header className="cw-header" onKeyDown={event => {
    if (!expanded || event.key !== 'Escape') return;
    event.preventDefault();
    setExpanded(false);
    toggle.current?.focus();
  }}>
    <div className="cw-container cw-header-inner">
      <a className="cw-brand" href={links[0]!.href}>{name}</a>
      <nav className="cw-nav" aria-label={id ? 'Navigasi kreator' : 'Creator navigation'}>{navLinks()}</nav>
      <div className="cw-actions">
        <LanguagePicker />
        <button className="cw-menu-toggle" ref={toggle} type="button" aria-expanded={expanded} aria-controls={mobileId}
          aria-label={expanded ? (id ? 'Tutup menu' : 'Close menu') : (id ? 'Buka menu' : 'Open menu')}
          onClick={() => setExpanded(value => !value)}>
          {expanded ? <X aria-hidden="true" size={20} /> : <Menu aria-hidden="true" size={20} />}
        </button>
      </div>
    </div>
    <nav className="cw-mobile-nav" id={mobileId} hidden={!expanded}
      aria-label={id ? 'Navigasi kreator seluler' : 'Mobile creator navigation'}>{navLinks(true)}</nav>
  </header>;
}

function CreatorHome({ site, shop, shopHref, productHref, aboutHref }: {
  site: PublicStorefront; shop: string; shopHref: string; productHref: (id: string) => string; aboutHref?: string;
}) {
  const { language, locale } = useLocale();
  const id = language === 'id';
  const { design, products } = site;
  const picks = design.sections.includes('products') ? products.slice(0, 4) : [];
  const firstPhoto = design.sections.includes('hero') ? picks.find(product => product.image)?.image : null;
  const categories = design.sections.includes('collections') ? [...new Set(products.map(product => product.category).filter(Boolean))] : [];
  const introduction = site.about?.find(block => block.type === 'introduction' && block.text.trim());
  return <div className="cw-container">
    <section className="cw-section cw-hero">
      <div className="cw-hero-copy cw-reading-width">
        <h1 className="cw-heading cw-heading-hero">{site.name}</h1>
        {introduction?.type === 'introduction' && <p className="cw-description">{introduction.text}</p>}
        <div className="cw-actions">
          <a href={shopHref} className="cw-button cw-button-primary">{id ? 'Jelajahi etalase' : 'Explore the shop'}</a>
          {aboutHref && <a href={aboutHref} className="cw-button cw-button-secondary">{id ? 'Tentang Saya' : 'About Me'}</a>}
        </div>
      </div>
      {firstPhoto && <div className="cw-hero-media cw-media">
        <img src={firstPhoto} alt="" width={640} height={640} decoding="async" />
      </div>}
    </section>
    {picks.length > 0 && <section className="cw-section" aria-labelledby="cw-home-products">
      <header className="cw-section-heading"><div className="cw-section-heading-copy">
        <h2 id="cw-home-products" className="cw-heading cw-heading-section">{id ? 'Produk terbaru' : 'Latest in the shop'}</h2>
      </div><a href={shop} className="cw-button cw-button-text">{id ? 'Lihat semua' : 'View all'} ?</a></header>
      <div className="cw-product-grid">
        {picks.map(product => <article className="cw-product-card" key={product.id}>
          <div className="cw-media" style={{display:'grid',placeItems:'center'}}>
      <Package aria-hidden="true" size={32} strokeWidth={1} style={{color:'var(--cw-muted)',gridArea:'1 / 1'}} />
      {product.image && <img src={product.image} alt="" width={640} height={640} loading="lazy" decoding="async" style={{gridArea:'1 / 1'}} onError={event => {event.currentTarget.hidden = true;}} />}
    </div>
          <div className="cw-product-copy">
            {design.showCategories && product.category && <span className="cw-kicker cw-product-meta">{product.category}</span>}
            <h3 className="cw-product-title">{product.title}</h3>
            {design.showPrices && product.priceMinor != null && product.currency &&
              <span className="cw-product-meta">{formatPrice(product.priceMinor, product.currency, locale)}</span>}
            <div className="cw-product-actions"><a className="cw-button cw-button-secondary"
              aria-label={(id ? 'Lihat produk ' : 'View product ') + product.title}
              href={productHref(product.id)}>{id ? 'Lihat produk' : 'View product'}</a></div>
          </div>
        </article>)}
      </div>
    </section>}
    {categories.length > 0 && <section className="cw-section" aria-labelledby="cw-home-collections">
      <header className="cw-section-heading"><div className="cw-section-heading-copy">
        <h2 id="cw-home-collections" className="cw-heading cw-heading-section">{id ? 'Jelajahi koleksi' : 'Browse collections'}</h2>
      </div></header>
      <div className="cw-actions">{categories.map(category => <a className="cw-button cw-button-secondary" key={category}
        href={shop + shopQuery({ search: '', category })}>{category}</a>)}</div>
    </section>}
  </div>;
}
