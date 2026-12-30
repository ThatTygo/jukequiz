import { parseArgs } from 'node:util';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import type { Question, QuestionType, Quiz, RebusPart, Round, Song } from '../shared/types.ts';
import { matchArtist, similarity } from '../server/grading.ts';
import { askClaude } from './claude.ts';
import * as P from './prompts.ts';
import { chorusStart, deezerTrack, fetchPlaylist, lyrics, musicBrainzYear, playlistId, searchTrack, verified, type Track } from './sources.ts';
import { askParodies, parodyQuestions } from './parody.ts';
import { buildMix, hasFfmpeg } from './mix.ts';
import { DEFAULT_ROUNDS, isRepetitive, MANUAL_TYPES, translateChunk } from '../shared/quiz.ts';
import { clip, decadeOptions, hasIntro, introQuestion, outroQuestion, lyricsQuestion, medleyQuestion, missingPuzzle, orderQuestion, picker, pickVariant, shuffle, simple, song } from './build.ts';

const TITLES: Record<QuestionType, string> = {
  title_artist: 'Wie en wat?', year_exact: 'Welk jaar?', year_decade: 'Welk decennium?', year_order: 'Oud of nieuw?',
  timeline: 'De tijdlijn', lyrics_finish: 'Finish the lyrics', rebus: 'Rebus', translated: 'Lost in translation',
  medley: 'Medley', parody: 'Parodie!', intro: 'Raad de intro', outro: 'Raad de outro',
  // zelf in te vullen in de editor: alleen klaargezet (nummers uit de playlist of lege vragen)
  artist_photo: 'Wie is dit?', video_still: 'Welke videoclip?', connection: 'De rode draad', trivia: 'Muziekkennis', soundtrack: 'Film, serie of game',
};
const BLANK: QuestionType[] = ['connection', 'trivia', 'soundtrack']; // lege vragen, nummers kies je zelf
const SONGS_PER_Q: Partial<Record<QuestionType, number>> = { year_order: 3, medley: 4, parody: 0 };
const NEEDS_LYRICS: QuestionType[] = ['lyrics_finish', 'translated', 'intro'];
const NEEDS_CLAUDE: QuestionType[] = ['translated', 'parody'];
const REBUS_CYCLE = ['emoji', 'classic', 'missing', 'missing', 'emoji', 'classic'] as const;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { name: { type: 'string' }, rounds: { type: 'string' }, 'per-round': { type: 'string' }, 'no-claude': { type: 'boolean' } },
});
if (!positionals[0]) {
  console.log(`Gebruik: npm run prep -- <spotify-playlist-link> [--name feest] [--rounds title_artist,year_exact,…] [--per-round 5] [--no-claude]
Vraagtypes: ${Object.keys(TITLES).join(', ')}`);
  process.exit(1);
}
const useClaude = !values['no-claude'];
const perRound = values['per-round'] ? Number(values['per-round']) : undefined;
let plan: [QuestionType, number][] = values.rounds
  ? values.rounds.split(',').map((r) => [r.trim() as QuestionType, perRound ?? DEFAULT_ROUNDS.find(([t]) => t === r.trim())?.[1] ?? 5])
  : DEFAULT_ROUNDS.map(([t, n]) => [t, perRound ?? n]);
for (const [t] of plan) if (!(t in TITLES)) throw new Error(`Onbekend vraagtype: ${t}`);
if (!useClaude) plan = plan.filter(([t]) => !NEEDS_CLAUDE.includes(t));

const warnings: string[] = [];
const isArr = (x: unknown): x is any[] => Array.isArray(x);

async function mapLimit<T>(items: T[], limit: number, fn: (x: T) => Promise<void>) {
  const queue = [...items];
  await Promise.all(Array.from({ length: limit }, async () => { while (queue.length) await fn(queue.shift()!); }));
}

