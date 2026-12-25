import type { Answer, Part, Question, Song } from '../shared/types.ts';
import { matchArtist, matchLyrics, matchText } from './grading.ts';

function part(label: string, max: number, v: Part['verdict']): Part {
  return { label, max, verdict: v, points: v === 'ok' ? max : 0 };
}

function titleArtist(song: Song, a: { title?: string; artist?: string }, prefix = ''): Part[] {
  return [
    part(`${prefix}Titel`, 1, matchText(a.title ?? '', [song.title, ...(song.alt ?? [])])),
    part(`${prefix}Artiest`, 1, matchArtist(a.artist ?? '', song.artists)),
  ];
}

export function yearPoints(guess: number, year: number): number {
  const d = Math.abs(guess - year);
  return d === 0 ? 3 : d <= 1 ? 2 : d <= 3 ? 1 : 0;
}

/** Plek in de tijdlijn klopt als het jaar tussen de buren past (gelijk jaar mag aan beide kanten). */
export function timelineOk(timeline: Song[], slot: number, year: number): boolean {
  const before = timeline[slot - 1], after = timeline[slot];
  return (!before || before.year <= year) && (!after || year <= after.year);
}

export function sortByYear(songs: Song[]): Song[] {
  return [...songs].sort((a, b) => a.year - b.year);
}

/** Automatisch nakijken. `timeline` is de tijdlijn van de speler vóór deze vraag. */
export function grade(q: Question, answer: Answer | undefined, timeline: Song[] = []): Part[] {
  const a = (answer && !('pass' in answer) ? answer : {}) as Record<string, any>; // gepast = niets ingevuld
  const song = q.songs[0];
  switch (q.type) {
    case 'title_artist':
    case 'rebus':
    case 'translated':
    case 'parody':
    case 'intro':
      return titleArtist(song, a);
    case 'year_exact': {
      const pts = typeof a.year === 'number' ? yearPoints(a.year, song.year) : 0;
      return [{ label: 'Jaartal', max: 3, points: pts, verdict: pts === 3 ? 'ok' : pts ? 'partial' : 'wrong' }];
    }
    case 'year_decade':
      return [part('Decennium', 1, a.decade === Math.floor(song.year / 10) * 10 ? 'ok' : 'wrong')];
    case 'year_order': {
      const order: number[] = Array.isArray(a.order) ? a.order : [];
      const years = order.map((i) => q.songs[i]?.year);
      const ok = order.length === q.songs.length && new Set(order).size === order.length &&
        years.every((y, i) => i === 0 || years[i - 1] <= y);
      return [part('Volgorde', 2, ok ? 'ok' : 'wrong')];
    }
    case 'timeline':
      return [part('Plek in tijdlijn', 1, typeof a.slot === 'number' && timelineOk(timeline, a.slot, song.year) ? 'ok' : 'wrong')];
    case 'lyrics_finish':
      return [part('Zin', 2, matchLyrics(a.text ?? '', q.answer ?? ''))];
    case 'medley':
      return q.songs.flatMap((s, i) => titleArtist(s, a.items?.[i] ?? {}, `${i + 1}. `));
  }
}
