import type { Verdict } from '../shared/types.ts';

export function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\(.*?\)|\[.*?\]/g, ' ')
    .replace(/\s+-\s+.*$/, ' ') // "Titel - Remastered 2011"
    .replace(/\b(feat|ft|featuring)\b.*$/, ' ')
    .replace(/&/g, ' and ')
    .replace(/^\s*(the|de|het|a)\s+/, '') // vóór leestekens weghalen, anders wordt "a-ha" → "ha"
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function levenshtein(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++)
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

export function similarity(a: string, b: string): number {
  const x = normalize(a), y = normalize(b);
  if (!x || !y) return 0;
  if (x.replaceAll(' ', '') === y.replaceAll(' ', '')) return 1; // "a-ha" = "aha"
  return 1 - levenshtein(x, y) / Math.max(x.length, y.length);
}

function verdict(score: number, ok: number, doubt: number): Verdict {
  return score >= ok ? 'ok' : score >= doubt ? 'doubt' : 'wrong';
}

/** Goed als het antwoord op één van de geldige antwoorden lijkt. */
export function matchText(answer: string, valid: string[]): Verdict {
  if (!normalize(answer)) return 'wrong';
  return verdict(Math.max(...valid.map((v) => similarity(answer, v))), 0.8, 0.6);
}

/** Artiest: één van de artiesten noemen is goed; ook "A & B" of de hele rij. */
export function matchArtist(answer: string, artists: string[]): Verdict {
  return matchText(answer, [...artists, artists.join(' and ')]);
}

/** Lyrics: aandeel van de woorden uit de echte zin dat (ongeveer) in het antwoord staat. */
export function matchLyrics(answer: string, line: string): Verdict {
  const want = [...new Set(normalize(line).split(' ').filter(Boolean))];
  const got = normalize(answer).split(' ').filter(Boolean);
  if (!want.length || !got.length) return 'wrong';
  const hits = want.filter((w) => got.some((g) => similarity(g, w) >= 0.75)).length;
  return verdict(hits / want.length, 0.7, 0.5);
}

const STOP = new Set(['de', 'het', 'een', 'en', 'in', 'van', 'op', 'met', 'zijn', 'is', 'ze', 'die', 'dat', 'er', 'alle', 'allemaal', 'elk', 'ieder', 'hun', 'of', 'the', 'and', 'of', 'all', 'they', 'are', 'nummer', 'nummers', 'liedje', 'liedjes']);
const words = (s: string) => normalize(s).split(' ').filter((w) => w.length > 1 && !STOP.has(w));
/** Woord lijkt op een ander woord: bijna gelijk, of hetzelfde begin (kleur ~ kleuren). */
const wordLike = (a: string, b: string) => similarity(a, b) >= 0.75 || (Math.min(a.length, b.length) >= 4 && (a.startsWith(b) || b.startsWith(a)));

/**
 * Vrij antwoord met een idee (de rode draad): goed als het op een geldig antwoord lijkt of de belangrijke woorden ervan bevat.
 * Losse trefwoorden bij "ook goed" (bv. "kleur") keuren meer antwoorden automatisch goed; een deel van de woorden = twijfel voor de host.
 */
export function matchIdea(answer: string, valid: string[]): Verdict {
  const got = words(answer);
  if (!got.length) return 'wrong';
  let best: Verdict = 'wrong';
  for (const v of valid) {
    const want = [...new Set(words(v))];
    if (!want.length) continue;
    const whole = matchText(answer, [v]);
    const share = want.filter((w) => got.some((g) => wordLike(g, w))).length / want.length;
    const vv = whole === 'ok' || share >= 0.7 ? 'ok' : whole === 'doubt' || share > 0 ? 'doubt' : 'wrong';
    if (vv === 'ok') return 'ok';
    if (vv === 'doubt') best = 'doubt';
  }
  return best;
}

/** Open antwoord op een kennisvraag: getallen (jaartallen) moeten precies kloppen, tekst mag een beetje afwijken. */
export function matchAnswer(answer: string, valid: string[]): Verdict {
  const num = (s: string) => (/^\s*-?\d[\d.\s]*$/.test(s) ? s.replace(/[\s.]/g, '') : undefined);
  const numeric = valid.filter((v) => num(v) !== undefined);
  if (numeric.length && num(answer) !== undefined) return numeric.some((v) => num(v) === num(answer)) ? 'ok' : 'wrong';
  return matchText(answer, valid);
}
