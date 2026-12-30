// Claude in de editor: één vraag aanpassen, vragen bij een ronde maken, een ronde of quiz herzien.
// Het resultaat gaat als voorbeeld naar de editor; pas na "Toepassen" komt het in de quiz.
import type { Question, QuestionType, Quiz, Round, Song } from '../shared/types.ts';
import { checkQuestion, decadeOptions, introClip, isRepetitive, MANUAL_TYPES, missingPuzzle, outroClip, stableJson, translateChunk, TYPE_NAMES } from '../shared/quiz.ts';
import { askClaude } from '../prep/claude.ts';
import * as P from '../prep/prompts.ts';
import { clip, introQuestion, lyricsQuestion, outroQuestion, medleyQuestion, orderQuestion, pickVariant, simple } from '../prep/build.ts';
import { chorusStart, lyrics, musicBrainzYear, searchTrack, trackByUri, verified, type Track } from '../prep/sources.ts';
import { askParodies, parodyQuestions } from '../prep/parody.ts';
import { similarity } from './grading.ts';

type Log = (line: string) => void;

const FIELDS = `Een vraag is JSON met deze velden:
- "id": NIET veranderen (nieuwe vragen: weglaten)
- "type": het vraagtype, NIET veranderen
- "songs": de te raden nummers: [{"title", "artists": [..], "year", "uri"?, "youtubeId"?, "startMs", "durationMs", "alt"?: [andere geldige titels]}].
  Kies je een ander nummer, laat dan "uri" weg; dat zoeken wij zelf op Spotify op. startMs/durationMs = welk fragment klinkt (ms).
- rebus: "variant": "emoji" | "classic" | "missing" en "puzzle": array. emoji = emoji-strings die de titel uitbeelden;
  classic = strings ("+r", "en") en objecten {"emoji": "🌳", "minus": "b"} (letters eraf van het woord voor de emoji); missing = één string (anagram of titel zonder klinkers).
- lyrics_finish: "answer" = de songtekstregel die spelers moeten aanvullen (de muziek stopt vlak ervoor).
- translated: "variant": "literal" (letterlijk vertaald) | "chain" (Google Translate-keten) en "lines": de vertaalde regels. Noem nooit titel of artiest.
- year_decade: "options": 4 decennia, bv. [1970, 1980, 1990, 2000], met het goede decennium erbij.
- year_order: precies 3 songs (spelers zetten ze op volgorde van jaar). medley: 2 tot 6 songs.
- parody: "play" = de parodie die klinkt (met "youtubeId" of "uri", "startMs", "durationMs"); "songs" = het origineel (het antwoord).
- intro: één song met "startMs": 0; "durationMs" = de intro tot de zang begint (dat rekenen wij zelf uit de lyrics uit). Kies nummers met een herkenbare intro.`;

/** Zonder hoezen, mixen en playlist: korter voor Claude. */
const compact = (x: unknown) => JSON.stringify(x, (k, v) => (['cover', 'mix', 'fromPlaylist', 'playlist'].includes(k) ? undefined : v));
const isObj = (x: unknown): x is Record<string, any> => !!x && typeof x === 'object' && !Array.isArray(x);
const validQuestion = (x: unknown, type: QuestionType): x is Question => isObj(x) && x.type === type && Array.isArray(x.songs);

// ---------- nummers opzoeken en aanvullen ----------

async function trackFor(s: { title: string; artist?: string; artists?: string[] }): Promise<Track | undefined> {
  const artist = s.artist ?? s.artists?.[0] ?? '';
  const t = verified(await searchTrack(s.title, artist).catch(() => undefined), s.title, artist);
  if (!t) return;
  if (t.isrc) t.mbYear = await musicBrainzYear(t.isrc);
  t.year = t.mbYear && t.mbYear < t.spotifyYear ? t.mbYear : t.spotifyYear || t.mbYear || 0;
  t.lyrics = await lyrics(t);
  return t;
}

