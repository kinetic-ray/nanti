import type { CSSProperties } from 'react';
import { presets } from '../shared/creator-design.js';
import type { CreatorDesign } from '../shared/creator-design.js';
import { resolveCreatorTheme } from '../shared/creator-theme.js';
import type { CreatorCollection, StorefrontProduct } from '../shared/creator-catalog.js';

function luminance(color: string) {
  const linear = (offset: number) => {
    const component = Number.parseInt(color.slice(offset, offset + 2), 16) / 255;
    return component <= .04045 ? component / 12.92 : ((component + .055) / 1.055) ** 2.4;
  };
  return .2126 * linear(1) + .7152 * linear(3) + .0722 * linear(5);
}

function contrast(left: string, right: string) {
  const a = luminance(left) + .05;
  const b = luminance(right) + .05;
  return Math.max(a, b) / Math.min(a, b);
}

function readable(preferred: string, surface: string) {
  if (contrast(preferred, surface) >= 4.5) return preferred;
  return contrast('#ffffff', surface) > contrast('#101010', surface) ? '#ffffff' : '#101010';
}

export function creatorThemeAttributes(design: CreatorDesign) {
  const { name, mode, theme } = resolveCreatorTheme(design);
  const { palette, recipe } = theme;
  const savedPalette = design.websiteTheme ? {
    background: palette.canvas, foreground: palette.ink, accent: palette.accent,
  } : presets[design.colorPreset];
  const legacy = mode === 'legacy';
  const canvas = legacy || design.background !== savedPalette.background ? design.background : palette.canvas;
  const ink = readable(legacy || design.foreground !== savedPalette.foreground ? design.foreground : palette.ink, canvas);
  const chosenAccent = legacy || design.accent !== savedPalette.accent ? design.accent : palette.accent;
  const accent = readable(chosenAccent, canvas);
  const customSurface = canvas !== palette.canvas;
  const surface = customSurface ? canvas : palette.surface;
  const muted = readable(palette.muted, canvas);
  const dark = luminance(canvas) < .21;
  const style = {
    '--cw-canvas': canvas,
    '--cw-ink': ink,
    '--cw-muted': muted,
    '--cw-surface': surface,
    '--cw-panel': customSurface ? 'color-mix(in srgb, var(--cw-ink) 6%, var(--cw-canvas))' : palette.panel,
    '--cw-line': customSurface ? 'color-mix(in srgb, var(--cw-ink) 25%, var(--cw-canvas))' : palette.divider,
    '--cw-control-line': muted,
    '--cw-accent': accent,
    '--cw-on-accent': readable(palette.onAccent, accent),
    '--cw-focus': customSurface ? dark ? '#a9d0ff' : '#275db4' : palette.focus,
    '--cw-font-heading': design.headingFont === 'mono' ? 'ui-monospace, Consolas, monospace'
      : design.headingFont === 'sans' ? 'var(--cw-font-body)' : 'Georgia, Cambria, serif',
    '--cw-card-ratio': design.websiteTheme || design.layoutPreset !== 'magazine'
      ? { square: '1', portrait: '4 / 5', landscape: '4 / 3' }[design.imageRatio] : '5 / 4',
    '--cw-image-radius': (design.websiteTheme || legacy || design.radius !== presets.editorial.radius
      ? Math.min(design.radius, 16) : recipe.radius) + 'px',
    '--cw-card-columns': design.columns,
    colorScheme: dark ? 'dark' : 'light',
  } as CSSProperties;
  return {
    'data-creator-theme': design.colorPreset,
    'data-creator-direction': name,
    'data-creator-mode': mode,
    'data-creator-hero': design.websiteTheme && design.heroLayout === recipe.heroLayout ? theme.hero
      : design.heroLayout === 'compact' ? 'aligned' : design.heroLayout === 'center' ? 'centered' : 'spread',
    'data-creator-card-style': design.cardStyle,
    style,
  };
}

export function creatorPreviewCollections(collections: CreatorCollection[] | undefined, products: StorefrontProduct[]) {
  const publicProducts = new Map(products.map(product => [product.id, product]));
  return (collections ?? []).flatMap(({ id, name, description, published, productIds, coverProductId }) => {
    if (!published) return [];
    const visible = productIds.filter(id => publicProducts.has(id));
    if (!visible.length) return [];
    const cover = visible.includes(coverProductId ?? '') ? publicProducts.get(coverProductId!)?.image : null;
    return [{ id, name, description, productIds: visible, cover: cover || visible.map(id => publicProducts.get(id)?.image).find(Boolean) || null }];
  });
}
