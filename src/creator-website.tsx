import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { MouseEvent, ReactNode } from 'react';
import { Menu, X } from 'lucide-react';
import type { PublicStorefront } from '../shared/creator-catalog.js';
import { matchCreatorWebsite } from '../shared/creator-website.js';
import type { CreatorWebsitePage } from '../shared/creator-website.js';
import { heroExcerpt } from '../shared/creator-theme.js';
import { httpsDestination } from '../shared/creator-about-content.js';
import { api } from './api.js';
import { CreatorAboutBiography, creatorAboutSections } from './creator-about.js';
import { CreatorShop } from './creator-shop.js';
import { CreatorProductTile } from './creator-product-tile.js';
import { creatorThemeAttributes } from './creator-theme.js';
import { LanguagePicker, useLocale } from './locale.js';
import { navigateTo } from './navigation.js';
import './creator-website.css';
import './creator-theme.css';

type PageProps = { handle: string; page: CreatorWebsitePage; search: string };
type ShopFilters = { search: string; category: string; curated?: string; sort?: 'name' | 'price' };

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

  if (site) return <CreatorWebsitePresentation {...props} site={site} />;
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
      </> : <div className="cw-loading" role="status"><span>{id ? 'Membuka etalase…' : 'Loading storefront…'}</span>
        <div className="cw-loading-composition" aria-hidden="true"><i /><i /></div></div>}
    </main>
  </div>;
}

function shopQuery(filters: ShopFilters, product?: string) {
  const query = new URLSearchParams();
  if (filters.search) query.set('q', filters.search);
  if (filters.category) query.set('collection', filters.category);
  if (filters.curated) query.set('curated', filters.curated);
  if (filters.sort) query.set('sort', filters.sort);
  if (product) query.set('product', product);
  return query.size ? '?' + query : '';
}

export function CreatorWebsitePreview({ site, initialPage = 'shop', handle = 'preview', mobile = false }: {
  site: PublicStorefront; initialPage?: CreatorWebsitePage; handle?: string; mobile?: boolean;
}) {
  const [location, setLocation] = useState<{ page: CreatorWebsitePage; search: string }>({ page: initialPage, search: '' });
  function navigate(href: string) {
    const url = new URL(href, window.location.origin);
    const target = matchCreatorWebsite(url.pathname);
    if (target?.handle === handle) setLocation({ page: target.page, search: url.search });
  }
  return <CreatorWebsitePresentation handle={handle} {...location} site={site} preview={navigate} mobile={mobile} />;
}