/** Nummers die Claude nieuw koos (geen uri/youtubeId) opzoeken op Spotify; hoezen van bekende nummers terugzetten. */
async function resolveSongs(songs: Song[], known: Map<string, Song>, log: Log): Promise<Song[]> {
  const out: Song[] = [];
  for (const s of songs) {
    if (!isObj(s) || typeof s.title !== 'string') continue;
    const base: Song = { title: s.title, artists: Array.isArray(s.artists) ? s.artists.map(String) : [], year: Number(s.year) || 0, startMs: Number(s.startMs) || 0, durationMs: Number(s.durationMs) || 20000, ...(s.alt ? { alt: s.alt } : {}) };
    const old = (s.uri && known.get(s.uri)) || undefined;
    if (old) {
      // Bekend nummer: oude velden (en volgorde) houden, alleen wat Claude mag aanpassen overnemen.
      out.push({ ...old, title: base.title, artists: base.artists, year: base.year || old.year, startMs: base.startMs, durationMs: base.durationMs, ...(base.alt ? { alt: base.alt } : {}) });
      continue;
    }
    if (s.uri || s.youtubeId) {
      out.push({ ...base, ...(s.uri ? { uri: s.uri } : {}), ...(s.youtubeId ? { youtubeId: s.youtubeId } : {}) });
      continue;
    }
    const t = await trackFor({ title: s.title, artists: base.artists });
    if (!t) {
      log(`⚠ Niet gevonden op Spotify: ${s.title} – ${base.artists[0] ?? '?'} (vul zelf een bron in)`);
      out.push(base);
      continue;
    }
    log(`🔎 ${t.title} – ${t.artists[0]} (${t.year})`);
    out.push({ ...clip(t, base.durationMs), title: base.title || t.title, alt: base.alt });
  }
  return out;
}

/** Finish the lyrics: fragment laten stoppen vlak voor de (nieuwe) zin. */
async function alignLyrics(q: Question, log: Log) {
  const s = q.songs[0];
  if (q.type !== 'lyrics_finish' || !q.answer || !s?.uri) return;
  const t = await trackByUri(s.uri).catch(() => undefined);
  if (!t) return;
  t.lyrics = await lyrics(t);
  const lines = t.lyrics ?? [];
  let best = -1, score = 0;
  lines.forEach((l, i) => {
    const sc = similarity(l.text, q.answer!);
    if (sc > score) (score = sc), (best = i);
  });
  if (best < 0 || score < 0.6) return log('⚠ Zin niet gevonden in de lyrics: controleer het startmoment');
  const built = lyricsQuestion({ ...t, year: s.year }, best);
  if (built) Object.assign(s, { startMs: built.songs[0].startMs, durationMs: built.songs[0].durationMs }), (q.answer = lines[best].text);
}

/** Intro: eindpunt uit de lyrics (tot de eerste gezongen regel), bij een nieuw nummer of als het niet op 0:00 begint. */
async function alignIntro(q: Question, before: Question | undefined, log: Log) {
  const s = q.songs[0];
  if (q.type !== 'intro' || !s?.uri || (s.startMs === 0 && before?.songs[0]?.uri === s.uri)) return;
  const t = await trackByUri(s.uri).catch(() => undefined);
  const c = t && introClip(await lyrics(t), t);
  if (!c) return log(`⚠ ${s.title}: geen lyrics, controleer het eindpunt van de intro`);
  Object.assign(s, { startMs: 0, durationMs: c.durationMs });
  if (c.early) log(`⚠ ${s.title}: er wordt meteen gezongen, controleer het eindpunt`);
}

const knownSongs = (qs: Question[]) => new Map(qs.flatMap((q) => [...q.songs, ...(q.play ? [q.play] : [])]).filter((s) => s.uri).map((s) => [s.uri!, s]));

/** Outro: altijd de laatste 20 seconden (lengte van het nummer zo nodig opzoeken). */
async function alignOutro(q: Question) {
  const s = q.songs[0];
  if (q.type !== 'outro' || !s) return;
  if (!s.trackMs && s.uri) s.trackMs = (await trackByUri(s.uri).catch(() => undefined))?.durationMs;
  const c = outroClip(s);
  if (c) Object.assign(s, c);
}

