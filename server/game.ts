import { randomBytes, randomInt } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { QuizSource } from './quizzes.ts';
import type { Answer, CardEvent, GameState, Overview, Part, PlayCommand, PlayerTimeline, Question, Quiz, Song, Submission, TimerSettings, View } from '../shared/types.ts';
import { grade, sortByYear } from './scoring.ts';
import { newId, stableJson, withIds } from '../shared/quiz.ts';
import { DEFAULT_STYLE, isStyle, validCustom } from '../shared/styles.ts';
import { mergeSettings, type QuizSettings } from '../shared/settings.ts';

/** JSON-bestand lezen; kapot (bv. schijf vol tijdens schrijven) → opzij zetten en verder zonder, anders start de server nooit meer. */
function readJson(file: string): any {
  if (!existsSync(file)) return;
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch (e) {
    console.error(`${file} is kapot, bewaard als ${file}.kapot:`, e);
    renameSync(file, `${file}.kapot`);
  }
}
export const newCode = (length = 4) => Array.from({ length }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ'[randomInt(24)]).join('');

const SETTINGS = process.env.SETTINGS_FILE ?? 'data/settings.json';
let defaults: unknown = readJson(SETTINGS);
/** Standaardinstellingen van de host (voor quizzes zonder eigen instellingen). */
export const defaultSettings = () => mergeSettings(defaults);
export function saveDefaults(x: unknown): QuizSettings {
  defaults = mergeSettings(x);
  mkdirSync(dirname(SETTINGS), { recursive: true });
  writeFileSync(SETTINGS, JSON.stringify(defaults, null, 2));
  return defaults as QuizSettings;
}
export const MAX_PLAYERS = 200; // getest met 150 tegelijk

const str = (x: unknown) => (typeof x === 'string' ? x.slice(0, 200) : '');
const int = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? Math.round(x) : undefined);

/**
 * Antwoord van een telefoon in de juiste vorm, of undefined. Alles van buiten gaat hierdoor:
 * een getal als titel of NaN als jaartal liet anders het nakijken crashen of maakte scores NaN.
 */
export function cleanAnswer(x: unknown): Answer | undefined {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return;
  const a = x as Record<string, unknown>;
  if (a.pass === true) return { pass: true };
  if ('items' in a) return Array.isArray(a.items) ? { items: a.items.slice(0, 10).map((i) => ({ title: str(i?.title), artist: str(i?.artist) })) } : undefined;
  if ('order' in a) return Array.isArray(a.order) ? { order: a.order.slice(0, 10).map(int).filter((n) => n !== undefined) } : undefined;
  for (const k of ['year', 'decade', 'slot', 'choice'] as const) {
    if (k in a) {
      const n = int(a[k]);
      return n === undefined ? undefined : ({ [k]: n } as Answer);
    }
  }
  if ('text' in a) return { text: str(a.text) };
  if ('title' in a || 'artist' in a) return { title: str(a.title), artist: str(a.artist) };
}

/** Elke 2e gele kaart is rood. */
export const reds = (yellows: number) => Math.floor(yellows / 2);

const DEFAULT_TIMER: TimerSettings = { on: false, seconds: 30, autoClose: true };
const after = (s: Song, ms = 20000): Song => ({ ...s, startMs: s.startMs + s.durationMs, durationMs: ms });
const letters = (n: number) => Array.from({ length: n }, (_, i) => String.fromCharCode(65 + i));

const hidden: Song = { title: '?', artists: [], year: 0, startMs: 0, durationMs: 0 };

/**
 * Eén spel (kamer) met eigen staat, opgeslagen in `file`. `source`: waar deze kamer quizzes uit laadt
 * (de quizzes van het account; gastkamers: alleen de openbare catalogus, alleen lezen). `code`: vaste kamercode (gastkamers; de code is ook hun naam),
 * anders een wisselende code van 4 letters (de eigen kamer).
 */
