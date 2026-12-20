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
