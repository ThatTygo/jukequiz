// Stijl van de hele site: komt van de server (host kiest), en wordt onthouden tegen een flits bij het laden.
import { customVars, type CustomStyle } from '../shared/styles.ts';

const KEY = 'muziekquiz-style';
const KEY_CUSTOM = 'muziekquiz-style-custom';
const VAR_NAMES = Object.keys(
  customVars({ page: '#000000', page2: '#000000', background: 'solid', accent: '#000000', brand: '#000000', ink: '#000000', app: '#000000', font: 'barlow', radius: 0, onPage: 'auto' }),
);

/** Stijl op de pagina zetten; `custom` = de eigen stijl (variabelen op <html>). `remember` = onthouden voor de volgende keer laden. */
export function applyStyle(style: string | undefined, custom?: CustomStyle, remember = true) {
  if (!style) return;
  const root = document.documentElement;
  root.dataset.style = style;
  for (const k of VAR_NAMES) root.style.removeProperty(k);
  if (style === 'custom' && custom) for (const [k, v] of Object.entries(customVars(custom))) root.style.setProperty(k, v);
  if (!remember) return;
  localStorage.setItem(KEY, style);
  if (custom) localStorage.setItem(KEY_CUSTOM, JSON.stringify(custom));
}

/** Bij het starten: meteen de laatst bekende stijl, daarna de actuele van de server. */
export function initStyle() {
  let custom: CustomStyle | undefined;
  try {
    custom = JSON.parse(localStorage.getItem(KEY_CUSTOM) ?? 'null') ?? undefined;
  } catch {}
  applyStyle(localStorage.getItem(KEY) ?? undefined, custom);
  fetch('/api/info').then((r) => r.json()).then((j) => applyStyle(j.style, j.customStyle)).catch(() => {});
}
