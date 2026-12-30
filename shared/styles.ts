// Stijlen die de host kan kiezen (kleuren staan in web/style.css onder html[data-style=…]),
// plus één eigen stijl die de host zelf ontwerpt (kleuren als CSS-variabelen, zie customVars).
export const STYLES = [
  { id: 'top2000', name: 'Top 2000', swatch: ['#d9151b', '#22282e', '#f3f1ee'] },
  { id: 'kerst', name: 'Kerst', swatch: ['#0f4d32', '#c4161c', '#f2f1ec'] },
  { id: 'oranje', name: 'Oranje', swatch: ['#ff6b00', '#1f2a44', '#f5f2ee'] },
  { id: 'nacht', name: 'Nacht', swatch: ['#141a33', '#7c5cff', '#eef0f6'] },
  { id: 'strak', name: 'Strak', swatch: ['#f4f4f2', '#111111', '#2456e8'] },
  { id: 'disco', name: 'Disco', swatch: ['#7c3aed', '#db2777', '#f6f1fb'] },
  { id: 'jaren70', name: 'Jaren 70', swatch: ['#5c3a21', '#cc5500', '#e1ad01'] },
  { id: 'jaren80', name: 'Jaren 80', swatch: ['#2a1650', '#ff3e96', '#00d8e0'] },
  { id: 'jaren90', name: 'Jaren 90', swatch: ['#f7f3ea', '#ff2d78', '#00a0e8'] },
  { id: 'oudnieuw', name: 'Oud & Nieuw', swatch: ['#121212', '#d4af37', '#f6f3ea'] },
  { id: 'songfestival', name: 'Songfestival', swatch: ['#1a1464', '#e6007e', '#2bd9fe'] },
  { id: 'contrast', name: 'Hoog contrast', swatch: ['#000000', '#ffffff', '#0036c8'] },
  { id: 'via', name: 'via', swatch: ['#304ba3', '#f1b434', '#da291c'] },
] as const;

export type StyleId = (typeof STYLES)[number]['id'] | 'custom';
export const DEFAULT_STYLE: StyleId = 'top2000';
export const isStyle = (s: unknown): s is StyleId => s === 'custom' || STYLES.some((x) => x.id === s);

// ---------- eigen stijl ----------

export const FONTS = {
  barlow: { name: 'Barlow (standaard)', css: "'Barlow', system-ui, sans-serif" },
  system: { name: 'Systeem (strak)', css: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif" },
  rounded: { name: 'Rond', css: "ui-rounded, 'SF Pro Rounded', 'Nunito', 'Varela Round', system-ui, sans-serif" },
  serif: { name: 'Klassiek (serif)', css: "Georgia, 'Times New Roman', serif" },
} as const;

export interface CustomStyle {
  page: string; // achtergrond tv/startpagina
  page2: string; // tweede kleur (banen of verloop)
  background: 'stripes' | 'gradient' | 'solid';
  accent: string; // knoppen en accenten
  brand: string; // bovenbalk
  ink: string; // donkere tint (labels, kaarten)
  app: string; // achtergrond van host, editor en spelers
  font: keyof typeof FONTS;
  radius: number; // afronding in px (0–16)
  onPage: 'auto' | 'light' | 'dark'; // tekstkleur op de tv-achtergrond
}

const HEX = /^#[0-9a-f]{6}$/i;

/** Controleert een eigen stijl van buiten (host-paneel). Gooit een fout bij iets ongeldigs. */
export function validCustom(x: unknown): CustomStyle {
  const c = x as Record<string, unknown>;
  for (const k of ['page', 'page2', 'accent', 'brand', 'ink', 'app'] as const) {
    if (typeof c?.[k] !== 'string' || !HEX.test(c[k] as string)) throw new Error(`Ongeldige kleur: ${k}`);
  }
  if (!['stripes', 'gradient', 'solid'].includes(c.background as string)) throw new Error('Ongeldige achtergrond');
  if (!((c.font as string) in FONTS)) throw new Error('Ongeldig lettertype');
  if (!['auto', 'light', 'dark'].includes(c.onPage as string)) throw new Error('Ongeldige tekstkleur');
  return {
    page: (c.page as string).toLowerCase(), page2: (c.page2 as string).toLowerCase(), background: c.background as CustomStyle['background'],
    accent: (c.accent as string).toLowerCase(), brand: (c.brand as string).toLowerCase(), ink: (c.ink as string).toLowerCase(), app: (c.app as string).toLowerCase(),
    font: c.font as CustomStyle['font'], radius: Math.max(0, Math.min(16, Math.round(Number(c.radius) || 0))), onPage: c.onPage as CustomStyle['onPage'],
  };
}

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
/** Kleur mengen met wit (t = aandeel wit, 0–1). */
export const tint = (hex: string, t: number) => '#' + rgb(hex).map((v) => Math.round(v + (255 - v) * t).toString(16).padStart(2, '0')).join('');
/** Relatieve helderheid (WCAG), 0 = zwart, 1 = wit. */
export function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** CSS-variabelen voor een eigen stijl (worden op <html> gezet). */
export function customVars(c: CustomStyle): Record<string, string> {
  const dark = c.onPage === 'dark' || (c.onPage === 'auto' && luminance(c.page) > 0.45); // lichte achtergrond → donkere tekst
  const bg = c.background === 'solid' ? c.page
    : c.background === 'gradient' ? `linear-gradient(135deg, ${c.page}, ${c.page2}) fixed`
    : `repeating-linear-gradient(135deg, ${c.page} 0 180px, ${c.page2} 180px 360px) fixed`;
  return {
    '--page': c.page,
    '--page-dark': c.page2,
    '--page-bg': bg,
    '--on-page': dark ? '#111111' : '#ffffff',
    '--page-card-border': dark ? '#e3e0db' : 'transparent',
    '--brand': c.brand,
    '--ink': c.ink,
    '--app': c.app,
    '--accent': c.accent,
    '--accent-soft': tint(c.accent, 0.88),
    '--font': FONTS[c.font].css,
    '--radius': `${c.radius}px`,
    '--radius-card': `${Math.round(c.radius * 1.6)}px`,
  };
}
