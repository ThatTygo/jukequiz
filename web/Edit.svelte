<script lang="ts">
  import type { Question, QuestionType, Quiz, Round, Song } from '../shared/types.ts';
  import { checkQuestion, checkRound, decadeOptions, introClip, MANUAL_TYPES, outroClip, missingPuzzle, newId, SONG_OPTIONAL, TYPE_NAMES } from '../shared/quiz.ts';
  import * as spotify from './spotify.ts';
  import { youtubePlayer } from './youtube.ts';
  import SongPicker from './edit/SongPicker.svelte';
  import NewQuiz from './edit/NewQuiz.svelte';
  import ClaudePreview from './edit/ClaudePreview.svelte';
  import type { Job } from '../server/jobs.ts';
  import { connect } from './socket.svelte.ts';
  import { saveHostKey } from './key.ts';
  import { LOOKUP, makeCall, type Lookup } from './edit/api.ts';
  import { setContext } from 'svelte';
  import QuestionCard from './edit/QuestionCard.svelte';
  import SongFields from './edit/SongFields.svelte';
  import Icon from './Icon.svelte';
  import TopBar from './TopBar.svelte';

  const params = new URLSearchParams(location.hash.split('?')[1] ?? '');
  const key = params.get('key') ?? '';
  const { socket, store } = connect({ role: 'host', key });
  // Werkt de sleutel (we krijgen spelstatus), dan onthoudt de startpagina hem; fout = vergeten.
  socket.once('state', () => saveHostKey(key));
  socket.on('fatal', () => saveHostKey(''));
  const call = makeCall(socket);
  setContext<Lookup>(LOOKUP, (uri) => call('track', { uri }));

  type Entry = { file: string; title: string; rounds: number; questions: number; modified: number };
  let list = $state<Entry[]>([]);
  const startFile = params.get('file') ?? '';
  const startNew = params.get('new') === '1'; // vanaf de startpagina: meteen 'nieuwe quiz'
  let file = $state('');
  let quiz = $state<Quiz>();
  let saved = $state(''); // JSON van de laatst opgeslagen versie
  let message = $state('');
  let error = $state('');
  let info = $state('');
  let busy = $state(false);
  let showVersions = $state(false);
  let versions = $state<{ rev: string; date: string; message: string }[]>([]);
  let menuOpen = $state(false);

  const v = $derived(store.view);
  const json = $derived(quiz ? JSON.stringify(quiz) : '');
  const dirty = $derived(!!quiz && json !== saved);
  const loaded = $derived(!!file && v?.quizFile === file);
  const live = $derived(loaded && v?.phase !== 'lobby');
  // Claude en quiz maken van een playlist: alleen admins (draait op de limiet van de server).
  const admin = $derived(!!v?.admin);
  const problemCount = $derived(
    quiz ? quiz.rounds.reduce((n, r) => n + checkRound(r).length + r.questions.reduce((m, q) => m + checkQuestion(q).length, 0), 0) : 0,
  );

  // ---------- ongedaan maken / opnieuw: momentopnames van de hele quiz ----------
  let past: string[] = [];
  let future: string[] = [];
  let current = '';
  let undoCount = $state(0);
  let redoCount = $state(0);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const syncCounts = () => ((undoCount = past.length), (redoCount = future.length));
  function snapshot() {
    clearTimeout(timer);
    if (json && json !== current) {
      if (current) past.push(current);
      if (past.length > 200) past.shift();
      current = json;
      future = [];
      syncCounts();
    }
  }
  $effect(() => {
    json; // bij elke wijziging (even wachten, zodat typen één stap is)
    clearTimeout(timer);
    timer = setTimeout(snapshot, 500);
  });
  function undo() {
    snapshot();
    if (!past.length) return;
    future.push(current);
    current = past.pop()!;
    quiz = JSON.parse(current);
    syncCounts();
  }
  function redo() {
    snapshot();
    if (!future.length) return;
    past.push(current);
    current = future.pop()!;
    quiz = JSON.parse(current);
    syncCounts();
  }
  function resetHistory() {
    past = [];
    future = [];
    current = json;
    syncCounts();
  }

  // ---------- server ----------
  async function run<T>(fn: () => Promise<T>, done?: string): Promise<T | undefined> {
    busy = true;
    error = '';
    try {
      const r = await fn();
      if (done) info = done;
      return r;
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      busy = false;
    }
  }

  async function refresh() {
    const r = await run(() => call<{ quizzes: Entry[] }>('list'));
    if (r) list = r.quizzes;
  }

  function setHash() {
    history.replaceState(null, '', `#/edit?key=${encodeURIComponent(key)}${file ? `&file=${encodeURIComponent(file)}` : ''}`);
  }

  async function open(f: string) {
    if (dirty && !confirm('Je hebt niet-opgeslagen wijzigingen. Weggooien?')) return;
    const q = await run(() => call<Quiz>('read', { file: f }));
    if (!q) return;
    file = f;
    quiz = q;
    saved = JSON.stringify(q);
    info = '';
    showVersions = false;
    menuOpen = false;
    setHash();
    queueMicrotask(resetHistory);
  }

  /** Lege optionele velden weg, zodat het bestand netjes blijft. */
  function clean(q: Quiz): Quiz {
    return JSON.parse(JSON.stringify(q, (k, val) => (['uri', 'youtubeId', 'cover', 'minus'].includes(k) && val === '' ? undefined : k === 'alt' && Array.isArray(val) && !val.length ? undefined : val)));
  }

  async function save() {
    if (!quiz) return;
    snapshot();
    const r = await run(() => call<{ quiz: Quiz }>('save', { file, quiz: clean(quiz!), message: message.trim() }), live ? 'Opgeslagen en doorgevoerd in het spel' : 'Opgeslagen');
    if (!r) return;
    quiz = r.quiz;
    saved = JSON.stringify(r.quiz);
    message = '';
    current = saved;
    refresh();
    if (showVersions) loadVersions();
  }

  async function loadVersions() {
    versions = (await run(() => call('history', { file }))) ?? [];
  }

  async function restore(rev: string) {
    if (!confirm(dirty ? 'Deze versie terugzetten? Je niet-opgeslagen wijzigingen gaan verloren.' : 'Deze versie terugzetten? (De huidige blijft in de geschiedenis staan.)')) return;
    const q = await run(() => call<Quiz>('restore', { file, rev }), 'Versie teruggezet');
    if (!q) return;
    quiz = q;
    saved = JSON.stringify(q);
    resetHistory();
    loadVersions();
    refresh();
  }

  async function createEmpty() {
    const title = prompt('Titel van de nieuwe quiz?');
    if (!title) return;
    const f = await run(() => call<string>('createEmpty', { title }));
    if (f) await refresh(), open(f);
  }
  async function copyQuiz(f: string) {
    const title = prompt('Titel van de kopie?', `${list.find((x) => x.file === f)?.title ?? ''} (kopie)`);
    if (!title) return;
    const to = await run(() => call<string>('copy', { file: f, title }), 'Gekopieerd');
    if (to) await refresh(), open(to);
  }
  async function renameQuiz(f: string) {
    const base = prompt('Nieuwe bestandsnaam (kleine letters, cijfers en streepjes)?', f.replace(/\.json$/, ''));
    if (!base) return;
    const to = await run(() => call<string>('rename', { file: f, to: `${base.trim().replace(/\.json$/, '')}.json` }), 'Hernoemd');
    if (!to) return;
    if (file === f) (file = to), setHash();
    refresh();
  }
  async function removeQuiz(f: string) {
    if (!confirm(`${f} verwijderen? Dit kan niet ongedaan worden gemaakt (ook de eerdere versies gaan weg).`)) return;
    if (!(await run(() => call('remove', { file: f }), 'Verwijderd'))) return;
    if (file === f) (file = ''), (quiz = undefined), (saved = ''), setHash();
    refresh();
  }

  // ---------- rondes en vragen ----------
  const move = <T,>(a: T[], i: number, d: number) => {
    const j = i + d;
    if (j >= 0 && j < a.length) [a[i], a[j]] = [a[j], a[i]];
  };
  let newRoundType = $state<QuestionType>('title_artist');
  function addRound() {
    quiz!.rounds.push({ type: newRoundType, title: `Ronde ${quiz!.rounds.length + 1}: ${TYPE_NAMES[newRoundType]}`, questions: [] });
  }
  function toRound(from: Round, i: number, to: number) {
    const [q] = from.questions.splice(i, 1);
    quiz!.rounds[to].questions.push(q);
  }
  // ---------- nummers kiezen ----------
  type Lyrics = { ms: number; text: string }[];
  type Target =
    | { kind: 'question'; r: number }
    | { kind: 'song'; r: number; i: number; s?: number; play?: boolean } // s: index in songs (undefined = toevoegen)
    | { kind: 'card'; r: number };
  let picking = $state<Target>();
  const lyricsCache = new Map<string, Lyrics | undefined>();
  const songKey = (s: Song) => s.uri ?? s.youtubeId ?? `${s.title}|${s.artists[0]}`;

  const usedUris = $derived(new Set(quiz?.rounds.flatMap((r) => r.questions.flatMap((q) => [...q.songs, ...(q.play ? [q.play] : [])].map((s) => s.uri))) ?? []));
  const freePlaylist = $derived((quiz?.playlist ?? []).filter((s) => !usedUris.has(s.uri)));

  /** Nieuwe vraag van het type van de ronde met dit nummer, zoals bij het maken van een quiz. */
  function questionFor(type: QuestionType, s: Song, lyrics?: Lyrics): Question {
    const q: Question = { type, songs: [type === 'intro' ? introSong(s, lyrics) : type === 'outro' ? outroSong(s) : s] };
    if (type === 'year_decade') q.options = decadeOptions(s.year);
    if (type === 'rebus') Object.assign(q, { variant: 'missing', puzzle: missingPuzzle(s.title, false) });
    if (type === 'translated') Object.assign(q, { variant: 'literal', lines: [] });
    if (type === 'lyrics_finish' || type === 'connection') q.answer = '';
    if (type === 'soundtrack') q.answer = soundtrackName(s);
    return q;
  }

  let fresh = $state<string>(); // net toegevoegde zelfgemaakte vraag: meteen open om in te vullen
  /** Vraag zonder nummer (foto, kennisvraag): meteen leeg toevoegen en openklappen. */
  function emptyQuestion(r: number) {
    const type = quiz!.rounds[r].type;
    const q: Question = { type, id: newId(), songs: [], answer: '', ...(type === 'trivia' && { ask: '' }) };
    quiz!.rounds[r].questions.push(q);
    fresh = q.id;
  }

  /** Soundtrack: naam van de film/serie uit de titel halen als die erin staat ("… (From \"Titanic\")"), anders leeg. */
  const soundtrackName = (s: Song) => s.title.match(/[([]\s*from\s+(?:the\s+)?(?:motion picture|movie|film|series|tv series|game)?\s*[“"']?([^”"')\]]+)/i)?.[1]?.trim() ?? '';

  /** Outro: de laatste 20 seconden (lengte onbekend, bv. YouTube: zelf instellen). */
  const outroSong = (s: Song): Song => ({ ...s, ...outroClip(s) });

  /** Intro: van 0:00 tot de zang begint (uit de lyrics); zonder lyrics 15 sec om zelf bij te stellen. */
  const introSong = (s: Song, lyrics?: Lyrics): Song => ({ ...s, startMs: 0, durationMs: introClip(lyrics, s)?.durationMs ?? 15_000 });

  function picked(s: Song, lyrics?: Lyrics) {
    const t = picking!;
    picking = undefined;
    if (lyrics) lyricsCache.set(songKey(s), lyrics);
    const round = quiz!.rounds[t.r];
    if (t.kind === 'question') {
      const q = questionFor(round.type, s, lyrics);
      if (MANUAL_TYPES.includes(q.type)) fresh = q.id = newId();
      return void round.questions.push(q);
    }
    if (t.kind === 'card') return void (round.startCards ??= []).push({ ...s, startMs: 0, durationMs: 0 });
    const q = round.questions[t.i];
    if (t.play) q.play = s;
    else if (t.s === undefined) q.songs.push(s);
    else q.songs[t.s] = q.type === 'intro' && t.s === 0 ? introSong(s, lyrics) : q.type === 'outro' && t.s === 0 ? outroSong(s) : s;
    if (q.type === 'rebus' && q.variant === 'missing' && t.s === 0) q.puzzle = missingPuzzle(s.title, false);
    if (q.type === 'year_decade' && t.s === 0) q.options = decadeOptions(s.year);
  }

  async function getLyrics(s: Song): Promise<Lyrics | undefined> {
    const k = songKey(s);
    if (!lyricsCache.has(k)) lyricsCache.set(k, (await call<{ lyrics?: Lyrics }>('enrich', { song: s, withLyrics: true })).lyrics);
    return lyricsCache.get(k);
  }

  // ---------- beluisteren ----------
  let sdkReady = $state(false);
  let playerStarted = false;
  let playing = $state<string>();
  let ytSong = $state<Song>();
  spotify.loadSdk().then(() => (sdkReady = true));

  /** Moet in de klik zelf starten (autoplay-regels van de browser). */
  async function listen(s: Song) {
    if (v && v.phase !== 'lobby' && !confirm('Er is een spel bezig. De tv stopt dan met spelen (Spotify speelt op één apparaat tegelijk). Doorgaan?')) return;
    error = '';
    try {
      if (!s.youtubeId && !playerStarted) {
        if (!sdkReady) throw new Error('Spotify is nog aan het laden, probeer het zo nog eens');
        const start = spotify.startPlayer('JukeQuiz editor');
        playerStarted = true;
        await start.catch((e) => ((playerStarted = false), Promise.reject(e)));
      }
      playing = s.title;
      await spotify.play({ segments: [s] }, (label, yt) => ((ytSong = yt), label === undefined && (playing = undefined)));
    } catch (e) {
      playing = undefined;
      error = `Afspelen lukt niet: ${e instanceof Error ? e.message : e}`;
    }
  }
  const stop = () => ((ytSong = undefined), (playing = undefined), spotify.pause());

  // ---------- taken (quiz maken, medley-mixen) ----------
  let jobList = $state<Job[]>([]);
  let hidden = $state<string[]>([]); // weggeklikte taken
  let myJobs: string[] = []; // door deze pagina gestart: na afloop openen
  let showNew = $state(false);
  const visibleJobs = $derived(jobList.filter((j) => !hidden.includes(j.id) && (j.state === 'running' || j.state === 'waiting' || myJobs.includes(j.id) || j.kind === 'mix')));

  socket.on('job', (job: Job) => {
    const i = jobList.findIndex((j) => j.id === job.id);
    const wasDone = i >= 0 && ['done', 'error'].includes(jobList[i].state);
    if (i >= 0) jobList[i] = job;
    else jobList = [job, ...jobList].slice(0, 10);
    if (job.state !== 'done' || wasDone) return;
    const result = job.result as { file?: string; mixes?: Record<string, Question['mix'] | null> } | undefined;
    if (job.kind === 'prep' && myJobs.includes(job.id) && result?.file) refresh().then(() => open(result.file!));
    if (job.kind === 'mix' && result?.file === file && quiz && result.mixes) mergeMixes(result.mixes);
    if (job.kind === 'claude') showClaudeResult(job);
  });

  /** Nieuwe mixen van de server in de open quiz zetten, zonder andere wijzigingen te raken. */
  function mergeMixes(mixes: Record<string, Question['mix'] | null>) {
    const clean = !dirty;
    for (const q of quiz!.rounds.flatMap((r) => r.questions)) {
      if (!q.id || !(q.id in mixes)) continue;
      const m = mixes[q.id];
      if (m) q.mix = m;
      else delete q.mix;
    }
    if (clean) (saved = JSON.stringify(quiz)), (current = saved);
    info = 'Medley-mix bijgewerkt';
  }

  async function startPrep(opts: { link: string; name: string; rounds: QuestionType[]; perRound?: number; claude: boolean }) {
    const id = await run(() => call<string>('prep', opts));
    if (!id) return;
    myJobs.push(id);
    showNew = false;
  }

  // ---------- Claude ----------
  type ClaudeAsk = { scope: 'question' | 'add' | 'round' | 'quiz'; r?: number; qid?: string; title: string };
  type ClaudeResult = { scope: string; question?: Question; questions?: Question[]; round?: Round; quiz?: Quiz };
  let asking = $state<ClaudeAsk>();
  let claudePrompt = $state('');
  let claudeCount = $state(3);
  const claudeJobs = new Map<string, ClaudeAsk & { file: string }>();
  let preview = $state<{ ask: ClaudeAsk; before: Round[]; after: Round[]; result: ClaudeResult }>();

  const findQuestion = (id?: string) => {
    for (const r of quiz?.rounds ?? []) {
      const i = r.questions.findIndex((q) => q.id === id);
      if (i >= 0) return { r, i };
    }
  };

  async function startClaude() {
    const a = asking!;
    snapshot();
    const data: Record<string, unknown> = { scope: a.scope, prompt: claudePrompt, count: claudeCount };
    if (a.scope === 'question') data.question = $state.snapshot(findQuestion(a.qid)?.r.questions[findQuestion(a.qid)!.i]);
    if (a.scope === 'add' || a.scope === 'round') data.round = $state.snapshot(quiz!.rounds[a.r!]);
    if (a.scope === 'add' || a.scope === 'quiz') data.quiz = $state.snapshot(quiz);
    const id = await run(() => call<string>('claude', data));
    if (!id) return;
    claudeJobs.set(id, { ...a, file });
    myJobs.push(id);
    asking = undefined;
    claudePrompt = '';
  }

  /** Klaar: voorbeeld tonen (voor/na), pas na Toepassen in de quiz. */
  function showClaudeResult(job: Job) {
    const ask = claudeJobs.get(job.id);
    if (!ask || ask.file !== file || !quiz) return;
    const res = job.result as ClaudeResult;
    const round = (r: number, questions: Question[]): Round => ({ ...quiz!.rounds[r], questions });
    if (res.question) {
      const at = findQuestion(ask.qid);
      if (!at) return void (error = 'De vraag bestaat niet meer');
      preview = { ask, result: res, before: [{ ...at.r, questions: [at.r.questions[at.i]] }], after: [{ ...at.r, questions: [res.question] }] };
    } else if (res.questions) preview = { ask, result: res, before: [round(ask.r!, [])], after: [round(ask.r!, res.questions)] };
    else if (res.round) preview = { ask, result: res, before: [quiz.rounds[ask.r!]], after: [res.round] };
    else if (res.quiz) preview = { ask, result: res, before: quiz.rounds, after: res.quiz.rounds };
  }

  function applyClaude() {
    const { ask, result } = preview!;
    if (result.question) {
      const at = findQuestion(ask.qid);
      if (at) at.r.questions[at.i] = result.question;
    } else if (result.questions) quiz!.rounds[ask.r!].questions.push(...result.questions);
    else if (result.round) quiz!.rounds[ask.r!] = result.round;
    else if (result.quiz) quiz = { ...result.quiz, playlist: quiz!.playlist };
    preview = undefined;
    info = 'Claude-wijzigingen toegepast (nog niet opgeslagen)';
  }

  // ---------- pagina ----------
  refresh();
  if (startFile) open(startFile);
  // Nieuwe quiz vanaf de startpagina: admins kiezen playlist of leeg; anderen krijgen meteen een lege quiz.
  if (startNew) socket.once('state', (st: { admin?: boolean }) => (st.admin ? (showNew = true) : createEmpty(), setHash()));
  $effect(() => {
    const warn = (e: BeforeUnloadEvent) => dirty && e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  });
  function onkey(e: KeyboardEvent) {
    const typing = (e.target as HTMLElement)?.matches?.('input, textarea, select');
    if ((e.ctrlKey || e.metaKey) && e.key === 's') return e.preventDefault(), dirty && save();
    if (typing || !(e.ctrlKey || e.metaKey)) return;
    if (e.key === 'z' && !e.shiftKey) e.preventDefault(), undo();
    else if (e.key === 'y' || (e.key === 'z' && e.shiftKey)) e.preventDefault(), redo();
  }
  const fmtDate = (iso: string) => new Date(iso).toLocaleString('nl-NL', { dateStyle: 'short', timeStyle: 'short' });
</script>

<svelte:window onkeydown={onkey} />

{#if !store.fatal}<TopBar active="edit" hostKey={key}>{#if live}<span class="badge live">Speelt nu</span>{/if}</TopBar>{/if}

<main>
  {#if store.fatal}
    <p class="card wrong">{store.fatal}. Open de editor via het host-paneel.</p>
  {:else}
    <aside class={['card side', { open: menuOpen }]}>
      <button class="ghost menu" type="button" onclick={() => (menuOpen = !menuOpen)}><Icon name="list-details" /> Quizzes</button>
      <div class="side-body">
        <span class="eyebrow">Quizzes</span>
        <div class="row">
          {#if admin}<button class="newbtn" type="button" onclick={() => (showNew = true)}><Icon name="plus" /> Nieuwe quiz van playlist</button>{/if}
          <button class="newbtn ghost" type="button" onclick={createEmpty}><Icon name="plus" /> Nieuwe lege quiz</button>
        </div>
        <ul class="list">
          {#each list as e (e.file)}
            <li class={{ active: e.file === file }}>
              <button class="pick" type="button" onclick={() => open(e.file)}>
                <b>{e.title}</b>
                <small>{e.rounds} rondes · {e.questions} vragen{v?.quizFile === e.file ? ' · geladen' : ''}</small>
              </button>
              <span class="itools">
                <button class="small icon" type="button" onclick={() => copyQuiz(e.file)} aria-label="Kopiëren" title="Kopiëren"><Icon name="copy" size={16} /></button>
                <button class="small icon" type="button" onclick={() => renameQuiz(e.file)} aria-label="Hernoemen" title="Hernoemen"><Icon name="pencil" size={16} /></button>
                <button class="small icon" type="button" onclick={() => removeQuiz(e.file)} aria-label="Verwijderen" title="Verwijderen"><Icon name="trash" size={16} /></button>
              </span>
            </li>
          {/each}
        </ul>
      </div>
    </aside>

    <section class="editor">
      {#if !quiz}
        <div class="card empty">
          <h2>Nieuwe quiz maken</h2>
          <p class="muted">Of kies links een bestaande quiz om te bewerken.</p>
          <div class="starts">
            {#if admin}
            <button class="start" type="button" onclick={() => (showNew = true)}>
              <span class="sic"><Icon name="music" size={26} /></span>
              <b>Van een Spotify-playlist</b>
              <small>Plak een link; rondes en vragen worden gemaakt (met of zonder Claude)</small>
            </button>
            {/if}
            <button class="start" type="button" onclick={createEmpty}>
              <span class="sic"><Icon name="file-plus" size={26} /></span>
              <b>Lege quiz</b>
              <small>Zelf rondes en vragen toevoegen (met Spotify zoeken{admin ? ' en Claude' : ''})</small>
            </button>
          </div>
        </div>
      {:else}
        <div class="card bar">
          <input class="title" bind:value={quiz.title} aria-label="Titel van de quiz" />
          <div class="row">
            <button class="icon" type="button" disabled={!undoCount} onclick={undo} title="Ongedaan maken (Ctrl+Z)" aria-label="Ongedaan maken"><Icon name="arrow-back-up" size={20} /></button>
            <button class="icon" type="button" disabled={!redoCount} onclick={redo} title="Opnieuw (Ctrl+Y)" aria-label="Opnieuw"><Icon name="arrow-forward-up" size={20} /></button>
            <input class="msg" bind:value={message} placeholder="Wat heb je aangepast? (optioneel)" />
            <button type="button" disabled={!dirty || busy} onclick={save}>{#if dirty}<Icon name="device-floppy" /> Opslaan{:else}<Icon name="check" /> Opgeslagen{/if}</button>
            <button class="ghost" type="button" onclick={() => ((showVersions = !showVersions), showVersions && loadVersions())}><Icon name="history" /> Versies</button>
            {#if admin}<button class="ghost" type="button" onclick={() => (asking = { scope: 'quiz', title: 'Claude: hele quiz herzien' })}><Icon name="sparkles" /> Quiz herzien</button>{/if}
            {#if problemCount}<span class="badge warn"><Icon name="alert-triangle" size={14} /> {problemCount} waarschuwing{problemCount === 1 ? '' : 'en'}</span>{/if}
          </div>
          {#if live}
            <p class="livebar">Deze quiz speelt nu. Opslaan voert de wijzigingen direct door in het spel.</p>
          {:else if loaded}
            <p class="muted small-note">Deze quiz is geladen in de lobby; opslaan werkt direct door.</p>
          {/if}
          {#if error}<p class="wrong">{error}</p>{/if}
          {#if info && !dirty}<p class="ok small-note">{info}</p>{/if}
        </div>

        {#if showVersions}
          <div class="card">
            <span class="eyebrow">Eerdere versies</span>
            <ul class="versions">
              {#each versions as ver, i (ver.rev)}
                <li>
                  <span>{fmtDate(ver.date)} · {ver.message}</span>
                  {#if i > 0}<button class="small ghost" type="button" onclick={() => restore(ver.rev)}>Terugzetten</button>{:else}<span class="muted">huidig</span>{/if}
                </li>
              {:else}
                <li class="muted">Nog geen versies.</li>
              {/each}
            </ul>
          </div>
        {/if}

        {#each quiz.rounds as round, r (r)}
          {const rp = $derived(checkRound(round))}
          <section class="card round">
            <header>
              <div class="rhead">
                <span class="eyebrow">Ronde {r + 1} · {TYPE_NAMES[round.type]} · {round.questions.length} vragen</span>
                <input class="rtitle" bind:value={round.title} aria-label="Titel van de ronde" />
              </div>
              <span class="row">
                {#if admin && !MANUAL_TYPES.includes(round.type)}
                <button class="small ghost" type="button" onclick={() => (asking = { scope: 'add', r, title: `Claude: vragen erbij in "${round.title}"` })}><Icon name="sparkles" size={16} /> Vragen erbij</button>
                <button class="small ghost" type="button" disabled={!round.questions.length} onclick={() => (asking = { scope: 'round', r, title: `Claude: "${round.title}" herzien` })}><Icon name="sparkles" size={16} /> Herzien</button>
                {/if}
                <button class="icon" type="button" disabled={r === 0} onclick={() => move(quiz!.rounds, r, -1)} aria-label="Ronde omhoog" title="Ronde omhoog"><Icon name="chevron-up" /></button>
                <button class="icon" type="button" disabled={r === quiz.rounds.length - 1} onclick={() => move(quiz!.rounds, r, 1)} aria-label="Ronde omlaag" title="Ronde omlaag"><Icon name="chevron-down" /></button>
                <button class="icon" type="button" onclick={() => (!round.questions.length || confirm(`Ronde "${round.title}" met ${round.questions.length} vragen verwijderen?`)) && quiz!.rounds.splice(r, 1)} aria-label="Ronde verwijderen" title="Ronde verwijderen"><Icon name="trash" /></button>
              </span>
            </header>
            {#if rp.length}<p class="rwarn"><span class="badge warn"><Icon name="alert-triangle" size={14} /> {rp.join(' · ')}</span></p>{/if}

            {#each round.questions as q, i (q.id ?? `${r}.${i}`)}
              <QuestionCard
                bind:q={round.questions[i]}
                index={i}
                startOpen={!!q.id && q.id === fresh}
                count={round.questions.length}
                rounds={quiz.rounds.map((x) => x.title)}
                {live}
                onmove={(d) => move(round.questions, i, d)}
                ontoround={(to) => to !== r && toRound(round, i, to)}
                ondelete={() => round.questions.splice(i, 1)}
                onplay={listen}
                onclaude={admin && !MANUAL_TYPES.includes(q.type) ? () => (asking = { scope: 'question', qid: (round.questions[i].id ??= newId()), title: 'Claude: vraag aanpassen' }) : undefined}
                onreplace={(s, which) => (picking = { kind: 'song', r, i, s, play: which === 'play' })}
                onaddsong={() => (picking = q.songs.length && !['year_order', 'medley', 'connection'].includes(q.type) ? undefined : { kind: 'song', r, i })}
                {getLyrics}
              />
            {/each}

            <button class="addq" type="button" onclick={() => (SONG_OPTIONAL.includes(round.type) ? emptyQuestion(r) : (picking = { kind: 'question', r }))}><Icon name="plus" size={16} /> Vraag toevoegen</button>

            {#if round.type === 'timeline'}
              <details>
                <summary>Startkaarten ({round.startCards?.length ?? 0}): elke speler begint met één kaart</summary>
                {#each round.startCards ?? [] as _, c (c)}
                  <SongFields bind:song={round.startCards![c]} clip={false} onremove={() => round.startCards!.splice(c, 1)} />
                {/each}
                <button class="small ghost" type="button" onclick={() => (picking = { kind: 'card', r })}><Icon name="plus" size={16} /> Startkaart</button>
              </details>
            {/if}
          </section>
        {/each}

        <div class="card row">
          <select bind:value={newRoundType} aria-label="Type nieuwe ronde">
            {#each Object.entries(TYPE_NAMES) as [t, name] (t)}<option value={t}>{name}</option>{/each}
          </select>
          <button class="small" type="button" onclick={addRound}><Icon name="plus" size={16} /> Ronde toevoegen</button>
        </div>
      {/if}
    </section>
  {/if}

  {#if picking && quiz}
    <SongPicker
      {call}
      playlist={freePlaylist}
      title={picking.kind === 'question' ? `Nieuwe vraag: ${TYPE_NAMES[quiz.rounds[picking.r].type]}` : picking.kind === 'card' ? 'Startkaart toevoegen' : 'Nummer kiezen'}
      onpick={picked}
      onclose={() => (picking = undefined)}
    />
  {/if}

  {#if asking}
    <div class="backdrop" role="presentation" onclick={(e) => e.target === e.currentTarget && (asking = undefined)}>
      <form class="card dialog" onsubmit={(e) => (e.preventDefault(), startClaude())} aria-label={asking.title}>
        <h3>{asking.title}</h3>
        <label>Wat moet Claude doen?
          <textarea rows="4" bind:value={claudePrompt} required placeholder={asking.scope === 'question' ? 'bv. maak deze rebus makkelijker / kies een bekendere zin' : asking.scope === 'add' ? 'bv. nummers uit de jaren 80, liefst Nederlandstalig' : 'bv. maak alles iets makkelijker'}></textarea>
        </label>
        {#if asking.scope === 'add'}<label>Aantal vragen <input type="number" min="1" max="10" bind:value={claudeCount} class="num" /></label>{/if}
        <p class="muted small-note">Claude werkt op de achtergrond (soms een paar minuten). Daarna zie je eerst een voorbeeld; pas na Toepassen verandert de quiz.</p>
        <div class="row">
          <button disabled={!claudePrompt.trim() || busy}>Vraag Claude</button>
          <button class="ghost" type="button" onclick={() => (asking = undefined)}>Annuleren</button>
        </div>
      </form>
    </div>
  {/if}

  {#if preview}
    <ClaudePreview title={preview.ask.title} before={preview.before} after={preview.after} onapply={applyClaude} oncancel={() => (preview = undefined)} />
  {/if}

  {#if showNew}<NewQuiz onstart={startPrep} onclose={() => (showNew = false)} onempty={() => ((showNew = false), createEmpty())} />{/if}

  {#if visibleJobs.length}
    <div class="jobs">
      {#each visibleJobs as job (job.id)}
        <div class="card job">
          <header>
            <b>{job.title}</b>
            <span class={{ ok: job.state === 'done', wrong: job.state === 'error', muted: job.state === 'waiting' }}>
              {job.state === 'waiting' ? 'wacht…' : job.state === 'running' ? 'bezig…' : job.state === 'done' ? 'klaar' : 'mislukt'}
            </span>
            {#if job.state === 'done' || job.state === 'error'}<button class="small icon" type="button" onclick={() => hidden.push(job.id)} aria-label="Sluiten"><Icon name="x" size={16} /></button>{/if}
          </header>
          {#if job.error}<p class="wrong">{job.error}</p>{/if}
          {#if job.lines.length}<pre {@attach (el) => { job.lines.length; el.scrollTop = el.scrollHeight; }}>{job.lines.slice(-60).join('\n')}</pre>{/if}
        </div>
      {/each}
    </div>
  {/if}

  {#if playing || ytSong}
    <div class="card player">
      <span class="row"><Icon name="music" /> {playing ?? ytSong?.title}</span>
      {#if ytSong}
        {#key ytSong}<div class="yt" {@attach youtubePlayer(ytSong, (code) => ((error = `YouTube-video niet afspeelbaar (fout ${code})`), stop()))}></div>{/key}
      {/if}
      <button class="small" type="button" onclick={stop}><Icon name="player-stop" size={16} /> Stop</button>
    </div>
  {/if}
</main>

<style>
  main { display: grid; grid-template-columns: 280px minmax(0, 1fr); gap: 1.25rem; padding: 1.25rem 1rem; max-width: 1400px; margin: 0 auto; align-items: start; }
  .side { position: sticky; top: calc(52px + 1.25rem); max-height: calc(100vh - 52px - 2.5rem); overflow: auto; padding: 0.8rem; }
  .side-body { display: grid; gap: 0.6rem; }
  .newbtn { width: 100%; justify-content: flex-start; }
  .empty { display: grid; gap: 0.4rem; padding: 1.5rem; }
  .empty h2 { margin: 0; }
  .empty p { margin: 0 0 0.6rem; }
  .starts { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 0.8rem; }
  .start { all: unset; box-sizing: border-box; cursor: pointer; display: grid; gap: 0.35rem; justify-items: start; padding: 1.1rem; border: 1px solid var(--line); border-radius: var(--radius-card); color: var(--text); }
  .start:hover { border-color: var(--accent); background: var(--hover); }
  .start:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .start small { color: var(--muted); }
  .sic { width: 44px; height: 44px; display: grid; place-items: center; border-radius: 10px; background: var(--accent-soft); color: var(--accent); margin-bottom: 0.2rem; }
  .menu { display: none; }
  .list { list-style: none; padding: 0; margin: 0 -0.4rem; display: grid; }
  .list li { display: flex; align-items: center; gap: 0.2rem; border-radius: var(--radius); padding: 0.15rem 0.2rem 0.15rem 0.6rem; }
  .list li:hover { background: var(--hover); }
  .list li.active { background: var(--accent-soft); }
  .list li.active b { color: var(--accent); }
  .pick { all: unset; cursor: pointer; display: grid; flex: 1; min-width: 0; color: var(--text); padding: 0.3rem 0; }
  .pick b { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .pick small { color: var(--muted); font-size: 0.75rem; }
  .itools { display: flex; opacity: 0; transition: opacity 0.12s; }
  .list li:hover .itools, .list li:focus-within .itools, .list li.active .itools { opacity: 1; }
  @media (hover: none) { .itools { opacity: 1; } }
  .editor { display: grid; gap: 0.8rem; min-width: 0; }
  .editor > :global(*) { min-width: 0; }
  .bar { position: sticky; top: 52px; z-index: 5; display: grid; gap: 0.6rem; }
  .title { font-size: 1.5rem; font-weight: 700; border-color: transparent; padding-left: 0.3rem; }
  .title:hover { border-color: var(--line); }
  .msg { flex: 1; min-width: 12em; width: auto; }
  .row { display: flex; gap: 0.4rem; flex-wrap: wrap; align-items: center; }
  .row select { width: auto; }
  .livebar { margin: 0; background: var(--accent-soft); color: var(--accent); padding: 0.45em 0.75em; border-radius: var(--radius); font-weight: 600; font-size: 0.9rem; }
  .small-note { font-size: 0.85rem; margin: 0; }
  .round { display: grid; padding: 0; overflow: hidden; }
  .round header { display: flex; gap: 0.6rem; align-items: center; flex-wrap: wrap; padding: 0.75rem 0.9rem; border-bottom: 1px solid var(--line); }
  .rhead { flex: 1; min-width: 12em; display: grid; gap: 0.1rem; }
  .rtitle { font-weight: 700; font-size: 1.1rem; border-color: transparent; padding: 0.15em 0.3em; margin-left: -0.3em; }
  .rtitle:hover { border-color: var(--line); }
  .rwarn { margin: 0; padding: 0.5rem 0.9rem 0; }
  .addq { justify-self: start; background: transparent; color: var(--accent); border: 0; padding: 0.7rem 0.9rem; font-weight: 600; }
  .addq:hover:not(:disabled) { background: transparent; text-decoration: underline; }
  .round details { padding: 0.2rem 0.9rem 0.8rem; border-top: 1px solid var(--line-soft); }
  .versions { list-style: none; padding: 0; margin: 0; display: grid; gap: 0.3rem; }
  .versions li { display: flex; justify-content: space-between; gap: 0.5rem; align-items: center; border-bottom: 1px solid var(--line); padding: 0.2rem 0; }
  details summary { cursor: pointer; color: var(--text); padding: 0.5rem 0; }
  .backdrop { position: fixed; inset: 0; background: rgba(34, 40, 46, 0.5); display: grid; place-items: center; z-index: 20; padding: 1rem; }
  .dialog { width: min(560px, 100%); display: grid; gap: 0.6rem; }
  .dialog label { display: grid; gap: 0.2rem; font-size: 0.85rem; color: #666; }
  .dialog textarea { font: inherit; width: 100%; border: 1px solid var(--line); border-radius: var(--radius); padding: 0.5em; color: var(--text); }
  .num { width: 6em; }
  .jobs { position: fixed; left: 1rem; bottom: 1rem; z-index: 10; display: grid; gap: 0.5rem; width: min(520px, calc(100vw - 2rem)); }
  .job { display: grid; gap: 0.3rem; box-shadow: 0 6px 24px rgba(0, 0, 0, 0.3); }
  .job header { display: flex; gap: 0.5rem; align-items: center; justify-content: space-between; }
  .job pre { margin: 0; max-height: 180px; overflow: auto; font-size: 0.75rem; background: var(--app); border-radius: var(--radius); padding: 0.5rem; white-space: pre-wrap; }
  .player { position: fixed; right: 1rem; bottom: 1rem; z-index: 10; display: grid; gap: 0.4rem; box-shadow: 0 6px 24px rgba(0, 0, 0, 0.3); max-width: min(420px, calc(100vw - 2rem)); }
  .player .yt :global(iframe) { width: 100%; height: auto; aspect-ratio: 16 / 9; }
  h3 { margin: 0 0 0.5rem; }
  @media (max-width: 800px) {
    main { grid-template-columns: 1fr; padding: 0.5rem; }
    .side { position: static; max-height: none; }
    .menu { display: block; width: 100%; }
    .side:not(.open) .side-body { display: none; }
    .bar { position: static; }
    .side { top: auto; padding: 0.5rem; }
    .msg { min-width: 0; flex-basis: 100%; }
    .rtitle { min-width: 0; flex-basis: 100%; }
  }
</style>
