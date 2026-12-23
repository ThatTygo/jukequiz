import type { Question, Song } from '../shared/types.ts';
import { anagram, decadeOptions, missingPuzzle, shuffle } from '../shared/quiz.ts';
export { anagram, decadeOptions, missingPuzzle, shuffle };
import { chorusStart, type Track } from './sources.ts';

export const song = (t: Track, startMs: number, durationMs: number): Song => ({
  uri: t.uri,
  title: t.title,
  artists: t.artists,
  year: t.year,
  cover: t.cover,
  fromPlaylist: t.fromPlaylist,
  startMs,
  durationMs,
  trackMs: t.durationMs,
});

export const clip = (t: Track, durationMs = 20000) => song(t, chorusStart(t), durationMs);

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