// ---------- 1. playlist ----------
console.log('🎵 Playlist ophalen…');
const { name, tracks } = await fetchPlaylist(playlistId(positionals[0]));
console.log(`   ${tracks.length} nummers in "${name}"`);
const need = plan.reduce((s, [t, n]) => s + n * (SONGS_PER_Q[t] ?? 1), 0);
let pool = shuffle(tracks).slice(0, Math.round(need * 1.5) + 10);

// ---------- 2. soortgelijke nummers als de playlist te klein is ----------
if (useClaude && tracks.length < need) {
  console.log(`🤖 Playlist is klein (${tracks.length} < ${need}): soortgelijke nummers zoeken…`);
  const sim = await askClaude('soortgelijke nummers', P.similarPrompt(tracks.slice(0, 80), need - tracks.length + 5), isArr);
  for (const s of sim ?? []) {
    const t = verified(await searchTrack(s.title, s.artist).catch(() => undefined), s.title, s.artist);
    if (t && !pool.some((p) => p.uri === t.uri)) pool.push(t);
  }
}

// ---------- 3. jaartallen (MusicBrainz) en lyrics (LRCLIB) ----------
console.log(`🔎 Jaartallen en lyrics opzoeken voor ${pool.length} nummers (MusicBrainz: 1 per seconde)…`);
let done = 0;
await Promise.all([
  (async () => { for (const t of pool) if (t.isrc) t.mbYear = await musicBrainzYear(t.isrc); })(),
  mapLimit(pool, 2, async (t) => {
    t.lyrics = await lyrics(t);
    if (++done % 10 === 0) console.log(`   lyrics ${done}/${pool.length}`);
  }),
]);
for (const t of pool) t.year = t.mbYear && t.mbYear < t.spotifyYear ? t.mbYear : t.spotifyYear || t.mbYear || 0;
pool = pool.filter((t) => t.year > 0);

// ---------- 4. nummers verdelen over de rondes ----------
const pick = picker(pool);
const hasLyrics = (t: Track) => (t.lyrics?.length ?? 0) >= 8;
const spare = (type: QuestionType) => (type === 'medley' ? 4 : 0); // reserve voor nummers die Deezer niet heeft
const alloc = plan.map(([type, n]) => {
  if (type === 'parody' || BLANK.includes(type)) return [];
  if (type === 'intro') {
    // Liefst nummers met een echte intro; anders aanvullen met nummers waarin meteen gezongen wordt.
    const ts = pick(n, (t) => hasLyrics(t) && hasIntro(t));
    return ts.length < n ? [...ts, ...pick(n - ts.length, (t) => hasLyrics(t) && !ts.includes(t))] : ts;
  }
  return pick(n * (SONGS_PER_Q[type] ?? 1) + spare(type), NEEDS_LYRICS.includes(type) ? hasLyrics : undefined);
});
const songsOf = (type: QuestionType) => alloc[plan.findIndex(([t]) => t === type)] ?? [];

const chunkFrom = (t: Track) => translateChunk(t.lyrics, chorusStart(t));

// ---------- 5. Claude: jaar-check, rebussen, lyrics-regel, vertalingen, parodieën ----------
const parodyCount = plan.find(([t]) => t === 'parody')?.[1] ?? 0;
const rebusSongs = songsOf('rebus'), lyricSongs = songsOf('lyrics_finish'), transSongs = songsOf('translated');
if (useClaude) console.log('🤖 Claude maakt de vragen (dit kan een paar minuten duren)…');
const [years, rebus, lyricPicks, trans, parodies] = useClaude
  ? await Promise.all([
      askClaude('jaartallen', P.yearsPrompt(pool), (x): x is [number, number][] => isArr(x)),
      rebusSongs.length ? askClaude('rebussen', P.rebusPrompt(rebusSongs), isArr) : undefined,
      lyricSongs.length ? askClaude('lyrics-regels', P.lyricsPrompt(lyricSongs), isArr) : undefined,
      transSongs.length ? askClaude('vertalingen', P.translatePrompt(transSongs.map((t) => ({ title: t.title, artist: t.artists[0], lines: chunkFrom(t) }))), isArr) : undefined,
      parodyCount ? askParodies(tracks, parodyCount) : undefined,
    ])
  : [];