async function fixQuestion(raw: Question, before: Question | undefined, known: Map<string, Song>, log: Log): Promise<Question> {
  const q: Question = { ...raw, songs: await resolveSongs(raw.songs, known, log) };
  if (raw.play) q.play = (await resolveSongs([raw.play], known, log))[0];
  if (before?.id) q.id = before.id;
  const ids = (x: Song[]) => stableJson(x.map((s) => [s.uri, s.youtubeId, s.title]));
  if (before?.mix && ids(before.songs) === ids(q.songs)) q.mix = before.mix; // zelfde nummers: mix behouden
  else delete q.mix;
  if (q.type === 'lyrics_finish' && q.answer !== before?.answer) await alignLyrics(q, log);
  await alignIntro(q, before, log);
  await alignOutro(q);
  for (const p of checkQuestion(q)) log(`⚠ ${p}`);
  return q;
}

// ---------- 1. één vraag aanpassen ----------

export async function editQuestion(question: Question, prompt: string, log: Log): Promise<Question> {
  log('🤖 Claude past de vraag aan…');
  const raw = await askClaude(
    'vraag aanpassen',
    `Je helpt een quizmaster met een muziekquiz (voor een avond met vrienden). Pas deze vraag aan volgens de wens hieronder en geef de HELE vraag terug.\n\n${FIELDS}\n\nVraag (${TYPE_NAMES[question.type]}):\n${compact(question)}\n\nWens van de quizmaster: ${prompt}\n\nFormaat: één JSON-object (de vraag).`,
    (x): x is Question => validQuestion(x, question.type),
    question.type === 'parody',
  );
  if (!raw) throw new Error('Claude gaf geen bruikbaar antwoord');
  return fixQuestion(raw, question, knownSongs([question]), log);
}

// ---------- 2. vragen bij een ronde maken ----------

const SONGS_PER: Partial<Record<QuestionType, number>> = { year_order: 3, medley: 4 };

