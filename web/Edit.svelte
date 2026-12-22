<script lang="ts">
  import type { Question, QuestionType, Quiz, Round, Song } from '../shared/types.ts';
  import { checkQuestion, checkRound, decadeOptions, missingPuzzle, TYPE_NAMES } from '../shared/quiz.ts';
  import * as spotify from './spotify.ts';
  import { youtubePlayer } from './youtube.ts';
  import SongPicker from './edit/SongPicker.svelte';
  import NewQuiz from './edit/NewQuiz.svelte';
  import type { Job } from '../server/jobs.ts';
  import { connect } from './socket.svelte.ts';
  import { makeCall } from './edit/api.ts';
  import QuestionCard from './edit/QuestionCard.svelte';
  import SongFields from './edit/SongFields.svelte';

  const params = new URLSearchParams(location.hash.split('?')[1] ?? '');
  const key = params.get('key') ?? '';
  const { socket, store } = connect({ role: 'host', key });
  const call = makeCall(socket);

  type Entry = { file: string; title: string; rounds: number; questions: number; modified: number };
  let list = $state<Entry[]>([]);
  let backup = $state<{ remote: boolean; behind: boolean; error: string }>();
  const startFile = params.get('file') ?? '';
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
    const r = await run(() => call<{ quizzes: Entry[]; backup: typeof backup }>('list'));
    if (r) (list = r.quizzes), (backup = r.backup);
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
    if (!confirm(`${f} verwijderen? (Terug te halen uit de versiegeschiedenis.)`)) return;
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
  function questionFor(type: QuestionType, s: Song): Question {
    const q: Question = { type, songs: [s] };
    if (type === 'year_decade') q.options = decadeOptions(s.year);
    if (type === 'rebus') Object.assign(q, { variant: 'missing', puzzle: missingPuzzle(s.title, false) });
    if (type === 'translated') Object.assign(q, { variant: 'literal', lines: [] });
    if (type === 'lyrics_finish') q.answer = '';
    return q;
  }

  function picked(s: Song, lyrics?: Lyrics) {
    const t = picking!;
    picking = undefined;
    if (lyrics) lyricsCache.set(songKey(s), lyrics);
    const round = quiz!.rounds[t.r];
    if (t.kind === 'question') return void round.questions.push(questionFor(round.type, s));
    if (t.kind === 'card') return void (round.startCards ??= []).push({ ...s, startMs: 0, durationMs: 0 });
    const q = round.questions[t.i];
    if (t.play) q.play = s;
    else if (t.s === undefined) q.songs.push(s);
    else q.songs[t.s] = s;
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
  async function preview(s: Song) {
    if (v && v.phase !== 'lobby' && !confirm('Er is een spel bezig. De tv stopt dan met spelen (Spotify speelt op één apparaat tegelijk). Doorgaan?')) return;
    error = '';
    try {
      if (!s.youtubeId && !playerStarted) {
        if (!sdkReady) throw new Error('Spotify is nog aan het laden, probeer het zo nog eens');
        const start = spotify.startPlayer('Muziekquiz editor');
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

  // ---------- pagina ----------
  refresh();
  if (startFile) open(startFile);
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

<main>
  {#if store.fatal}
    <p class="card wrong">{store.fatal}. Open de editor via het host-paneel.</p>
  {:else}
    <aside class={['card side', { open: menuOpen }]}>
      <button class="ghost menu" type="button" onclick={() => (menuOpen = !menuOpen)}>☰ Quizzes</button>
      <div class="side-body">
        <h2>Quizzes</h2>
        <div class="row">
          <button class="small" type="button" onclick={() => (showNew = true)}>+ Quiz van playlist</button>
          <button class="small ghost" type="button" onclick={createEmpty}>+ Lege quiz</button>
        </div>
        <ul class="list">
          {#each list as e (e.file)}
            <li class={{ active: e.file === file }}>
              <button class="pick" type="button" onclick={() => open(e.file)}>
                <b>{e.title}</b>
                <small>{e.file} · {e.rounds} rondes · {e.questions} vragen{v?.quizFile === e.file ? ' · geladen' : ''}</small>
              </button>
              <span class="row">
                <button class="small ghost" type="button" onclick={() => copyQuiz(e.file)}>Kopie</button>
                <button class="small ghost" type="button" onclick={() => renameQuiz(e.file)}>Hernoem</button>
                <button class="small ghost" type="button" onclick={() => removeQuiz(e.file)} aria-label="Verwijderen">🗑</button>
              </span>
            </li>
          {/each}
        </ul>
        {#if backup?.remote}
          <p class={['small-note', backup.behind ? 'wrong' : 'muted']}>{backup.behind ? `⚠ Back-up loopt achter: ${backup.error}` : 'Back-up naar GitHub staat aan'}</p>
        {:else if backup}
          <p class="small-note muted">Geen back-up-repo ingesteld (zie README)</p>
        {/if}
      </div>
    </aside>

    <section class="editor">
      {#if !quiz}
        <div class="card"><p>Kies links een quiz, of maak een nieuwe.</p></div>
      {:else}
        <div class="card bar">
          <input class="title" bind:value={quiz.title} aria-label="Titel van de quiz" />
          <div class="row">
            <button class="small ghost" type="button" disabled={!undoCount} onclick={undo} title="Ongedaan maken (Ctrl+Z)">↶</button>
            <button class="small ghost" type="button" disabled={!redoCount} onclick={redo} title="Opnieuw (Ctrl+Y)">↷</button>
            <input class="msg" bind:value={message} placeholder="Wat heb je aangepast? (optioneel)" />
            <button type="button" disabled={!dirty || busy} onclick={save}>{dirty ? 'Opslaan' : 'Opgeslagen'}</button>
            <button class="small ghost" type="button" onclick={() => ((showVersions = !showVersions), showVersions && loadVersions())}>Eerdere versies</button>
            {#if problemCount}<span class="warnc">⚠ {problemCount} waarschuwing{problemCount === 1 ? '' : 'en'}</span>{/if}
          </div>
          {#if live}
            <p class="livebar">● Deze quiz speelt nu. Opslaan voert de wijzigingen direct door in het spel.</p>
          {:else if loaded}
            <p class="muted small-note">Deze quiz is geladen in de lobby; opslaan werkt direct door.</p>
          {/if}
          {#if error}<p class="wrong">{error}</p>{/if}
          {#if info && !dirty}<p class="ok small-note">{info}</p>{/if}
        </div>

        {#if showVersions}
          <div class="card">
            <h3>Eerdere versies</h3>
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
              <input class="rtitle" bind:value={round.title} aria-label="Titel van de ronde" />
              <span class="muted">{TYPE_NAMES[round.type]} · {round.questions.length} vragen</span>
              <span class="row">
                <button class="small ghost" type="button" disabled={r === 0} onclick={() => move(quiz!.rounds, r, -1)} aria-label="Ronde omhoog">▲</button>
                <button class="small ghost" type="button" disabled={r === quiz.rounds.length - 1} onclick={() => move(quiz!.rounds, r, 1)} aria-label="Ronde omlaag">▼</button>
                <button class="small ghost" type="button" onclick={() => (!round.questions.length || confirm(`Ronde "${round.title}" met ${round.questions.length} vragen verwijderen?`)) && quiz!.rounds.splice(r, 1)} aria-label="Ronde verwijderen">🗑</button>
              </span>
            </header>
            {#if rp.length}<p class="warnc">⚠ {rp.join(' · ')}</p>{/if}

            {#each round.questions as q, i (q.id ?? `${r}.${i}`)}
              <QuestionCard
                bind:q={round.questions[i]}
                index={i}
                count={round.questions.length}
                rounds={quiz.rounds.map((x) => x.title)}
                {live}
                onmove={(d) => move(round.questions, i, d)}
                ontoround={(to) => to !== r && toRound(round, i, to)}
                ondelete={() => round.questions.splice(i, 1)}
                onplay={preview}
                onreplace={(s, which) => (picking = { kind: 'song', r, i, s, play: which === 'play' })}
                onaddsong={() => (picking = q.songs.length && !['year_order', 'medley'].includes(q.type) ? undefined : { kind: 'song', r, i })}
                {getLyrics}
              />
            {/each}

            <div class="row">
              <button class="small ghost" type="button" onclick={() => (picking = { kind: 'question', r })}>+ Vraag</button>
            </div>

            {#if round.type === 'timeline'}
              <details>
                <summary>Startkaarten ({round.startCards?.length ?? 0}): elke speler begint met één kaart</summary>
                {#each round.startCards ?? [] as _, c (c)}
                  <SongFields bind:song={round.startCards![c]} clip={false} onremove={() => round.startCards!.splice(c, 1)} />
                {/each}
                <button class="small ghost" type="button" onclick={() => (picking = { kind: 'card', r })}>+ Startkaart</button>
              </details>
            {/if}
          </section>
        {/each}

        <div class="card row">
          <select bind:value={newRoundType} aria-label="Type nieuwe ronde">
            {#each Object.entries(TYPE_NAMES) as [t, name] (t)}<option value={t}>{name}</option>{/each}
          </select>
          <button class="small" type="button" onclick={addRound}>+ Ronde</button>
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

  {#if showNew}<NewQuiz onstart={startPrep} onclose={() => (showNew = false)} />{/if}

  {#if visibleJobs.length}
    <div class="jobs">
      {#each visibleJobs as job (job.id)}
        <div class="card job">
          <header>
            <b>{job.title}</b>
            <span class={{ ok: job.state === 'done', wrong: job.state === 'error', muted: job.state === 'waiting' }}>
              {job.state === 'waiting' ? 'wacht…' : job.state === 'running' ? 'bezig…' : job.state === 'done' ? '✓ klaar' : '✗ mislukt'}
            </span>
            {#if job.state === 'done' || job.state === 'error'}<button class="small ghost" type="button" onclick={() => hidden.push(job.id)} aria-label="Sluiten">✕</button>{/if}
          </header>
          {#if job.error}<p class="wrong">{job.error}</p>{/if}
          {#if job.lines.length}<pre {@attach (el) => { job.lines.length; el.scrollTop = el.scrollHeight; }}>{job.lines.slice(-60).join('\n')}</pre>{/if}
        </div>
      {/each}
    </div>
  {/if}

  {#if playing || ytSong}
    <div class="card player">
      <span>▶ {playing ?? ytSong?.title}</span>
      {#if ytSong}
        {#key ytSong}<div class="yt" {@attach youtubePlayer(ytSong, (code) => ((error = `YouTube-video niet afspeelbaar (fout ${code})`), stop()))}></div>{/key}
      {/if}
      <button class="small" type="button" onclick={stop}>⏹ Stop</button>
    </div>
  {/if}
</main>

<style>
  main { display: grid; grid-template-columns: 300px 1fr; gap: 1rem; padding: 1rem; max-width: 1400px; margin: 0 auto; align-items: start; }
  .side { position: sticky; top: 1rem; max-height: calc(100vh - 2rem); overflow: auto; }
  .side h2 { margin: 0 0 0.5rem; font-size: 1.1rem; }
  .menu { display: none; }
  .list { list-style: none; padding: 0; margin: 0.6rem 0; display: grid; gap: 0.4rem; }
  .list li { border: 1px solid var(--line); border-radius: var(--radius); padding: 0.4rem; display: grid; gap: 0.3rem; }
  .list li.active { border-color: var(--accent); box-shadow: inset 3px 0 0 var(--accent); }
  .pick { all: unset; cursor: pointer; display: grid; color: var(--text); }
  .pick small { color: #777; font-size: 0.75rem; }
  .editor { display: grid; gap: 0.8rem; min-width: 0; }
  .bar { position: sticky; top: 0; z-index: 2; display: grid; gap: 0.5rem; }
  .title { font-size: 1.4rem; font-weight: 700; }
  .msg { flex: 1; min-width: 12em; width: auto; }
  .row { display: flex; gap: 0.4rem; flex-wrap: wrap; align-items: center; }
  .row select { width: auto; }
  .warnc { color: var(--warn); font-weight: 600; margin: 0; font-size: 0.9rem; }
  .livebar { margin: 0; background: var(--accent); color: #fff; padding: 0.4em 0.7em; border-radius: var(--radius); font-weight: 600; }
  .small-note { font-size: 0.85rem; margin: 0; }
  .round { display: grid; gap: 0.6rem; background: #f6f6f6; }
  .round header { display: flex; gap: 0.6rem; align-items: center; flex-wrap: wrap; }
  .rtitle { flex: 1; min-width: 12em; width: auto; font-weight: 700; }
  .versions { list-style: none; padding: 0; margin: 0; display: grid; gap: 0.3rem; }
  .versions li { display: flex; justify-content: space-between; gap: 0.5rem; align-items: center; border-bottom: 1px solid var(--line); padding: 0.2rem 0; }
  details summary { cursor: pointer; color: var(--text); }
  .jobs { position: fixed; left: 1rem; bottom: 1rem; z-index: 10; display: grid; gap: 0.5rem; width: min(520px, calc(100vw - 2rem)); }
  .job { display: grid; gap: 0.3rem; box-shadow: 0 6px 24px rgba(0, 0, 0, 0.3); }
  .job header { display: flex; gap: 0.5rem; align-items: center; justify-content: space-between; }
  .job pre { margin: 0; max-height: 180px; overflow: auto; font-size: 0.75rem; background: #f4f4f4; padding: 0.4rem; white-space: pre-wrap; }
  .player { position: fixed; right: 1rem; bottom: 1rem; z-index: 10; display: grid; gap: 0.4rem; box-shadow: 0 6px 24px rgba(0, 0, 0, 0.3); max-width: min(420px, calc(100vw - 2rem)); }
  .player .yt :global(iframe) { width: 100%; height: auto; aspect-ratio: 16 / 9; }
  h3 { margin: 0 0 0.5rem; }
  @media (max-width: 800px) {
    main { grid-template-columns: 1fr; padding: 0.5rem; }
    .side { position: static; max-height: none; }
    .menu { display: block; width: 100%; }
    .side:not(.open) .side-body { display: none; }
    .bar { position: static; }
  }
</style>