function CreatorWebsitePresentation({ handle, page, search, site, preview, mobile }: PageProps & {
  site: PublicStorefront; preview?: (href: string) => void; mobile?: boolean;
}) {
  const { language } = useLocale();
  const id = language === 'id';
  const base = '/store/' + handle;
  const main = useRef<HTMLElement>(null);
  const previousPage = useRef(page);
  const lastFilters = useRef<ShopFilters>({ search: '', category: '' });
  const params = new URLSearchParams(search);
  const collection = site.collections?.find(item => item.id === params.get('curated'));
  const sort = params.get('sort');
  const filters: ShopFilters = { search: params.get('q') ?? '', category: params.get('collection') ?? '', curated: collection?.id,
    sort: sort === 'price' || sort === 'name' ? sort : undefined };
  const byId = collection ? new Map(site.products.map(item => [item.id, item])) : null;
  const shopProducts = collection && byId ? collection.productIds.flatMap(id => byId.get(id) ?? []) : site.products;
  useLayoutEffect(() => {
    if (page === 'shop') lastFilters.current = filters;
    if (previousPage.current !== page) {
      if (preview) main.current?.closest('.studio-preview-frame')?.scrollTo({ top: 0, behavior: 'instant' });
      else window.scrollTo({ top: 0, behavior: 'instant' });
      main.current?.focus({ preventScroll: true });
    }
    previousPage.current = page;
  });

  const about = creatorAboutSections(site.about, site.products, base + '/shop', language, site.design);
  const hasAbout = Boolean(site.biography?.trim() || about.length);
  const shop = base + '/shop';
  const shopHref = shop + shopQuery(page === 'shop' ? filters : lastFilters.current);
  const nav = [
    { page: 'home', label: id ? 'Beranda' : 'Home', href: base + '/home' },
    ...(hasAbout ? [{ page: 'about', label: id ? 'Tentang Saya' : 'About Me', href: base + '/about' }] : []),
    { page: 'shop', label: id ? 'Etalase' : 'Shop', href: shopHref },
  ];
  function updateSearch(next: ShopFilters) {
    const query = shopQuery({ ...next, curated: collection?.id });
    if (preview) preview(shop + query);
    else navigateTo(location.pathname + query + location.hash, { replace: true });
  }
  function followPreview(event: MouseEvent<HTMLDivElement>) {
    if (!preview || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (!(event.target instanceof Element)) return;
    const link = event.target.closest('a');
    if (!link || link.target || !link.getAttribute('href')?.startsWith(base + '/')) return;
    event.preventDefault();
    preview(link.href);
  }

  const Content = preview ? 'div' : 'main';
  return <div className="creator-website" {...creatorThemeAttributes(site.design)}
    data-creator-embedded={preview ? 'true' : undefined} data-preview-mobile={preview ? mobile : undefined}
    onClick={preview ? followPreview : undefined}>
    <WebsiteHeader key={page} name={site.name} page={page} links={nav} showLanguage={!preview} />
    <Content ref={node => { main.current = node; }} tabIndex={-1} className="cw-main">
      {page === 'shop' && <CreatorShop design={site.design} name={site.name} products={shopProducts}
        filters={filters} onFilter={updateSearch} productId={params.get('product')} onCloseProduct={() => updateSearch(filters)}
        collectionName={collection?.name} collectionDescription={collection?.description}
        collectionLinks={Boolean(site.collections?.length) && <div className="cw-curated-shop">
          <nav className="cw-actions" aria-label={id ? 'Koleksi pilihan' : 'Curated collections'}>
            <a className="cw-button cw-button-secondary" href={shop} aria-current={!collection ? 'page' : undefined}>
              {id ? 'Semua produk' : 'All products'}
            </a>
            {site.collections?.map(item => <a key={item.id} className="cw-button cw-button-secondary"
              aria-current={collection?.id === item.id ? 'page' : undefined}
              href={shop + shopQuery({ search: '', category: '', curated: item.id })}>{item.name}</a>)}
          </nav>
        </div>} />}
      {page === 'home' && <CreatorHome site={site} shop={shop} shopHref={shopHref}
        productHref={product => shop + shopQuery({ ...lastFilters.current, curated: undefined }, product)} aboutHref={hasAbout ? base + '/about' : undefined} />}
      {page === 'about' && <div className="cw-container">
        <header className="cw-section cw-reading-width cw-about-header">
          <h1 className="cw-heading cw-heading-page">{id ? 'Tentang Saya' : 'About Me'}</h1>
          {!hasAbout && <>
            <p className="cw-description">{id ? 'Belum ada cerita yang diterbitkan.' : 'No About Me content has been published yet.'}</p>
            <a href={shopHref} className="cw-button cw-button-primary">{id ? 'Jelajahi etalase' : 'Explore the shop'}</a>
          </>}
        </header>
        <CreatorAboutBiography biography={site.biography} />
        {about}
      </div>}
    </Content>
    <footer className="cw-footer"><div className="cw-container cw-footer-inner">
      <nav className="cw-footer-links" aria-label={id ? 'Navigasi kaki halaman' : 'Footer navigation'}>
        {nav.filter(link => link.page !== page).map(link => <a key={link.page} href={link.href}>{link.label}</a>)}
      </nav>
      <a className="cw-footer-credit" href="/creator" target={preview ? '_blank' : undefined} rel={preview ? 'noopener noreferrer' : undefined}>Nanti</a>
    </div></footer>
  </div>;
}

function WebsiteHeader({ name, page, links, showLanguage }: {
  name: string; page: CreatorWebsitePage; links: { page: string; label: string; href: string }[]; showLanguage: boolean;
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
        {showLanguage && <LanguagePicker />}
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
  const { language } = useLocale();
  const [failedHero, setFailedHero] = useState<string>();
  const id = language === 'id';
  const { design, products } = site;
  const featured = products.filter(product => product.featured);
  const picks = design.sections.includes('products') ? [...featured, ...products.filter(product => !product.featured)].slice(0, 4) : [];
  const categories = design.sections.includes('collections') ? [...new Set(products.map(product => product.category).filter(Boolean))] : [];
  const curated = design.sections.includes('collections') ? site.collections ?? [] : [];
  const introduction = site.about?.find(block => block.type === 'introduction' && block.text.trim() && !('hidden' in block && block.hidden));
  const portrait = introduction && 'image' in introduction && introduction.image && httpsDestination(introduction.image.src) ? introduction.image : undefined;
  const productPhoto = picks.find(product => product.image);
  const heroSource = design.sections.includes('hero') ? portrait?.src || productPhoto?.image || curated[0]?.cover : undefined;
  const heroPhoto = heroSource !== failedHero ? heroSource : undefined;
  const biography = heroExcerpt(site.biography || (introduction?.type === 'introduction' ? introduction.text : undefined));
  const showShop = products.length > 0;
  const productSection = <>
  {picks.length > 0 && <section className="cw-section" aria-labelledby="cw-home-products">
    <header className="cw-section-heading"><div className="cw-section-heading-copy">
      <h2 id="cw-home-products" className="cw-heading cw-heading-section">{featured.length
        ? id ? 'Produk pilihan' : 'Featured products'
        : id ? 'Produk terbaru' : 'Latest in the shop'}</h2>
    </div><a href={shop} className="cw-button cw-button-text">{id ? 'Lihat semua' : 'View all'}</a></header>
    <div className="cw-product-grid" data-count={picks.length}>
      {picks.map(product => <CreatorProductTile key={product.id} product={product}
        showPrices={design.showPrices} showCategories={design.showCategories}
        action={<a className="cw-button cw-button-secondary"
            aria-label={(id ? 'Lihat produk ' : 'View product ') + product.title}
            href={productHref(product.id)}>{id ? 'Lihat produk' : 'View product'} <span aria-hidden="true">↗</span></a>} />)}
    </div>
  </section>}
  </>;
  const collectionSections = <>
  {curated.length > 0 && <section className="cw-section" aria-labelledby="cw-home-curated">
    <h2 id="cw-home-curated" className="cw-heading cw-heading-section">{id ? 'Koleksi pilihan' : 'Curated collections'}</h2>
    <div className="cw-product-grid cw-curated-grid" data-count={curated.length}>
      {curated.map(collection => <article key={collection.id} className="cw-product-card">
        {collection.cover && <div className="cw-media"><img src={collection.cover} alt="" width={480} height={384} loading="lazy" decoding="async" /></div>}
        <div className="cw-product-copy">
          <h3 className="cw-product-title">{collection.name}</h3>
          {collection.description && <p className="cw-description cw-curated-description">{collection.description}</p>}
          <a className="cw-button cw-button-secondary" href={shop + shopQuery({ search: '', category: '', curated: collection.id })}>
            {id ? 'Lihat koleksi' : 'View collection'}
          </a>
        </div>
      </article>)}
    </div>
  </section>}
  {categories.length > 0 && <section className="cw-section" aria-labelledby="cw-home-collections">
    <header className="cw-section-heading"><div className="cw-section-heading-copy">
      <h2 id="cw-home-collections" className="cw-heading cw-heading-section">{id ? 'Jelajahi kategori' : 'Browse categories'}</h2>
    </div></header>
    <div className="cw-actions">{categories.map(category => <a className="cw-button cw-button-secondary" key={category}
      href={shop + shopQuery({ search: '', category })}>{category}</a>)}</div>
  </section>}
  </>;
  return <div className="cw-container">
    <section className="cw-section cw-hero" data-media={Boolean(heroPhoto)}
      data-standalone={!picks.length && !curated.length && !categories.length || undefined}
      data-long-title={site.name.length > 36 || undefined}>
      <div className="cw-hero-copy cw-reading-width">
        <h1 className="cw-heading cw-heading-hero">{site.name}</h1>
        {site.tagline?.trim() && <p className="cw-hero-tagline">{site.tagline}</p>}
        {biography && biography !== site.tagline?.trim() && <p className="cw-description cw-hero-biography">{biography}</p>}
        {(showShop || aboutHref) && <div className="cw-actions">
          {showShop && <a href={shopHref} className="cw-button cw-button-primary">{id ? 'Jelajahi etalase' : 'Explore the shop'}</a>}
          {aboutHref && <a href={aboutHref} className={'cw-button ' + (showShop ? 'cw-button-text' : 'cw-button-primary')}>{id ? 'Tentang Saya' : 'About Me'}</a>}
        </div>}
        <CreatorSocialLinks links={site.socialLinks} />
      </div>
      {heroPhoto && <div className="cw-hero-media cw-media">
        <img src={heroPhoto} alt={portrait?.alt ?? ''} width={800} height={640} fetchPriority="high" decoding="async"
          onError={() => setFailedHero(heroPhoto)} />
      </div>}
    </section>
    {design.sections.indexOf('collections') < design.sections.indexOf('products')
      ? <>{collectionSections}{productSection}</> : <>{productSection}{collectionSections}</>}
  </div>;
}


function CreatorSocialLinks({ links }: {
  links: PublicStorefront['socialLinks'];
}) {
  const { language } = useLocale();
  const safe = (links ?? []).filter(link => {
    try {
      const url = new URL(link.url);
      return Boolean(
        link.label.trim() &&
        url.protocol === 'https:' &&
        !url.username &&
        !url.password
      );
    } catch {
      return false;
    }
  });

  if (!safe.length) return null;

  return <nav className="cw-social-links"
    aria-label={language === 'id' ? 'Media sosial' : 'Social profiles'}>
    {safe.map(link => <a key={link.id}
      className="cw-button cw-button-text"
      href={link.url}
      target="_blank"
      rel="noopener noreferrer">
      {link.label}
      <span aria-hidden="true">{'\u2197'}</span>
    </a>)}
  </nav>;
}