export async function addQuestions(round: Round, quiz: Quiz, prompt: string, count: number, log: Log): Promise<Question[]> {
  const type = round.type;
  count = Math.max(1, Math.min(10, count || 3));
  const used = quiz.rounds.flatMap((r) => r.questions.flatMap((q) => q.songs.map((s) => `${s.title} – ${s.artists[0]}`)));
  const playlist = (quiz.playlist ?? []).map((s) => `${s.title} – ${s.artists[0]}`).filter((x) => !used.includes(x)).slice(0, 150);

  if (type === 'parody') {
    log('🤖 Claude zoekt parodieën (met internet)…');
    const context = (quiz.playlist?.length ? quiz.playlist : quiz.rounds.flatMap((r) => r.questions.flatMap((q) => q.songs))).map((s) => ({ title: s.title, artists: s.artists }));
    const qs = await parodyQuestions(await askParodies(context, count, prompt), count, (m) => log(`⚠ ${m}`));
    if (!qs.length) throw new Error('Geen bruikbare parodieën gevonden');
    return qs;
  }

  const n = SONGS_PER[type] ?? 1;
  log(`🤖 Claude kiest ${count} nieuwe vragen voor "${round.title}"…`);
  const picks = await askClaude(
    'vragen erbij',
    `Je helpt een quizmaster met een muziekquiz. Bedenk ${count} nieuwe vragen voor de ronde "${round.title}" (${TYPE_NAMES[type]}).
Elke vraag heeft ${n} bekend(e), herkenbaar(e) nummer(s)${n > 1 ? ' (verschillende jaren, zodat het te raden is)' : ''}.
${type === 'intro' ? 'Kies nummers met een herkenbare intro: het begin (voordat er gezongen wordt) moet al te raden zijn.\n' : ''}${type === 'rebus' ? 'Geef per vraag ook een puzzel die de TITEL uitbeeldt: "variant": "emoji" (2–6 emoji) of "classic" (klassieke rebus met strings en {"emoji","minus"}).\n' : ''}
Deze nummers zitten al in de quiz (niet opnieuw kiezen):
${used.join('\n') || '(nog geen)'}
${playlist.length ? `\nKies bij voorkeur uit deze playlist van de quiz:\n${playlist.join('\n')}\n` : ''}
Wens van de quizmaster: ${prompt || '(geen, kies zelf passende nummers)'}

Formaat: [{"songs": [{"title": "...", "artist": "..."}]${type === 'rebus' ? ', "variant": "emoji", "puzzle": ["👑", "🐝"]' : ''}}]`,
    (x): x is { songs: { title: string; artist: string }[]; variant?: string; puzzle?: any[] }[] => Array.isArray(x),
  );
  if (!picks?.length) throw new Error('Claude gaf geen bruikbaar antwoord');

  const groups: { tracks: Track[]; pick: (typeof picks)[number] }[] = [];
  for (const p of picks.slice(0, count)) {
    const tracks: Track[] = [];
    for (const s of p.songs ?? []) {
      const t = await trackFor(s);
      if (t) log(`🔎 ${t.title} – ${t.artists[0]} (${t.year})`), tracks.push(t);
      else log(`⚠ Niet gevonden op Spotify: ${s.title} – ${s.artist}`);
    }
    if (tracks.length === n || (type === 'medley' && tracks.length >= 2)) groups.push({ tracks, pick: p });
  }
  if (!groups.length) throw new Error('Geen van de nummers gevonden op Spotify');

  const out: Question[] = [];
  if (type === 'lyrics_finish' || type === 'translated') {
    const ts = groups.map((g) => g.tracks[0]).filter((t) => (t.lyrics?.length ?? 0) >= 8);
    if (ts.length < groups.length) log(`⚠ ${groups.length - ts.length} nummer(s) zonder lyrics overgeslagen`);
    if (type === 'lyrics_finish') {
      log('🤖 Claude kiest de zinnen…');
      const lines = await askClaude('lyrics-regels', P.lyricsPrompt(ts), (x): x is { i: number; line: number }[] => Array.isArray(x));
      ts.forEach((t, i) => {
        const q = lyricsQuestion(t, lines?.find((l) => l?.i === i)?.line ?? Math.max(1, Math.floor((t.lyrics?.length ?? 2) / 3)));
        if (q) out.push(q);
      });
    } else {
      log('🤖 Claude vertaalt…');
      const chunk = (t: Track) => translateChunk(t.lyrics, chorusStart(t));
      const tr = await askClaude('vertalingen', P.translatePrompt(ts.map((t) => ({ title: t.title, artist: t.artists[0], lines: chunk(t) }))), (x): x is any[] => Array.isArray(x));
      ts.forEach((t, i) => {
        const x = tr?.find((y: any) => y?.i === i);
        const variant = pickVariant(x, i);
        if (variant && isRepetitive(x[variant])) log(`⚠ ${t.title}: vertaling is erg herhalend, kies een ander stuk tekst`);
        if (variant) out.push({ type, variant, lines: x[variant], songs: [clip(t)] });
      });
    }
  } else {
    for (const { tracks, pick } of groups) {
      if (type === 'intro') {
        const q = introQuestion(tracks[0]);
        if (!q) log(`⚠ ${tracks[0].title}: geen lyrics, dus geen intro-eindpunt; overgeslagen`);
        else out.push(q.question), q.early && log(`⚠ ${tracks[0].title}: er wordt meteen gezongen, controleer het eindpunt`);
      } else if (type === 'outro') out.push(outroQuestion(tracks[0]));
      else if (type === 'year_order') out.push(orderQuestion(tracks));
      else if (type === 'medley') out.push(medleyQuestion(tracks));
      else if (type === 'rebus') {
        const ok = (pick.variant === 'emoji' || pick.variant === 'classic') && Array.isArray(pick.puzzle) && pick.puzzle.length;
        out.push({ type, variant: ok ? (pick.variant as 'emoji' | 'classic') : 'missing', puzzle: ok ? pick.puzzle : missingPuzzle(tracks[0].title, false), songs: [clip(tracks[0])] });
      } else {
        const q = simple(type, tracks[0]);
        if (type === 'year_decade') q.options = decadeOptions(tracks[0].year);
        out.push(q);
      }
    }
  }
  if (!out.length) throw new Error('Geen bruikbare vragen gemaakt');
  for (const q of out) for (const p of checkQuestion(q)) log(`⚠ ${p}`);
  return out;
}

