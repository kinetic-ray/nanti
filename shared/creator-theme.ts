import type { CreatorDesign, CreatorTheme } from './creator-design.js';

type ThemeRecipe = Pick<CreatorDesign, 'layoutPreset' | 'layoutPersonality' | 'heroLayout' | 'cardStyle' |
  'imageRatio' | 'columns' | 'radius' | 'headingFont'>;

type ThemePalette = {
  canvas: string; surface: string; panel: string; ink: string; muted: string;
  divider: string; accent: string; onAccent: string; focus: string;
};

type WebsiteThemeRecipe = {
  label: string;
  description: { en: string; id: string };
  colorPreset: CreatorTheme;
  palette: ThemePalette;
  recipe: ThemeRecipe;
  hero: 'spread' | 'aligned' | 'cinematic' | 'portrait';
};

export const websiteThemes = {
  editorial: {
    label: 'Editorial', description: { en: 'Warm paper, serif headlines, and a magazine-style spread.', id: 'Nuansa kertas hangat, huruf serif, dan tata letak seperti majalah.' },
    colorPreset: 'editorial', hero: 'spread',
    palette: { canvas: '#f7f4ed', surface: '#fffdf8', panel: '#eee8dd', ink: '#242721', muted: '#585c50', divider: '#d9d0c1',
      accent: '#3e4b36', onAccent: '#ffffff', focus: '#275db4' },
    recipe: { layoutPreset: 'magazine', layoutPersonality: 'editorial', heroLayout: 'split', cardStyle: 'minimal',
      imageRatio: 'landscape', columns: 3, radius: 3, headingFont: 'serif' },
  },
  monograph: {
    label: 'Monograph', description: { en: 'A precise grid, clean sans serif, and an understated monochrome palette.', id: 'Grid rapi, huruf sans serif, dan palet monokrom yang tenang.' },
    colorPreset: 'editorial', hero: 'aligned',
    palette: { canvas: '#f6f6f4', surface: '#ffffff', panel: '#ebece8', ink: '#171a1b', muted: '#515954', divider: '#d0d3cd',
      accent: '#202826', onAccent: '#ffffff', focus: '#2358a0' },
    recipe: { layoutPreset: 'bold', layoutPersonality: 'brutalist', heroLayout: 'compact', cardStyle: 'bordered',
      imageRatio: 'square', columns: 4, radius: 0, headingFont: 'sans' },
  },
  noir: {
    label: 'Noir', description: { en: 'Dark surfaces, cinematic photography, and a warm metallic accent.', id: 'Permukaan gelap, foto sinematik, dan aksen logam hangat.' },
    colorPreset: 'utility', hero: 'cinematic',
    palette: { canvas: '#181b21', surface: '#22262d', panel: '#272b34', ink: '#f4efe7', muted: '#c0bac0', divider: '#484950',
      accent: '#ebc396', onAccent: '#241d17', focus: '#91c0ff' },
    recipe: { layoutPreset: 'dynamic', layoutPersonality: 'gallery', heroLayout: 'split', cardStyle: 'solid',
      imageRatio: 'landscape', columns: 3, radius: 4, headingFont: 'sans' },
  },
  bloom: {
    label: 'Bloom', description: { en: 'Soft color, expressive serif type, and generous portrait photography.', id: 'Warna lembut, huruf serif ekspresif, dan komposisi foto potret.' },
    colorPreset: 'gallery', hero: 'portrait',
    palette: { canvas: '#fcf2ed', surface: '#fffaf6', panel: '#f4e2e6', ink: '#3c2631', muted: '#6c4a5c', divider: '#dfc7cb',
      accent: '#7b365a', onAccent: '#ffffff', focus: '#7240a2' },
    recipe: { layoutPreset: 'elegant', layoutPersonality: 'gallery', heroLayout: 'center', cardStyle: 'minimal',
      imageRatio: 'portrait', columns: 3, radius: 12, headingFont: 'serif' },
  },
} satisfies Record<string, WebsiteThemeRecipe>;

export type WebsiteTheme = keyof typeof websiteThemes;

export function isWebsiteTheme(value: unknown): value is WebsiteTheme {
  return typeof value === 'string' && Object.hasOwn(websiteThemes, value);
}

export function applyWebsiteTheme(current: CreatorDesign, name: WebsiteTheme): CreatorDesign {
  const { colorPreset, palette, recipe } = websiteThemes[name];
  return { ...current, ...recipe, websiteTheme: name, colorPreset, theme: colorPreset,
    background: palette.canvas, foreground: palette.ink, accent: palette.accent };
}

export function resolveCreatorTheme(design: CreatorDesign) {
  const name = design.websiteTheme ?? (design.colorPreset === 'utility' ? 'noir' : 'editorial');
  const theme = websiteThemes[name];
  return { name, theme, mode: design.websiteTheme || design.colorPreset === 'editorial' ? 'curated' : 'legacy' } as const;
}

export function heroExcerpt(biography: string | undefined, limit = 220): string {
  const first = biography?.trim().split(/\n\s*\n/u, 1)[0]?.replace(/\s+/gu, ' ') ?? '';
  if (first.length <= limit) return first;
  const part = first.slice(0, limit - 1);
  const boundary = part.lastIndexOf(' ');
  return (boundary > limit * 0.65 ? part.slice(0, boundary) : part).trimEnd() + '…';
}
