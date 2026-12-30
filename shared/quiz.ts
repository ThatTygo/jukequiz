// Pure helpers voor quizzes: gedeeld door server, prep en de editor in de browser.
import type { Question, QuestionType, Quiz, RebusPart, Round } from './types.ts';

/** Kort willekeurig ID (ook in de browser op http, waar crypto.randomUUID ontbreekt). */
export const newId = () => Math.random().toString(36).slice(2, 10);

/** Geeft elke vraag een vast ID. Geeft true terug als er iets is toegevoegd. */
export function withIds(quiz: Quiz): boolean {
  let changed = false;
  for (const r of quiz.rounds) for (const q of r.questions) if (!q.id) (q.id = newId()), (changed = true);
  return changed;
}

export const shuffle = <T>(a: T[]): T[] => {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
};

/** 4 opeenvolgende decennia waar het goede tussen zit, op een willekeurige plek. */
export function decadeOptions(year: number): number[] {
  const d = Math.floor(year / 10) * 10;
  const start = Math.min(d - 10 * Math.floor(Math.random() * 4), 1990); // niet voorbij de jaren 2020
  return [0, 1, 2, 3].map((i) => start + 10 * i);
}

/**
 * Alle letters van de titel door elkaar, ook over woorden heen, in nieuwe "woorden" van 2–6 letters
 * ("BOHEMIAN RHAPSODY" → "HPOS DYRAM BHAIOE N…"): aantal woorden en lengtes verraden de titel dus niet.
 * Het deel tussen haakjes en leestekens vallen weg.
 */
export function anagram(title: string): string {
  const clean = title.replace(/\s*[([].*?[)\]]/g, '').toUpperCase(); // "(Mach' den Hub Hub Hub)" laten we weg
  const letters = [...clean.replace(/[^\p{L}\p{N}]/gu, '')];
  if (new Set(letters).size < 2) return letters.join('');
  const original = letters.join('');
  let out = '';
  for (let tries = 0; tries < 20; tries++) {
    const mixed = shuffle(letters);
    const words: string[] = [];
    for (let i = 0; i < mixed.length; ) {
      const left = mixed.length - i;
      let len = left <= 6 ? left : 2 + Math.floor(Math.random() * 5);
      if (left - len === 1) len++; // nooit één losse letter aan het eind
      words.push(mixed.slice(i, i + len).join(''));
      i += len;
    }
    out = words.join(' ');
    if (out.replace(/ /g, '') !== original) break; // niet toevallig de titel zelf
  }
  return out;
}

/** Klinkers weg ("BHMN RHPSDY") of een anagram van de titel. */
export function missingPuzzle(title: string, vowels: boolean): RebusPart[] {
  if (vowels) return [title.toUpperCase().replace(/[AEIOUÀ-ÖØ-Ý]/g, '').replace(/\s+/g, ' ')];
  return [anagram(title)];
}

/** Standaard rondes en aantal vragen bij het maken van een quiz (~1 uur). */
export const DEFAULT_ROUNDS: [QuestionType, number][] = [
  ['title_artist', 5], ['year_exact', 5], ['lyrics_finish', 5], ['rebus', 5], ['year_order', 3],
  ['translated', 5], ['medley', 3], ['intro', 5], ['timeline', 5],
];

export const TYPE_NAMES: Record<QuestionType, string> = {
  title_artist: 'Titel en artiest', year_exact: 'Jaartal', year_decade: 'Decennium', year_order: 'Oud of nieuw',
  timeline: 'Tijdlijn', lyrics_finish: 'Finish the lyrics', rebus: 'Rebus', translated: 'Vertaalde lyrics',
  medley: 'Medley', parody: 'Parodie', intro: 'Intro', outro: 'Outro',
  artist_photo: 'Artiest herkennen', video_still: 'Videoclip', connection: 'De rode draad', trivia: 'Muziekkennis', soundtrack: 'Film, serie of game',
};

/** Types die je zelf vult in de editor (foto's, eigen vragen): niet te maken van een playlist, geen Claude nodig. */
export const MANUAL_TYPES: QuestionType[] = ['artist_photo', 'video_still', 'connection', 'trivia', 'soundtrack'];
/** Zelfgemaakte types waarbij een nummer optioneel is. */
export const SONG_OPTIONAL: QuestionType[] = ['artist_photo', 'trivia'];