// ---------- 3. ronde of quiz herzien ----------

async function fixRound(raw: Round, before: Round | undefined, known: Map<string, Song>, log: Log): Promise<Round> {
  const byId = new Map(before?.questions.map((q) => [q.id, q]) ?? []);
  const type = before?.type ?? raw.type;
  const questions: Question[] = [];
  for (const q of raw.questions ?? []) {
    if (!validQuestion(q, type)) continue;
    questions.push(await fixQuestion(q, q.id ? byId.get(q.id) : undefined, known, log));
  }
  const round: Round = { type, title: typeof raw.title === 'string' ? raw.title : (before?.title ?? ''), questions };
  if (before?.startCards) round.startCards = before.startCards;
  return round;
}

export async function reviewRound(round: Round, prompt: string, log: Log): Promise<Round> {
  log('🤖 Claude herziet de ronde…');
  const raw = await askClaude(
    'ronde herzien',
    `Je helpt een quizmaster met een muziekquiz. Herzie deze ronde volgens de wens hieronder en geef de HELE ronde terug ({"title", "type", "questions": [...]}).
Vragen die je niet verandert geef je ongewijzigd terug (met hun "id"). Je mag vragen weghalen, toevoegen of de volgorde veranderen. Het type van de ronde blijft "${round.type}".

${FIELDS}

Ronde:
${compact({ title: round.title, type: round.type, questions: round.questions })}

Wens van de quizmaster: ${prompt}`,
    (x): x is Round => isObj(x) && Array.isArray(x.questions),
    round.type === 'parody',
  );
  if (!raw) throw new Error('Claude gaf geen bruikbaar antwoord');
  return fixRound(raw, round, knownSongs(round.questions), log);
}

export async function reviewQuiz(quiz: Quiz, prompt: string, log: Log): Promise<Quiz> {
  log('🤖 Claude herziet de hele quiz (dit kan even duren)…');
  const raw = await askClaude(
    'quiz herzien',
    `Je helpt een quizmaster met een muziekquiz. Herzie deze quiz volgens de wens hieronder en geef de HELE quiz terug ({"title", "rounds": [{"title", "type", "questions": [...]}]}).
Wat je niet verandert geef je ongewijzigd terug (vragen met hun "id"). Je mag vragen en rondes weghalen, toevoegen of verschuiven; het type van een bestaande ronde blijft gelijk.

${FIELDS}

Quiz:
${compact({ title: quiz.title, rounds: quiz.rounds.filter((r) => !MANUAL_TYPES.includes(r.type)).map((r) => ({ title: r.title, type: r.type, questions: r.questions })) })}

Wens van de quizmaster: ${prompt}`,
    (x): x is Quiz => isObj(x) && Array.isArray(x.rounds),
    quiz.rounds.some((r) => r.type === 'parody') && /parod/i.test(prompt),
  );
  if (!raw) throw new Error('Claude gaf geen bruikbaar antwoord');
  const known = knownSongs(quiz.rounds.flatMap((r) => r.questions));
  const rounds: Round[] = [];
  for (const r of raw.rounds) {
    if (!isObj(r) || !(r.type in TYPE_NAMES) || MANUAL_TYPES.includes(r.type)) continue;
    // Bijbehorende oude ronde: die met dezelfde vraag-ID's, anders zelfde titel.
    const before = quiz.rounds.find((o) => o.type === r.type && (r.questions ?? []).some((q: Question) => q.id && o.questions.some((oq) => oq.id === q.id))) ?? quiz.rounds.find((o) => o.title === r.title);
    rounds.push(await fixRound(r as Round, before, known, log));
  }
  // Zelfgemaakte rondes (foto's, eigen vragen) heeft Claude niet gezien: ongewijzigd terug op hun plek.
  const merged = quiz.rounds.flatMap((r) => (MANUAL_TYPES.includes(r.type) ? [r] : rounds.length ? [rounds.shift()!] : []));
  return { ...quiz, title: typeof raw.title === 'string' ? raw.title : quiz.title, rounds: [...merged, ...rounds] };
}