export function createGame(file: string, opts: { source?: QuizSource; code?: string } = {}) {
  let state: GameState = readJson(file) ?? { code: opts.code ?? newCode(), quizFile: '', quiz: { title: '', rounds: [] }, mode: 'solo', phase: 'lobby', round: 0, q: 0, players: [], answers: {} };
  state.players.forEach((p) => (p.connected = false));
  migrateIds();

  /** Oude spelstatus: antwoorden stonden onder "ronde.vraag"; nu onder het vaste vraag-ID. */
  function migrateIds() {
    state.quiz.rounds.forEach((r, ri) =>
      r.questions.forEach((q, qi) => {
        if (q.id) return;
        q.id = newId();
        const old = state.answers[`${ri}.${qi}`];
        if (old) (state.answers[q.id!] = old), delete state.answers[`${ri}.${qi}`];
      }),
    );
  }

  function save() {
    mkdirSync(dirname(file), { recursive: true });
    // Eerst naar een tijdelijk bestand, dan hernoemen: een crash halverwege laat nooit een half bestand achter.
    writeFileSync(`${file}.tmp`, JSON.stringify(state));
    renameSync(`${file}.tmp`, file);
  }

  const source = opts.source ?? { list: () => [], read: () => { throw new Error('Quiz niet gevonden'); } };
  const listQuizzes = () => source.list();

  // ---------- instellingen ----------

  /** Wat nu geldt: standaard, overschreven door die van de geladen quiz. */
  const settings = () => mergeSettings(defaults, state.quiz.settings);

  /** Instellingen van de quiz in het spel zetten (bij laden of als ze zijn aangepast); de host kan ze daarna live wijzigen. */
  function applySettings() {
    const s = settings();
    Object.assign(state, { timer: { ...s.timer }, showQr: s.showQr, showAnswers: s.showAnswers });
    if (s.style !== 'custom' || state.customStyle) state.style = s.style;
  }

  // Antwoorden staan onder het vraag-ID (zonder ID: "ronde.vraag").
  const key = (r = state.round, q = state.q) => state.quiz.rounds[r]?.questions[q]?.id ?? `${r}.${q}`;
  /** Rondes zonder vragen slaat het spel over. */
  const playable = (quiz: Quiz): Quiz => ({ ...quiz, rounds: quiz.rounds.filter((r) => r.questions.length && !r.off) });
  const round = () => state.quiz.rounds[state.round];
  const question = (): Question | undefined => round()?.questions[state.q];

  // ---------- spelers ----------

  function join(code: string, name: string, id?: string): { id?: string; error?: string } {
    if (code.trim().toUpperCase() !== state.code) return { error: 'Onbekende kamercode' };
    const existing = state.players.find((p) => p.id === id);
    if (existing) {
      existing.connected = true;
      return { id: existing.id };
    }
    name = name.replace(/\p{C}/gu, '').trim().slice(0, 24); // geen onzichtbare of stuurtekens (bv. tekst omdraaien)
    if (!name) return { error: 'Vul een naam in' };
    const same = state.players.find((p) => p.name.toLowerCase() === name.toLowerCase());
    // Telefoon leeg of ander toestel: met dezelfde naam terug in het spel, mits die speler nu niet verbonden is.
    if (same && !same.connected) return (same.connected = true), { id: same.id };
    if (same) return { error: 'Die naam is al bezet' };
    if (state.locked) return { error: 'De host heeft deze kamer op slot gezet' };
    if (state.players.length >= MAX_PLAYERS) return { error: `Vol: er doen al ${MAX_PLAYERS} spelers mee` };
    const p = { id: randomBytes(8).toString('hex'), name, connected: true, adjust: 0 };
    state.players.push(p);
    return { id: p.id };
  }

  /** Insturen: meteen automatisch nakijken, zodat de host al tijdens de vraag kan nakijken. */
  function submit(playerId: string, raw: unknown) {
    const answer = cleanAnswer(raw);
    if (!answer) return;
    if (state.phase !== 'open' || !state.players.some((p) => p.id === playerId)) return;
    const subs = (state.answers[key()] ??= {});
    const old = subs[playerId];
    if (old?.answer !== undefined && JSON.stringify(old.answer) === JSON.stringify(answer)) return; // niets veranderd: nakijken blijft staan
    // Al door de host nagekeken en nu een ander antwoord: opnieuw nakijken.
    const sub: Submission = { answer, ...(old?.checked && { changed: true }) };
    subs[playerId] = sub;
    autoGrade(sub, playerId);
  }

  /** Automatisch nakijken (met puntenfactor uit de instellingen). */
  function autoGrade(sub: Submission, playerId: string) {
    const q = question();
    if (!q) return;
    const factor = settings().points[q.type] ?? 1;
    sub.parts = grade(q, sub.answer, timelineOf(playerId)).map((x) => ({ ...x, max: x.max * factor, points: x.points * factor }));
  }

  /** Getypt maar nog niet ingestuurd: alleen bewaren zolang er niets is ingestuurd (wijzigen kan alleen met de knop). */
  function draft(playerId: string, raw: unknown) {
    const answer = raw == null ? undefined : cleanAnswer(raw);
    if (raw != null && !answer) return;
    if (state.phase !== 'open' || !state.players.some((p) => p.id === playerId)) return;
    const subs = (state.answers[key()] ??= {});
    if (subs[playerId]?.answer) return;
    if (answer) subs[playerId] = { draft: answer };
    else delete subs[playerId];
  }

  /** Tijdlijn van een speler in de huidige ronde: startkaart + goed geplaatste nummers vóór vraag `upTo`. */
  function timelineOf(playerId: string, upTo = state.q): Song[] {
    const r = round();
    if (r?.type !== 'timeline' || !r.startCards?.length) return [];
    const idx = state.players.findIndex((p) => p.id === playerId);
    const cards = [r.startCards[idx % r.startCards.length]];
    for (let i = 0; i < upTo; i++) {
      if (state.answers[key(state.round, i)]?.[playerId]?.parts?.[0]?.verdict === 'ok') cards.push(r.questions[i].songs[0]);
    }
    return sortByYear(cards);
  }

  /** `hideCurrent`: punten van de net gesloten vraag nog niet meetellen (tv/telefoon vóór de onthulling). */
  // ---------- kaarten ----------

  /** Gele kaart geven. Geeft de melding terug (rood als dit de 2e, 4e, … gele kaart is). */
  function giveCard(playerId: string, reason?: string): CardEvent | undefined {
    const p = state.players.find((x) => x.id === playerId);
    if (!p) return;
    (p.cards ??= []).push({ reason: reason?.trim().slice(0, 80) || undefined, at: Date.now() });
    const red = p.cards.length % 2 === 0;
    return { playerId, name: p.name, kind: red ? 'red' : 'yellow', reason: reason?.trim().slice(0, 80) || undefined, penalty: red ? settings().redPenalty : 0 };
  }

  /** Laatste kaart intrekken (vergissing); strafpunten van een rode kaart vervallen dan ook. */
  function removeCard(playerId: string) {
    state.players.find((x) => x.id === playerId)?.cards?.pop();
  }

  /** Alle gegeven kaarten (oudste eerst), met of het die geel of rood maakte. */
  function cardLog(): NonNullable<View['cardLog']> {
    return state.players
      .flatMap((p) => (p.cards ?? []).map((c, i) => ({ playerId: p.id, name: p.name, kind: (i % 2 ? 'red' : 'yellow') as 'yellow' | 'red', reason: c.reason, at: c.at })))
      .sort((a, b) => a.at - b.at);
  }

  const score = (playerId: string, hideCurrent = false): number => scores(hideCurrent).get(playerId) ?? 0;

  /** Alle scores in één keer: één ronde over de antwoorden in plaats van één per speler (scheelt veel bij 30+ spelers). */
  function scores(hideCurrent = false): Map<string, number> {
    const penalty = settings().redPenalty;
    const out = new Map(state.players.map((p) => [p.id, p.adjust - reds(p.cards?.length ?? 0) * penalty]));
    const skip = hideCurrent ? key() : undefined;
    for (const [k, subs] of Object.entries(state.answers)) {
      if (k === skip) continue;
      for (const [id, sub] of Object.entries(subs)) {
        if (!out.has(id) || !sub.parts) continue;
        let t = out.get(id)!;
        for (const p of sub.parts) t += p.points;
        out.set(id, t);
      }
    }
    return out;
  }

  // ---------- host ----------

  function loadQuiz(file: string) {
    const quiz = source.read(file);
    state = { ...state, quizFile: file, quiz: playable(quiz), phase: 'lobby', round: 0, q: 0, answers: {}, deadline: undefined };
    state.players.forEach((p) => ((p.adjust = 0), (p.cards = []))); // nieuw spel: punten en kaarten weg
    applySettings();
  }

  /**
   * De quiz is bewerkt terwijl hij geladen is: meteen doorvoeren. Antwoorden blijven bij hun vraag (ID);
   * die van verwijderde vragen vervallen. Geeft true als de huidige vraag weg is (tv moet dan stoppen).
   */
  function applyQuiz(file: string, edited: Quiz): boolean {
    if (file !== state.quizFile) return false;
    const quiz = playable(structuredClone(edited));
    withIds(quiz);
    const onQuestion = ['open', 'closed', 'reveal'].includes(state.phase);
    const current = question()?.id; // bij intro/stand: een vraag uit die ronde, zodat we de ronde volgen
    const ids = new Set(quiz.rounds.flatMap((r) => r.questions.map((q) => q.id)));
    for (const k of Object.keys(state.answers)) if (!ids.has(k)) delete state.answers[k];
    const settingsChanged = stableJson(state.quiz.settings) !== stableJson(quiz.settings);
    state.quiz = quiz;
    if (settingsChanged) applySettings();
    if (!quiz.rounds.length) return Object.assign(state, { phase: 'lobby', round: 0, q: 0 }), true;
    if (state.phase === 'lobby') return false;
    for (const [r, round] of quiz.rounds.entries()) {
      const q = round.questions.findIndex((x) => x.id === current);
      if (q < 0) continue;
      state.round = r;
      state.q = onQuestion ? q : state.phase === 'intro' ? 0 : round.questions.length - 1;
      return false;
    }
    // Huidige vraag (of hele ronde) verwijderd: zelfde plek, binnen de grenzen.
    state.round = Math.min(state.round, quiz.rounds.length - 1);
    const n = quiz.rounds[state.round].questions.length;
    if (state.phase === 'intro') state.q = 0;
    else if (state.phase === 'scores' || state.phase === 'end') state.q = n - 1;
    else if (state.q < n) return (state.phase = 'open'), armTimer(), true;
    else return Object.assign(state, { q: n - 1, phase: 'scores' }), true;
    return false;
  }

  // ---------- timer ----------

  const timerSettings = () => state.timer ?? DEFAULT_TIMER;

  /** Timer (opnieuw) starten als er net een vraag open ging; anders weg. */
  function armTimer() {
    const t = timerSettings();
    state.deadline = state.phase === 'open' && t.on ? Date.now() + t.seconds * 1000 : undefined;
  }

  function setTimer(t: Partial<TimerSettings>) {
    const old = timerSettings();
    state.timer = {
      on: t.on ?? old.on,
      seconds: Math.max(5, Math.min(600, Math.round(Number(t.seconds ?? old.seconds)) || 30)),
      autoClose: t.autoClose ?? old.autoClose,
    };
    // Aan- of uitzetten tijdens een open vraag werkt meteen; alleen de duur of het sluiten wijzigen niet.
    if (t.on !== undefined && t.on !== old.on) armTimer();
  }

  function addTime(ms: number) {
    if (state.phase === 'open' && state.deadline) state.deadline = Math.max(Date.now(), state.deadline) + ms;
  }

  function closeQuestion() {
    if (!question()) return;
    const subs = (state.answers[key()] ??= {});
    for (const p of state.players) {
      const s = (subs[p.id] ??= { answer: undefined });
      if (!s.answer && s.draft) (s.answer = s.draft), (s.auto = true);
      delete s.draft;
      if (!s.checked) autoGrade(s, p.id); // wat de host al nakeek blijft staan
    }
  }

  /** Eén stap vooruit. Geeft terug welke audio de tv moet afspelen. */
  function next(): PlayCommand | undefined {
    const cmd = step();
    armTimer();
    return cmd;
  }

  function step(): PlayCommand | undefined {
    const r = round();
    switch (state.phase) {
      case 'lobby':
        if (!state.quiz.rounds.length) throw new Error('Laad eerst een quiz');
        Object.assign(state, { round: 0, q: 0, phase: 'intro' });
        return;
      case 'intro':
        state.phase = 'open';
        return questionAudio(question()!);
      case 'open':
        closeQuestion();
        state.phase = 'closed';
        return;
      case 'closed':
        state.phase = 'reveal';
        return revealAudio(question()!);
      case 'reveal':
        if (state.q + 1 < r.questions.length) {
          state.q++;
          state.phase = 'open';
          return questionAudio(question()!);
        }
        // Laatste vraag van de quiz: meteen de eindstand (geen tussenstand ervoor).
        state.phase = state.round + 1 < state.quiz.rounds.length ? 'scores' : 'end';
        return;
      case 'scores':
        if (state.round + 1 < state.quiz.rounds.length) Object.assign(state, { round: state.round + 1, q: 0, phase: 'intro' });
        else state.phase = 'end';
        return;
    }
  }

  /** Eén stap terug (omgekeerde van next). Terug naar een open vraag wist de punten van die vraag. */
  function back() {
    stepBack();
    armTimer();
  }

  function stepBack() {
    const lastQ = (r: number) => state.quiz.rounds[r].questions.length - 1;
    switch (state.phase) {
      case 'intro':
        if (state.round > 0) Object.assign(state, { round: state.round - 1, q: lastQ(state.round - 1), phase: 'scores' });
        else state.phase = 'lobby';
        return;
      case 'open':
        // Vraag weer "nog niet gesteld": nakijken van die vraag vervalt.
        for (const sub of Object.values(state.answers[key()] ?? {})) delete sub.parts, delete sub.checked, delete sub.changed;
        if (state.q > 0) Object.assign(state, { q: state.q - 1, phase: 'reveal' });
        else state.phase = 'intro';
        return;
      case 'closed':
        state.phase = 'open'; // punten blijven, maar tellen pas weer mee na sluiten
        return;
      case 'reveal':
        state.phase = 'closed';
        return;
      case 'scores':
        Object.assign(state, { q: lastQ(state.round), phase: 'reveal' });
        return;
      case 'end':
        Object.assign(state, { q: lastQ(state.round), phase: 'reveal' });
        return;
    }
  }

  /** Vraag overslaan zonder punten. */
  function skip(): PlayCommand | undefined {
    if (!['open', 'closed', 'reveal'].includes(state.phase)) return;
    delete state.answers[key()];
    state.phase = 'reveal';
    return next();
  }

  function override(qKey: string, playerId: string, partIdx: number, points: number) {
    const p: Part | undefined = state.answers[qKey]?.[playerId]?.parts?.[partIdx];
    if (!p) return;
    p.points = Math.max(0, Math.min(p.max, Number(points) || 0));
    p.verdict = p.points === p.max ? 'ok' : p.points ? 'partial' : 'wrong';
    const sub = state.answers[qKey][playerId];
    sub.checked = true;
    delete sub.changed;
  }

  function adjust(playerId: string, delta: number) {
    const p = state.players.find((x) => x.id === playerId);
    if (p) p.adjust += delta;
  }

  function kick(playerId: string) {
    state.players = state.players.filter((p) => p.id !== playerId);
  }

  const currentStyle = () => (isStyle(state.style) && (state.style !== 'custom' || state.customStyle) ? state.style : DEFAULT_STYLE);

  function setStyle(style: unknown) {
    if (!isStyle(style)) throw new Error('Onbekende stijl');
    if (style === 'custom' && !state.customStyle) throw new Error('Nog geen eigen stijl ontworpen');
    state.style = style;
  }

  /** Eigen stijl opslaan (gecontroleerd) en meteen gebruiken. */
  function setCustomStyle(c: unknown) {
    state.customStyle = validCustom(c);
    state.style = 'custom';
  }

  function setShowQr(on: boolean) {
    state.showQr = on;
  }

  function setShowAnswers(on: boolean) {
    state.showAnswers = on;
  }

  /** Op slot: geen nieuwe spelers meer (terugkomen met dezelfde naam of telefoon mag nog). */
  function setLocked(on: boolean) {
    state.locked = on;
  }

  function setMode(mode: 'solo' | 'teams') {
    state.mode = mode;
  }

  /** Na de eindstand: terug naar de lobby met dezelfde quiz; scores gewist, spelers blijven. */
  function finish() {
    if (state.phase === 'end') loadQuiz(state.quizFile);
  }

  /** Spel stoppen en opnieuw beginnen (op elk moment): terug naar de lobby met dezelfde quiz; scores en kaarten weg, spelers blijven. */
  function restart() {
    if (!state.quizFile) throw new Error('Er is nog geen quiz geladen');
    loadQuiz(state.quizFile);
  }

  function newRoom() {
    state = { ...state, code: opts.code ?? newCode(), players: [], answers: {}, phase: 'lobby', round: 0, q: 0 };
  }

  // ---------- audio ----------

  function questionAudio(q: Question): PlayCommand | undefined {
    // Vaste fragmentlengte uit de instellingen; niet bij intro/outro/finish the lyrics (die stoppen op een vast punt).
    const ms = settings().clipSeconds * 1000;
    const clip = (s: Song): Song => (ms ? { ...s, durationMs: ms } : s);
    switch (q.type) {
      case 'rebus':
      case 'translated':
      case 'artist_photo':
      case 'video_still':
        return;
      case 'trivia':
        return q.playAt === 'question' && q.songs[0] ? { segments: [clip(q.songs[0])] } : undefined;
      case 'year_order':
      case 'connection':
        return { segments: q.songs.map(clip), labels: letters(q.songs.length) };
      case 'medley':
        return { segments: q.mix ? [] : q.songs, mix: q.mix, labels: q.songs.map((_, i) => `${i + 1}`) };
      case 'parody':
        return q.play ? { segments: [clip(q.play)] } : undefined;
      case 'intro':
      case 'outro':
      case 'lyrics_finish':
        return { segments: [q.songs[0]] };
      default:
        return { segments: [clip(q.songs[0])] };
    }
  }

  function revealAudio(q: Question): PlayCommand | undefined {
    switch (q.type) {
      case 'year_order':
      case 'medley':
      case 'connection':
        return;
      case 'artist_photo':
      case 'trivia':
        if (!q.songs[0]) return;
        return { segments: [q.playAt === 'question' ? after(q.songs[0]) : q.songs[0]] };
      case 'rebus':
      case 'translated':
      case 'parody':
      case 'video_still':
      case 'outro': // na het eind is er niets meer: de outro nog een keer
        return { segments: [q.songs[0]] };
      default:
        return { segments: [after(q.songs[0])] };
    }
  }

  // ---------- tijdlijnen (host) ----------

  /** Tijdlijnen van alle spelers in de huidige tijdlijn-ronde: wat er nu gelegd is (na onthullen inclusief deze vraag). */
  function allTimelines(): Record<string, PlayerTimeline> | undefined {
    const r = round();
    if (r?.type !== 'timeline' || !r.startCards?.length || state.phase === 'lobby' || state.phase === 'end') return;
    const upTo = state.phase === 'scores' ? r.questions.length : state.phase === 'reveal' ? state.q + 1 : state.q;
    const asking = state.phase === 'open' || state.phase === 'closed';
    return Object.fromEntries(
      state.players.map((p, idx) => {
        const start = r.startCards![idx % r.startCards!.length];
        const cards = timelineOf(p.id, upTo).map((s) => (s === start ? { ...s, start: true } : s));
        const a = state.answers[key()]?.[p.id]?.answer;
        return [p.id, { cards, slot: asking && a && 'slot' in a ? a.slot : undefined }];
      }),
    );
  }

  // ---------- host-overzicht ----------

  const findQuestion = (id: string): Question | undefined =>
    state.quiz.rounds.flatMap((r) => r.questions).find((q) => q.id === id);

  /** De hele quiz met per nagekeken vraag hoeveel spelers het goed hadden, en per ronde wie de meeste punten haalde. */
  function overview(): Overview {
    const stats: Overview['stats'] = {};
    const rounds = state.quiz.rounds.map((r) => {
      const perPlayer = new Map<string, number>();
      for (const q of r.questions) {
        const subs = Object.entries(state.answers[q.id ?? ''] ?? {}).filter(([, s]) => s.parts);
        if (!subs.length) continue;
        const st = { good: 0, total: subs.length, points: 0, max: 0 };
        for (const [pid, sub] of subs) {
          const pts = sub.parts!.reduce((n, p) => n + p.points, 0);
          const max = sub.parts!.reduce((n, p) => n + p.max, 0);
          st.points += pts;
          st.max += max;
          if (max && pts === max) st.good++;
          perPlayer.set(pid, (perPlayer.get(pid) ?? 0) + pts);
        }
        stats[q.id!] = st;
      }
      const top = Math.max(0, ...perPlayer.values());
      const names = top ? state.players.filter((p) => perPlayer.get(p.id) === top).map((p) => p.name) : [];
      return { title: r.title, type: r.type, questions: r.questions, best: names.length ? { names, points: top } : undefined };
    });
    return { rounds, stats };
  }

  /** Standaard-audio bij de huidige vraag (onthulling na het onthullen; rebus/vertaald: het nummer zelf). */
  function defaultAudio(): PlayCommand | undefined {
    const q = question();
    if (!q || !['open', 'closed', 'reveal'].includes(state.phase)) return;
    const cmd = state.phase === 'reveal' ? revealAudio(q) ?? questionAudio(q) : questionAudio(q) ?? revealAudio(q);
    return cmd && { ...cmd, qid: q.id };
  }

  // ---------- wat elk scherm ziet ----------

  function publicQuestion(q: Question | undefined, reveal: boolean): Question | undefined {
    if (!q || reveal) return q;
    return {
      ...q,
      songs: q.songs.map(() => hidden),
      play: undefined,
      answer: undefined,
      accept: undefined,
      revealImage: undefined,
    };
  }

  function viewFor(role: 'host' | 'tv' | 'player', playerId?: string): View {
    const r = round();
    const qKey = key();
    const subs = state.answers[qKey] ?? {};
    const reveal = state.phase === 'reveal' || role === 'host';
    const showQuestion = ['open', 'closed', 'reveal'].includes(state.phase);
    const hideCurrent = role !== 'host' && currentHidden();
    const results = Object.fromEntries(Object.entries(subs).flatMap(([id, s]) => (s.parts ? [[id, s.parts]] : [])));
    const v: View = {
      code: state.code,
      style: currentStyle(),
      customStyle: currentStyle() === 'custom' || role === 'host' ? state.customStyle : undefined,
      mode: state.mode,
      phase: state.phase,
      quizTitle: state.quiz.title,
      round: state.round,
      q: state.q,
      roundCount: state.quiz.rounds.length,
      roundTitle: r?.title ?? '',
      roundType: r?.type,
      questionCount: r?.questions.length ?? 0,
      question: showQuestion ? publicQuestion(question(), reveal) : undefined,
      showAnswers: role !== 'player' ? !!state.showAnswers : undefined,
      showQr: role !== 'player' ? state.showQr !== false : undefined,
      timer: state.phase === 'open' && state.deadline
        ? { leftMs: Math.max(0, state.deadline - Date.now()), totalMs: Math.max(timerSettings().seconds * 1000, state.deadline - Date.now()), autoClose: timerSettings().autoClose }
        : undefined,
      // Telefoons krijgen de spelerslijst niet (alleen hun eigen rang): scheelt bij 30+ spelers veel verkeer.
      players: role === 'player' ? [] : withScores(scores(hideCurrent), subs),
    };
    if (role === 'host') {
      v.answers = subs;
      v.results = results;
      v.quizzes = listQuizzes();
      v.quizFile = state.quizFile;
      v.overview = overview();
      v.audio = defaultAudio();
      v.timerSettings = timerSettings();
      v.timelines = allTimelines();
      v.cardLog = cardLog();
      v.settings = settings();
    }
    if (role === 'tv' && state.phase === 'reveal') {
      v.results = results;
      if (state.showAnswers) v.answers = Object.fromEntries(Object.entries(subs).map(([id, s]) => [id, { answer: s.answer }]));
    }
    if (role === 'player' && playerId) {
      const p = state.players.find((x) => x.id === playerId);
      if (p) v.me = meFor(p, scoresNow());
    }
    return v;
  }

  /** Vóór de onthulling tellen de punten van de huidige vraag nog niet mee (tv/telefoon). */
  const currentHidden = () => state.phase === 'open' || state.phase === 'closed';
  const scoresNow = () => scores(currentHidden());
  const withScores = (sc: Map<string, number>, subs: Record<string, Submission>) =>
    state.players.map((p) => ({ id: p.id, name: p.name, connected: p.connected, score: sc.get(p.id) ?? 0, answered: !!subs[p.id]?.answer, cards: p.cards?.length ?? 0 }));

  function meFor(p: GameState['players'][number], scores: Map<string, number>): NonNullable<View['me']> {
    const sub = state.answers[key()]?.[p.id];
    const mine = scores.get(p.id) ?? 0;
    return {
      id: p.id,
      name: p.name,
      score: mine,
      rank: 1 + [...scores.values()].filter((s) => s > mine).length, // gelijke stand = gedeelde plek
      cards: p.cards?.length ?? 0,
      submission: sub && (state.phase === 'reveal' ? sub : { answer: sub.answer }),
      timeline: timelineOf(p.id, state.phase === 'reveal' ? state.q + 1 : state.q),
    };
  }

  /** Alle telefoon-standen in één keer: gedeeld deel en scores maar één keer uitrekenen. */
  function playerViews(): [string, View][] {
    const base = viewFor('player');
    const scores = scoresNow();
    return state.players.map((p) => [p.id, { ...base, me: meFor(p, scores) }]);
  }

  return {
    get state() { return state; },
    set state(s: GameState) { state = s; },
    save,
    listQuizzes,
    settings,
    applySettings,
    question,
    join,
    submit,
    draft,
    timelineOf,
    giveCard,
    removeCard,
    cardLog,
    score,
    scores,
    loadQuiz,
    applyQuiz,
    timerSettings,
    setTimer,
    addTime,
    next,
    back,
    skip,
    override,
    adjust,
    kick,
    currentStyle,
    setStyle,
    setCustomStyle,
    setShowQr,
    setShowAnswers,
    setMode,
    setLocked,
    finish,
    restart,
    newRoom,
    questionAudio,
    revealAudio,
    allTimelines,
    findQuestion,
    overview,
    defaultAudio,
    viewFor,
    playerViews,
  };
}

export type Game = ReturnType<typeof createGame>;