const unchecked = years ? 0 : pool.filter((t) => !t.mbYear).length;
if (unchecked) warnings.push(`${unchecked} nummers: jaartal niet gecontroleerd (alleen Spotify, kan een remaster-jaar zijn)`);
for (const [i, y] of years ?? []) {
  const t = pool[i];
  if (!t || typeof y !== 'number' || y < 1900) continue;
  if (Math.abs(y - t.year) >= 2) warnings.push(`Jaar aangepast: ${t.title} – ${t.artists[0]}: ${t.year} → ${y} (Spotify ${t.spotifyYear}, MusicBrainz ${t.mbYear ?? '?'})`);
  t.year = y;
}

// ---------- 6. vragen bouwen ----------
const chunks = <T>(a: T[], n: number) => Array.from({ length: Math.floor(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));
// Zonder Claude: eerste gewone regel (≥ 4 woorden, Latijns schrift) vanaf het refrein.
const fallbackLine = (t: Track) =>
  Math.max(1, (t.lyrics ?? []).findIndex((l) => l.ms > chorusStart(t) + 1000 && l.text.split(' ').length >= 4 && /^[\p{Script=Latin}\d\s\p{P}]+$/u.test(l.text)));


const slug = (values.name ?? name).toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'quiz';
// De server zet QUIZ_DIR (tijdelijke map, daarna naar de database) en MEDIA_DIR (media per account).
const outDir = process.env.QUIZ_DIR ?? 'quizzes';
let file = `${outDir}/${slug}.json`;
for (let n = 2; existsSync(file); n++) file = `${outDir}/${slug}-${n}.json`; // nooit een (handmatig aangepaste) quiz overschrijven
const mediaDir = `${process.env.MEDIA_DIR ?? 'media'}/${file.split('/').pop()!.replace(/\.json$/, '')}`; // eigen map per quiz
const ffmpeg = hasFfmpeg();
if (!ffmpeg && plan.some(([t]) => t === 'medley')) warnings.push('ffmpeg niet gevonden: medleys worden live gemixt op de tv. Voor kant-en-klare mixen: sudo apt install ffmpeg');

const rounds: Round[] = [];
for (const [r, [type, n]] of plan.entries()) {
  const ts = alloc[r];
  let questions: Question[] = [];
  const round: Round = { type, title: TITLES[type], questions };
  switch (type) {
    case 'title_artist':
    case 'year_exact':
    case 'timeline':
      questions = ts.map((t) => simple(type, t));
      break;
    case 'year_decade':
      questions = ts.map((t) => ({ ...simple(type, t), options: decadeOptions(t.year) }));
      break;
    case 'year_order':
      questions = chunks(ts, 3).map(orderQuestion);
      break;
    case 'medley': {
      console.log(`🎛  Medley-mixen maken${ffmpeg ? '' : ' (zonder ffmpeg: de tv mixt live)'}…`);
      // Nummers die bij Deezer staan eerst, zodat zoveel mogelijk medleys echt gemixt worden.
      const onDeezer = new Set<string>();
      for (const t of ts) if (await deezerTrack(t.title, t.artists[0])) onDeezer.add(t.uri);
      const ordered = [...ts.filter((t) => onDeezer.has(t.uri)), ...ts.filter((t) => !onDeezer.has(t.uri))];
      questions = chunks(ordered.slice(0, ts.length - spare(type)), 4).map(medleyQuestion);
      for (const [i, q] of questions.entries()) q.mix = await buildMix(q.songs, `${mediaDir}/medley-${i + 1}.mp3`, ffmpeg, (m) => warnings.push(m));
      break;
    }
    case 'lyrics_finish':
      questions = ts.flatMap((t, i) => lyricsQuestion(t, lyricPicks?.find((p: any) => p?.i === i)?.line ?? fallbackLine(t)) ?? []);
      break;
    case 'rebus':
      questions = ts.map((t, i) => {
        const data = rebus?.find((x: any) => x?.i === i);
        let variant: (typeof REBUS_CYCLE)[number] = REBUS_CYCLE[i % REBUS_CYCLE.length];
        if ((variant === 'emoji' && !isArr(data?.emoji)) || (variant === 'classic' && !isArr(data?.classic))) variant = 'missing';
        const puzzle: RebusPart[] = variant === 'emoji' ? data.emoji : variant === 'classic' ? data.classic : missingPuzzle(t.title, i % 2 === 0);
        return { type, variant, puzzle, songs: [clip(t)] };
      });
      break;
    case 'translated':
      questions = ts.flatMap((t, i) => {
        const x = trans?.find((y: any) => y?.i === i);
        const variant = pickVariant(x, i);
        if (variant && isRepetitive(x[variant])) warnings.push(`Vertaald: "${t.title}" is erg herhalend; kies in de editor een ander stuk tekst`);
        return variant ? [{ type, variant, lines: x[variant], songs: [clip(t)] } as Question] : [];
      });
      break;
    case 'parody':
      questions = await parodyQuestions(parodies, parodyCount, (m) => warnings.push(m));
      break;
    case 'intro':
      questions = ts.flatMap((t) => {
        const q = introQuestion(t);
        if (q?.early) warnings.push(`Intro: in "${t.title} – ${t.artists[0]}" wordt meteen gezongen; controleer het eindpunt in de editor`);
        return q ? [q.question] : [];
      });
      break;
    case 'outro':
      questions = ts.filter((t) => t.durationMs > 0).map(outroQuestion);
      break;
    case 'artist_photo': // antwoord = de artiest, het nummer klinkt bij de onthulling; foto voeg je zelf toe
      questions = ts.map((t) => ({ type, songs: [clip(t)], answer: t.artists[0] }));
      break;
    case 'video_still': // screenshot uit de clip voeg je zelf toe
      questions = ts.map((t) => simple(type, t));
      break;
    case 'connection':
    case 'trivia':
    case 'soundtrack':
      questions = Array.from({ length: n }, () => ({ type, songs: [], answer: '', ...(type === 'trivia' && { ask: '' }) }));
      break;
  }
  if (MANUAL_TYPES.includes(type) && questions.length) warnings.push(`Ronde "${TITLES[type]}": vul de vragen zelf aan in de editor (${type === 'artist_photo' || type === 'video_still' ? 'foto per vraag' : BLANK.includes(type) && type !== 'trivia' ? 'nummers en antwoord' : 'vraag en antwoord'})`);
  if (type === 'timeline') round.startCards = shuffle(pool.filter((t) => !ts.includes(t))).slice(0, 10).map((t) => song(t, 0, 0));
  round.questions = questions;
  if (questions.length) rounds.push(round);
  else warnings.push(`Ronde "${TITLES[type]}" overgeslagen: geen geschikte nummers/antwoorden`);
}
rounds.forEach((r, i) => (r.title = `Ronde ${i + 1}: ${r.title}`));

// ---------- 7. opslaan ----------
mkdirSync(outDir, { recursive: true });
// De hele playlist gaat mee, zodat je in de editor nummers kunt toevoegen die nog niet in de quiz zitten.
const playlist = tracks.map((t) => song(t, 0, 20000));
writeFileSync(file, JSON.stringify({ title: values.name ?? name, rounds, playlist } satisfies Quiz, null, 2));

console.log(`\n✅ Quiz opgeslagen: ${file}`);
for (const r of rounds) console.log(`   ${r.title}: ${r.questions.length} vragen`);
const noLyrics = pool.filter((t) => !t.lyrics).length;
if (noLyrics) warnings.push(`${noLyrics} van ${pool.length} nummers zonder (gesynchroniseerde) lyrics bij LRCLIB`);
if (warnings.length) console.log(`\n⚠ Controleer:\n${warnings.map((w) => `   - ${w}`).join('\n')}`);