/** Gezongen regel? Geen lege regel, geen "☆Artiest - Titel"-kop en geen regel zonder letters. */
export function isSung(text: string, song?: { title: string; artists: string[] }): boolean {
  const t = text.trim();
  if (!/\p{L}/u.test(t) || /^[☆★♪♫#*•]/u.test(t)) return false;
  const low = t.toLowerCase();
  return !(song && song.artists.some((a) => a && low.includes(a.toLowerCase())) && low.includes(song.title.toLowerCase()));
}

export const MAX_INTRO = 30_000;
export const MIN_INTRO = 5_000; // korter = er wordt (vrijwel) meteen gezongen

/**
 * Fragment voor de intro-ronde op basis van gesynchroniseerde lyrics: van 0:00 tot vlak voor de eerste gezongen regel
 * (max 30 sec). Wordt er meteen gezongen, dan tot de tweede regel (max 10 sec): `early` = host even controleren.
 */
export function introClip(lyrics: { ms: number; text: string }[] | undefined, song?: { title: string; artists: string[] }): { durationMs: number; early: boolean } | undefined {
  const lines = (lyrics ?? []).filter((l) => isSung(l.text, song));
  if (!lines.length) return;
  const first = lines[0].ms;
  if (first >= MIN_INTRO) return { durationMs: Math.min(first - 300, MAX_INTRO), early: false };
  const next = lines.find((l) => l.ms >= 3000)?.ms ?? 8000;
  return { durationMs: Math.max(3000, Math.min(next - 300, 10_000)), early: true };
}

export const OUTRO_MS = 20_000;

/** Outro: de laatste 20 seconden van het nummer (lengte onbekend = undefined). */
export function outroClip(s: { trackMs?: number }): { startMs: number; durationMs: number } | undefined {
  if (!s.trackMs || s.trackMs <= 0) return;
  const durationMs = Math.min(OUTRO_MS, s.trackMs);
  return { startMs: s.trackMs - durationMs, durationMs };
}

const distinctWords = (lines: string[]) => new Set(lines.join(' ').toLowerCase().match(/\p{L}+/gu)).size;

/** Te herhalend om een nummer aan te herkennen (bv. "nee, nee, nee, nee"): te weinig verschillende woorden. */
export const isRepetitive = (lines: string[]) => distinctWords(lines) < 8;

/** 4 regels voor de vertaalde ronde: het eerste gevarieerde stuk vanaf het refrein, anders het meest gevarieerde. */
export function translateChunk(lyrics: { ms: number; text: string }[] | undefined, startMs: number): string[] {
  const sung = (lyrics ?? []).filter((l) => /\p{L}/u.test(l.text));
  const from = Math.max(0, sung.findIndex((l) => l.ms >= startMs));
  const windows = Array.from({ length: Math.max(1, sung.length - 3) }, (_, i) => sung.slice(i, i + 4).map((l) => l.text));
  const order = [...windows.slice(from), ...windows.slice(0, from)];
  return order.find((w) => distinctWords(w) >= 12) ?? order.reduce((a, b) => (distinctWords(b) > distinctWords(a) ? b : a), order[0]);
}

/** Problemen met een vraag (de editor toont ze als waarschuwing; opslaan blijft mogelijk). */
export function checkQuestion(q: Question): string[] {
  const out: string[] = [];
  const songs = q.type === 'parody' && q.play ? [...q.songs, q.play] : q.songs;
  if (!q.songs.length && !SONG_OPTIONAL.includes(q.type)) out.push('Geen nummer');
  for (const s of songs) {
    const name = s.title || '(zonder titel)';
    if (!s.title.trim()) out.push('Nummer zonder titel');
    if (!s.artists.length) out.push(`${name}: geen artiest`);
    if (!s.year || s.year < 1900) out.push(`${name}: geen jaar`);
    if (!s.uri && !s.youtubeId && !(q.type === 'medley' && q.mix)) out.push(`${name}: geen Spotify- of YouTube-bron`);
    if (s.durationMs <= 0 && ['title_artist', 'year_exact', 'year_decade', 'year_order', 'timeline', 'lyrics_finish', 'medley', 'intro', 'outro', 'connection', 'soundtrack'].includes(q.type)) out.push(`${name}: fragment zonder lengte`);
  }
  switch (q.type) {
    case 'year_order':
      if (q.songs.length !== 3) out.push(`Oud of nieuw heeft 3 nummers nodig (nu ${q.songs.length})`);
      break;
    case 'medley':
      if (q.songs.length < 2 || q.songs.length > 6) out.push(`Een medley heeft 2 tot 6 nummers (nu ${q.songs.length})`);
      break;
    case 'lyrics_finish':
      if (!q.answer?.trim()) out.push('Geen zin om aan te vullen');
      break;
    case 'rebus':
      if (!q.puzzle?.length) out.push('Geen puzzel');
      break;
    case 'translated':
      if (!q.lines?.some((l) => l.trim())) out.push('Geen vertaalde regels');
      else if (isRepetitive(q.lines)) out.push('Vertaling is erg herhalend (bijna steeds dezelfde woorden): kies een ander stuk tekst of laat Claude het aanpassen');
      break;
    case 'year_decade': {
      const d = Math.floor((q.songs[0]?.year ?? 0) / 10) * 10;
      if (!q.options?.includes(d)) out.push(`De decennium-opties missen het goede antwoord (${d})`);
      break;
    }
    case 'parody':
      if (!q.play) out.push('Geen parodie om af te spelen');
      break;
    case 'intro':
      if (q.songs[0]?.startMs) out.push('Een intro begint normaal op 0:00');
      if (q.songs[0] && q.songs[0].durationMs < MIN_INTRO) out.push('Korte intro: er wordt (bijna) meteen gezongen, controleer het eindpunt');
      break;
    case 'outro': {
      const s = q.songs[0];
      if (s && !s.trackMs) out.push('Lengte van het nummer onbekend: zet het startmoment zelf op ±20 sec voor het eind');
      else if (s?.trackMs && s.startMs + s.durationMs < s.trackMs - 1500) out.push('Een outro loopt normaal tot het eind van het nummer');
      break;
    }
    case 'artist_photo':
      if (!q.image) out.push('Geen foto');
      if (!q.answer?.trim()) out.push('Geen antwoord (wie is het?)');
      break;
    case 'video_still':
      if (!q.image) out.push('Geen screenshot uit de clip');
      break;
    case 'connection':
      if (q.songs.length < 3 || q.songs.length > 6) out.push(`De rode draad heeft 3 tot 6 nummers (nu ${q.songs.length})`);
      if (!q.answer?.trim()) out.push('Geen verband ingevuld');
      break;
    case 'trivia': {
      if (!q.ask?.trim()) out.push('Geen vraag');
      if (!q.answer?.trim()) out.push('Geen antwoord');
      const opts = (q.choices ?? []).filter((c) => c.trim());
      if (q.choices?.length && opts.length < 2) out.push('Meerkeuze heeft minstens 2 opties nodig');
      if (opts.length >= 2 && q.answer?.trim() && !opts.includes(q.answer)) out.push('Geen van de opties is als goed antwoord gekozen');
      if (q.songs.length > 1) out.push('Een kennisvraag heeft hooguit één nummer');
      break;
    }
    case 'soundtrack':
      if (!q.answer?.trim()) out.push('Geen film, serie of game ingevuld');
      break;
  }
  return out;
}

/** Problemen met een ronde (zonder die van de vragen zelf). */
export function checkRound(r: Round): string[] {
  const out: string[] = [];
  if (r.off) out.push('Ronde staat uit in de instellingen (wordt overgeslagen in het spel)');
  else if (!r.questions.length) out.push('Ronde zonder vragen (wordt overgeslagen in het spel)');
  if (r.type === 'timeline' && !r.startCards?.length) out.push('Tijdlijn zonder startkaarten');
  if (r.questions.some((q) => q.type !== r.type)) out.push('Vraag van een ander type dan de ronde');
  return out;
}

/** Korte samenvatting van een vraag in één regel (editor). */
export function summarize(q: Question): string {
  const first = q.songs[0];
  const name = first ? `${first.title || '(zonder titel)'} – ${first.artists.join(', ') || '?'}` : '(nog geen nummer)';
  switch (q.type) {
    case 'year_order':
    case 'medley':
      return q.songs.map((s) => s.title || '?').join(' · ') || '(nog geen nummers)';
    case 'rebus':
      return `${(q.puzzle ?? []).map((p) => (typeof p === 'string' ? p : p.emoji + (p.minus ? `−${p.minus}` : ''))).join(' ')}  →  ${name}`;
    case 'lyrics_finish':
      return `“${q.answer ?? ''}”  →  ${name}`;
    case 'translated':
      return `“${q.lines?.[0] ?? ''}…”  →  ${name}`;
    case 'parody':
      return `${q.play?.title ?? '?'}  →  ${name}`;
    case 'artist_photo':
      return `${q.image ? '' : '(geen foto) '}${q.ask ? `${q.ask}  →  ` : ''}${q.answer || '?'}`;
    case 'video_still':
      return `${q.image ? '' : '(geen screenshot) '}${name}`;
    case 'connection':
      return `${q.answer || '?'}  ←  ${q.songs.map((s) => s.title || '?').join(' · ') || '(nog geen nummers)'}`;
    case 'trivia':
      return `${q.ask || '(geen vraag)'}  →  ${q.answer || '?'}`;
    case 'soundtrack':
      return `${q.answer || '?'}  ←  ${name}`;
    default:
      return `${name}${first?.year ? ` (${first.year})` : ''}`;
  }
}

/** JSON met gesorteerde sleutels en zonder lege waarden: om te vergelijken of iets echt veranderd is. */
export function stableJson(x: unknown): string {
  return JSON.stringify(x, (_k, v) =>
    v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => [k, v[k]])) : v,
  );
}
