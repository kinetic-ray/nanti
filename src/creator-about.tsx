import type { ReactNode } from 'react';
import type { CreatorAboutBlock } from '../shared/creator-website.js';
import { safeProductUrl } from '../shared/wishlist.js';

function blockContent(block: CreatorAboutBlock): ReactNode {
  switch (block.type) {
    case 'introduction':
    case 'text':
      return block.text.trim() && <p className="cw-description">{block.text}</p>;
    case 'gallery': {
      const images = block.images.filter(({ src }) =>
        (/^\/(?!\/)[^\\]*$/u.test(src) || safeProductUrl(src)) && src.trim());
      return images.length > 0 && <div className="cw-product-grid">
        {images.map(({ src, alt }, index) => <GalleryImage key={index} src={src} alt={alt} />)}
      </div>;
    }
    case 'links': {
      const links = block.links.filter(({ label, url }) => label.trim() && safeProductUrl(url));
      return links.length > 0 && <ul>
        {links.map(({ label, url }, index) => <li key={index}><a href={url} className="cw-button cw-button-text">{label}</a></li>)}
      </ul>;
    }
    case 'timeline': {
      const entries = block.entries.filter(({ label, text }) => label.trim() && text.trim());
      return entries.length > 0 && <ol>
        {entries.map(({ label, text }, index) => <li key={index}><strong>{label}</strong><p>{text}</p></li>)}
      </ol>;
    }
    case 'faq': {
      const entries = block.entries.filter(({ question, answer }) => question.trim() && answer.trim());
      return entries.length > 0 && entries.map(({ question, answer }, index) => <details key={index}>
        <summary>{question}</summary><p>{answer}</p>
      </details>);
    }
  }
}

function GalleryImage({ src, alt }: { src: string; alt: string }) {
  return <div className="cw-media"><img src={src} alt={alt} loading="lazy" decoding="async" /></div>;
}

export function creatorAboutSections(blocks: CreatorAboutBlock[] | undefined) {
  return (blocks ?? []).flatMap((block, index) => {
    const content = blockContent(block);
    return content ? [<section className="cw-section cw-reading-width" key={index}>
      {block.title?.trim() && <h2 className="cw-heading cw-heading-section">{block.title}</h2>}
      {content}
    </section>] : [];
  });
}
