import type { Question, RebusPart, Song } from '../shared/types.ts';
import { chorusStart, type Track } from './sources.ts';

export const shuffle = <T>(a: T[]): T[] => {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
};

export const song = (t: Track, startMs: number, durationMs: number): Song => ({
  uri: t.uri,
  title: t.title,
  artists: t.artists,
  year: t.year,
  cover: t.cover,
  fromPlaylist: t.fromPlaylist,
  startMs,
  durationMs,
});

export const clip = (t: Track, durationMs = 20000) => song(t, chorusStart(t), durationMs);

/** 4 opeenvolgende decennia waar het goede tussen zit, op een willekeurige plek. */
export function decadeOptions(year: number): number[] {
  const d = Math.floor(year / 10) * 10;
  const start = Math.min(d - 10 * Math.floor(Math.random() * 4), 1990); // niet voorbij de jaren 2020
  return [0, 1, 2, 3].map((i) => start + 10 * i);
}

/** Letters per woord gehusseld ("BOHEMIAN RHAPSODY" → "MHIEOBAN SDYRPHOA"); leestekens vallen weg. */
export function anagram(title: string): string {
  return title
    .replace(/\s*[([].*?[)\]]/g, '') // "(Mach' den Hub Hub Hub)" laten we weg
    .toUpperCase()
    .split(/\s+/)
    .map((w) => w.replace(/[^\p{L}\p{N}]/gu, ''))
    .filter(Boolean)
    .map((w) => {
      let s = w;
      for (let i = 0; i < 20 && s === w && new Set(w).size > 1; i++) s = shuffle([...w]).join('');
      return s;
    })
    .join(' ');
}

/** Klinkers weg ("BHMN RHPSDY") of een anagram van de titel. */
export function missingPuzzle(title: string, vowels: boolean): RebusPart[] {
  if (vowels) return [title.toUpperCase().replace(/[AEIOUÀ-ÖØ-Ý]/g, '').replace(/\s+/g, ' ')];
  return [anagram(title)];
}

/** Kiest nummers uit de pool; liefst nog niet gebruikt, anders het minst gebruikte. */
export function picker(pool: Track[]) {
  const used = new Map<string, number>();
  return (n: number, filter: (t: Track) => boolean = () => true): Track[] => {
    const ok = pool.filter(filter);
    const sorted = [...ok].sort((a, b) => (used.get(a.uri) ?? 0) - (used.get(b.uri) ?? 0));
    const out = sorted.slice(0, n);
    out.forEach((t) => used.set(t.uri, (used.get(t.uri) ?? 0) + 1));
    return out;
  };
}

export const simple = (type: Question['type'], t: Track): Question => ({ type, songs: [clip(t)] });

export function orderQuestion(ts: Track[]): Question {
  return { type: 'year_order', songs: shuffle(ts).map((t) => clip(t, 10000)) };
}

export function medleyQuestion(ts: Track[]): Question {
  return { type: 'medley', songs: ts.map((t) => clip(t, 8000)) };
}

export function lyricsQuestion(t: Track, lineIdx: number): Question | undefined {
  const line = t.lyrics?.[lineIdx];
  if (!line || line.ms < 5000) return;
  const start = Math.max(0, line.ms - 15000);
  return { type: 'lyrics_finish', answer: line.text, songs: [song(t, start, line.ms - start - 300)] };
}
