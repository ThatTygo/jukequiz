// Misbruikgrenzen in het geheugen (per proces): tellers per sleutel (bv. "kamer-maken:<ip>") binnen een tijdvak.
const hits = new Map<string, { n: number; until: number }>();

/** Telt één keer mee; false als de grens in dit tijdvak al bereikt was. */
export function allow(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  let h = hits.get(key);
  if (!h || now > h.until) hits.set(key, (h = { n: 0, until: now + windowMs }));
  return ++h.n <= max;
}

/** Al over de grens (zonder mee te tellen)? */
export function over(key: string, max: number): boolean {
  const h = hits.get(key);
  return !!h && Date.now() <= h.until && h.n >= max;
}

setInterval(() => {
  const now = Date.now();
  for (const [k, h] of hits) if (now > h.until) hits.delete(k);
}, 60_000).unref();

/**
 * IP voor de grenzen, of undefined voor een verbinding van deze machine zelf die niet via de proxy kwam
 * (belastingtest op de VPS; de proxy zet altijd X-Forwarded-For). Achter de proxy: het laatste adres in
 * X-Forwarded-For is wat de proxy zelf zag (eerdere kan de client verzinnen).
 */
export function clientIp(remote: string | undefined, forwarded: string | string[] | undefined, behindProxy: boolean): string | undefined {
  const f = Array.isArray(forwarded) ? forwarded.join(',') : forwarded;
  const local = !!remote && ['127.0.0.1', '::1', '::ffff:127.0.0.1', process.env.HOST, `::ffff:${process.env.HOST}`].includes(remote);
  if (!f && local) return;
  return (behindProxy && f ? f.split(',').pop()!.trim() : remote) || '?';
}
