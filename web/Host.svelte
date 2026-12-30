<script lang="ts">
  import { connect } from './socket.svelte.ts';
  import { saveHostKey } from './key.ts';
  import { answerText, artists, songText } from './format.ts';
  import Icon from './Icon.svelte';
  import TopBar from './TopBar.svelte';
  import Overview from './Overview.svelte';
  import PlayBar from './PlayBar.svelte';
  import Countdown from './Countdown.svelte';
  import Cards from './Cards.svelte';
  import type { PlayerPos } from '../shared/types.ts';
  import { STYLES } from '../shared/styles.ts';
  import StyleDesigner from './StyleDesigner.svelte';
  import Settings from './Settings.svelte';
  import { applyStyle } from './theme.ts';

  const key = new URLSearchParams(location.hash.split('?')[1] ?? '').get('key') ?? '';
  const { socket, store } = connect({ role: 'host', key });
  // Werkt de sleutel (we krijgen spelstatus), dan onthoudt de startpagina hem; fout = vergeten.
  socket.once('state', () => saveHostKey(key));
  socket.on('fatal', () => saveHostKey(''));
  let error = $state('');
  let file = $state('');
  let pairCode = $state('');
  let info = $state('');
  let showOverview = $state(false); // telefoon: overzicht als paneel

  // ---------- indeling van het host-paneel (per apparaat) ----------
  type WidgetId = 'bediening' | 'afspeelbalk' | 'opties' | 'quiz' | 'stijl' | 'tv' | 'antwoord' | 'spelers' | 'kaarten' | 'overzicht';
  type Col = 'left' | 'right';
  const WIDGETS: { id: WidgetId; name: string; desc: string; col: Col; fixed?: boolean }[] = [
    { id: 'bediening', name: 'Bediening', desc: 'Status, volgende/terug, fragment, timer', col: 'left', fixed: true },
    { id: 'afspeelbalk', name: 'Afspeelbalk', desc: 'Wat de tv speelt; verschuiven en doorspelen', col: 'left' },
    { id: 'opties', name: 'Opties', desc: 'Timer, QR-code, antwoorden tonen', col: 'left' },
    { id: 'quiz', name: 'Quiz kiezen', desc: 'Quiz laden, solo/teams, nieuwe kamer (in de lobby)', col: 'left' },
    { id: 'stijl', name: 'Stijl', desc: 'Uiterlijk van alle schermen', col: 'left' },
    { id: 'tv', name: 'Tv-scherm', desc: 'Intern/extern en koppelen', col: 'left' },
    { id: 'antwoord', name: 'Antwoord', desc: 'Het goede antwoord van de huidige vraag', col: 'left' },
    { id: 'spelers', name: 'Spelers', desc: 'Antwoorden, nakijken, punten, kaarten', col: 'left' },
    { id: 'kaarten', name: 'Gegeven kaarten', desc: 'Alle gele en rode kaarten met reden', col: 'left' },
    { id: 'overzicht', name: 'Overzicht', desc: 'Alle rondes en vragen, scores, tijdsschatting', col: 'right' },
  ];
  type Slot = { id: WidgetId; on: boolean; col: Col };
  const LAYOUT_KEY = 'jukequiz-host-layout';
  const defaultLayout = (): Slot[] => WIDGETS.map((w) => ({ id: w.id, on: true, col: w.col }));
  /** Opgeslagen indeling, aangevuld met blokken die later zijn bijgekomen; Bediening altijd aan. */
  function loadLayout(): Slot[] {
    try {
      const saved = (JSON.parse(localStorage.getItem(LAYOUT_KEY) ?? '[]') as Slot[]).filter((x) => WIDGETS.some((w) => w.id === x.id));
      const missing = defaultLayout().filter((d) => !saved.some((x) => x.id === d.id));
      return [...saved, ...missing].map((x) => ({ ...x, on: x.id === 'bediening' ? true : x.on, col: x.col === 'right' ? 'right' : 'left' }));
    } catch {
      return defaultLayout();
    }
  }
  let layout = $state<Slot[]>(loadLayout());
  $effect(() => localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout)));
  const cols = $derived({
    left: layout.filter((x) => x.on && x.col === 'left').map((x) => x.id),
    right: layout.filter((x) => x.on && x.col === 'right').map((x) => x.id),
  });
  const overviewOn = $derived(layout.some((x) => x.id === 'overzicht' && x.on));
  let editingLayout = $state(false);
  let designing = $state(false); // eigen stijl ontwerpen
  let settingsOpen = $state(false);
  const openSettings = () => ((designing = editingLayout = false), (settingsOpen = true));
  const info_ = (id: WidgetId) => WIDGETS.find((w) => w.id === id)!;
  /** Blok een plek omhoog/omlaag binnen zijn kolom. */
  function moveSlot(id: WidgetId, d: -1 | 1) {
    const i = layout.findIndex((x) => x.id === id);
    const col = layout[i].col;
    let j = i + d;
    while (j >= 0 && j < layout.length && layout[j].col !== col) j += d;
    if (j < 0 || j >= layout.length) return;
    [layout[i], layout[j]] = [layout[j], layout[i]];
  }
  function setCol(id: WidgetId, col: Col) {
    const i = layout.findIndex((x) => x.id === id);
    const [slot] = layout.splice(i, 1);
    layout.push({ ...slot, col }); // onderaan de andere kolom
  }
  let pos = $state<PlayerPos | null>(null); // afspeelbalk: wat de tv speelt
  // Gele kaart geven: venster met reden
  let cardFor = $state<{ id: string; name: string; cards: number }>();
  let cardReason = $state('');
  const QUICK_REASONS = ['Spieken', 'Voorzeggen', 'Te luid', 'Telefoon gebruiken', 'Valsspelen'];
  function giveCard(e: Event) {
    e.preventDefault();
    host('card', { playerId: cardFor!.id, reason: cardReason });
    cardFor = undefined;
    cardReason = '';
  }
  socket.on('pos', (p: PlayerPos | null) => (pos = p));

  function host(action: string, extra: Record<string, unknown> = {}) {
    socket.emit('host', { action, ...extra }, (r: { error?: string }) => (error = r?.error ?? ''));
  }

  const v = $derived(store.view);
  // Tijdlijn-ronde: tijdlijn van een speler bekijken
  let timelineOf = $state<string>(); // speler-id
  const tlPlayer = $derived(v?.players.find((p) => p.id === timelineOf));
  const tl = $derived(timelineOf ? v?.timelines?.[timelineOf] : undefined);
  const current = $derived(v?.roundType === 'timeline' ? v?.question?.songs[0] : undefined);
  /** Klopt de gekozen plek voor het huidige nummer? (zelfde regel als het nakijken) */
  const slotOk = (cards: { year: number }[], slot: number, year: number) => (!cards[slot - 1] || cards[slot - 1].year <= year) && (!cards[slot] || year <= cards[slot].year);
  const q = $derived(v?.question);
  const qKey = $derived(v?.question?.id ?? (v ? `${v.round}.${v.q}` : ''));
  const nextLabel: Record<string, [icon: string, text: string]> = {
    lobby: ['player-play', 'Start quiz'],
    intro: ['player-play', 'Eerste vraag'],
    open: ['player-stop', 'Sluit vraag'],
    closed: ['eye', 'Onthul antwoord'],
    reveal: ['player-skip-forward', 'Volgende'],
    scores: ['player-skip-forward', 'Volgende ronde'],
    end: ['check', 'Klaar: terug naar de lobby'],
  };
  // Laatste vraag van de quiz: na de onthulling komt meteen de eindstand.
  const lastQuestion = $derived(!!v && v.round + 1 >= v.roundCount && v.q + 1 >= v.questionCount);
  const ranked = $derived(v ? [...v.players].sort((a, b) => b.score - a.score) : []);
  const answeredCount = $derived(v?.players.filter((p) => p.answered).length ?? 0);
</script>

{#if !store.fatal}
  <TopBar active="host" hostKey={key} editFile={v?.quizFile} canEdit={!v?.guest}>
    {#if v}
      <span class="badge live">Code {v.code}</span>
      {#if v.spotify}<span class="sp ok"><Icon name="check" size={16} /> Spotify</span>{:else}<a class="sp" href="{v.lanUrl?.startsWith('https') ? '' : `http://127.0.0.1:${location.port}`}/auth/login?key={key}">Spotify inloggen</a>{/if}
      {#if !store.connected}<span class="sp">Verbinding kwijt…</span>{/if}
      {#if overviewOn}<button class="ovbtn" type="button" onclick={() => (showOverview = true)} aria-label="Overzicht" title="Overzicht"><Icon name="list-details" size={16} /><span class="lbl">Overzicht</span></button>{/if}
      {#if !v.guest}<button class="topbtn" type="button" onclick={openSettings} aria-label="Instellingen" title="Instellingen van de quiz"><Icon name="settings" size={16} /><span class="lbl">Instellingen</span></button>{/if}
      <button class="topbtn" type="button" onclick={() => ((designing = settingsOpen = false), (editingLayout = true))} aria-label="Host-paneel indelen" title="Host-paneel indelen"><Icon name="layout-dashboard" size={16} /><span class="lbl">Indeling</span></button>
    {/if}
  </TopBar>
{/if}

<div class={['layout', { one: !cols.right.length }]}>
  {#if store.fatal}
    <p class="card wrong">{store.fatal}. Gebruik de host-link uit de terminal.</p>
  {:else if v}
    <main class="col">{#each cols.left as id (id)}{@render widget(id)}{/each}</main>
    {#if cols.right.length}<div class="col right">{#each cols.right as id (id)}{@render widget(id)}{/each}</div>{/if}
  {:else}
    <p>Verbinden…</p>
  {/if}
</div>

<!-- Eén blok van het host-paneel (welke en waar: zie "Indeling") -->
{#snippet widget(id: WidgetId)}
  {#if v}
  {#if id === 'bediening'}
    <section class="card controls">
      <div class="status">
        <span class="eyebrow">
          {#if v.phase === 'lobby'}Lobby · spelers gaan naar {v.lanUrl?.replace(/^https?:\/\//, '')}
          {:else if v.phase === 'end'}Einde van de quiz
          {:else}Ronde {v.round + 1}/{v.roundCount} · vraag {v.q + 1}/{v.questionCount}{/if}
        </span>
        <h2>{v.phase === 'lobby' ? v.quizTitle || 'Nog geen quiz geladen' : v.roundTitle || v.quizTitle}</h2>
        {#if v.phase === 'open'}<span class="badge live">{answeredCount}/{v.players.length} geantwoord</span>{/if}
      </div>
      {#if v.timer}
        <div class="timerrow">
          <Countdown timer={v.timer} />
          <button class="small ghost" type="button" onclick={() => host('addTime')}><Icon name="plus" size={15} /> 15 sec</button>
        </div>
      {/if}
      <div class="row">
        <button class="ghost" disabled={v.phase === 'lobby'} onclick={() => host('back')}><Icon name="arrow-left" /> Terug</button>
        <button
          class="main"
          onclick={() =>
            v.phase === 'end'
              ? confirm('Terug naar de lobby? De scores worden gewist; spelers blijven verbonden.') && host('finish')
              : host('next')}>{#if v.phase === 'reveal' && lastQuestion}<Icon name="trophy" size={20} /> Eindstand{:else}<Icon name={nextLabel[v.phase][0]} size={20} /> {nextLabel[v.phase][1]}{/if}</button>
        {#if q}
          <span class="sep"></span>
          <button class="ghost" onclick={() => host('play', { what: 'question' })}><Icon name="player-play" /> Fragment</button>
          <button class="ghost" onclick={() => host('play', { what: 'reveal' })}><Icon name="player-play" /> Onthulling</button>
          <button class="ghost" onclick={() => host('skip')}>Overslaan</button>
        {/if}
        {#if v.phase !== 'lobby' && v.phase !== 'end'}
          <button class="ghost restart" onclick={() => confirm('Spel stoppen en opnieuw beginnen?\n\nJe gaat terug naar de lobby. Scores en kaarten worden gewist; spelers blijven verbonden. Daarna kies je dezelfde of een andere quiz.') && host('restart')} title="Terug naar de lobby (scores en kaarten worden gewist)"><Icon name="refresh" size={17} /> Opnieuw beginnen</button>
        {/if}
      </div>
      {#if error}<p class="wrong">{error}</p>{/if}
    </section>

  {:else if id === 'afspeelbalk'}
    {#if q && v.audio}<section class="card"><PlayBar {pos} audio={v.audio} onseek={(ms) => host('seek', { positionMs: ms })} onpause={() => host('pause')} /></section>{/if}
  {:else if id === 'opties'}
    <section class="card optcard">
      <span class="eyebrow">Opties</span>
      <div class="opts">
        <label class="toggle">
          <input type="checkbox" checked={v.timerSettings?.on} onchange={(e) => host('timer', { timer: { on: e.currentTarget.checked } })} />
          Timer
        </label>
        {#if v.timerSettings?.on}
          <label class="toggle secs">
            <input type="number" min="5" max="600" step="5" value={v.timerSettings.seconds} onchange={(e) => host('timer', { timer: { seconds: Number(e.currentTarget.value) } })} aria-label="Seconden per vraag" />
            sec per vraag
          </label>
          <label class="toggle">
            <input type="checkbox" checked={v.timerSettings.autoClose} onchange={(e) => host('timer', { timer: { autoClose: e.currentTarget.checked } })} />
            daarna automatisch sluiten
          </label>
        {/if}
        <label class="toggle">
          <input type="checkbox" checked={v.showQr} onchange={(e) => host('showQr', { on: e.currentTarget.checked })} />
          QR-code om mee te doen op de tv (lobby)
        </label>
        <label class="toggle">
          <input type="checkbox" checked={v.showAnswers} onchange={(e) => host('showAnswers', { on: e.currentTarget.checked })} />
          Antwoorden van spelers op de tv tonen bij het onthullen
        </label>
      </div>
      {#if !v.guest}<button class="small ghost" type="button" onclick={openSettings}><Icon name="settings" size={15} /> Alle instellingen en opslaan</button>{/if}
    </section>
  {:else if id === 'quiz'}
    {#if v.phase === 'lobby'}
      <section class="card setup">
        <label>
          <span class="eyebrow">Quiz</span>
          <span class="row">
            <select bind:value={file}>
              <option value="">Kies een quiz…</option>
              {#each v.quizzes ?? [] as f (f)}<option>{f}</option>{/each}
            </select>
            <button class="ghost" disabled={!file} onclick={() => host('load', { file })}>Laden</button>
          </span>
        </label>
        <label>
          <span class="eyebrow">Spelers</span>
          <select value={v.mode} onchange={(e) => host('mode', { mode: e.currentTarget.value })}>
            <option value="solo">Individueel</option>
            <option value="teams">Teams</option>
          </select>
        </label>
        <div class="field">
          <span class="eyebrow">Kamer</span>
          {#if v.guest}
            <button class="ghost" onclick={() => confirm('Alle spelers uit de kamer halen? Ze moeten dan opnieuw meedoen.') && host('newRoom')}><Icon name="refresh" /> Alle spelers eruit</button>
          {:else}
            <button class="ghost" onclick={() => confirm('Nieuwe kamer? Alle spelers moeten opnieuw meedoen.') && host('newRoom')}><Icon name="refresh" /> Nieuwe kamercode</button>
          {/if}
        </div>
        {#if v.guest && !v.quizzes?.length}<p class="wrong">Er staan nog geen quizzes in de catalogus van deze server.</p>{/if}
        <p class="muted loaded">Geladen: <b>{v.quizTitle || '—'}</b> ({v.roundCount} rondes)</p>
      </section>
    {/if}

  {:else if id === 'stijl'}
    <section class="card stylerow" aria-label="Stijl">
      <span class="eyebrow">Stijl</span>
      <div class="styles">
        {#each STYLES as st (st.id)}
          <button type="button" class={['stylebtn', { on: v.style === st.id }]} onclick={() => host('style', { style: st.id })} aria-pressed={v.style === st.id}>
            <span class="sw">{#each st.swatch as c (c)}<span style="background:{c}"></span>{/each}</span>
            {st.name}
          </button>
        {/each}
        {#if v.customStyle}
          <button type="button" class={['stylebtn', { on: v.style === 'custom' }]} onclick={() => host('style', { style: 'custom' })} aria-pressed={v.style === 'custom'}>
            <span class="sw">{#each [v.customStyle.page, v.customStyle.accent, v.customStyle.app] as c, i (i)}<span style="background:{c}"></span>{/each}</span>
            Eigen stijl
          </button>
        {/if}
      </div>
      <div class="row">
        <button class="small ghost" type="button" onclick={() => ((editingLayout = settingsOpen = false), (designing = true))}><Icon name="pencil" size={15} /> {v.customStyle ? 'Eigen stijl aanpassen' : 'Eigen stijl ontwerpen'}</button>
        <small class="muted">Geldt meteen voor alle schermen: tv, telefoons en de editor.</small>
      </div>
    </section>

  {:else if id === 'tv'}
    <section class="card tvrow">
      <span class="eyebrow">Tv-scherm</span>
      <select value={v.screen} onchange={(e) => host('screen', { screen: e.currentTarget.value })}>
        <option value="intern">Intern (tv-link met sleutel)</option>
        <option value="extern">Extern (koppelcode)</option>
      </select>
      {#if v.screen === 'extern'}
        <form class="row" onsubmit={(e) => {
          e.preventDefault();
          socket.emit('host', { action: 'pair', code: pairCode }, (r: { error?: string }) => {
            error = r?.error ?? '';
            info = error ? '' : 'Tv-scherm gekoppeld';
            if (!error) pairCode = '';
          });
        }}>
          <input class="pair" bind:value={pairCode} inputmode="numeric" maxlength="6" placeholder="Code van de tv" aria-label="Koppelcode van het tv-scherm" />
          <button class="ghost" disabled={pairCode.trim().length !== 6}>Koppel</button>
        </form>
        {#if info}<span class="ok">{info}</span>{/if}
      {/if}
    </section>

  {:else if id === 'antwoord'}
    {#if q}
      <section class="card">
        <span class="eyebrow">Antwoord</span>
        {#if q.ask}<p>Vraag: {q.ask}</p>{/if}
        {#if q.image}<img class="thumb" src={q.image} alt="" />{/if}
        {#if q.answer}<p>{q.type === 'lyrics_finish' ? 'Zin' : 'Antwoord'}: <b>{q.answer}</b>{#if q.accept?.length} <small class="muted">(ook goed: {q.accept.join(', ')})</small>{/if}</p>{/if}
        {#if q.type === 'medley'}<p class="muted">{q.mix ? (q.mix.file ? 'Echte mix (bestand)' : 'Echte mix, live op de tv') : 'Geen mix: nummers na elkaar via Spotify'}</p>{/if}
        {#if q.play}
          <p>
            Speelt: {q.play.title} – {artists(q.play)}
            {#if q.play.youtubeId}<a href="https://youtu.be/{q.play.youtubeId}?t={Math.floor(q.play.startMs / 1000)}" target="_blank" rel="noreferrer">YouTube <Icon name="external-link" size={14} /></a>{/if}
          </p>
        {/if}
        <ol>{#each q.songs as s, i (i)}<li>{songText(s)}{s.fromPlaylist === false ? ' · (extra)' : ''}</li>{/each}</ol>
      </section>
    {/if}

  {:else if id === 'spelers'}
    <section class="card players">
      <label class="toggle lock">
        <input type="checkbox" checked={v.locked} onchange={(e) => host('lock', { on: e.currentTarget.checked })} />
        Kamer op slot (geen nieuwe spelers; wie al meedoet kan terugkomen)
      </label>
      <table>
        <thead><tr><th>Speler</th><th>Antwoord</th><th>Nakijken</th><th>Score</th><th></th></tr></thead>
        <tbody>
          {#each ranked as p (p.id)}
            {const sub = $derived(v.answers?.[p.id])}
            <tr>
              <td>
                <span class={['dot', { on: p.connected }]} title={p.connected ? 'Verbonden' : 'Niet verbonden'}></span>
                {#if v.timelines?.[p.id]}<button class="namebtn" type="button" onclick={() => (timelineOf = p.id)} title="Tijdlijn van {p.name} bekijken">{p.name} <small>({v.timelines[p.id].cards.length} kaarten)</small></button>{:else}{p.name}{/if}<Cards count={p.cards} />
              </td>
              <td>{q ? answerText(sub?.answer, q) : ''}{#if sub?.auto} <small class="muted" title="Getypt maar niet ingestuurd; automatisch meegenomen toen de vraag sloot">(automatisch)</small>{/if}{#if sub?.changed} <span class="badge warn" title="Ander antwoord ingestuurd nadat je het had nagekeken">gewijzigd: opnieuw nakijken</span>{/if}</td>
              <td class="parts">
                {#each sub?.parts ?? [] as part, i (i)}
                  <span class="part {part.verdict}" title={part.label}>
                    {part.label}:
                    {#each Array.from({ length: part.max + 1 }, (_, n) => n) as n (n)}
                      {#if part.max === 1}
                        {#if n === 1}
                          <button class={['small', 'yes', { ghost: part.points !== 1 }]} onclick={() => host('override', { qKey, playerId: p.id, part: i, points: 1 })} aria-label="Goed"><Icon name="check" size={16} /></button>
                        {:else}
                          <button class={['small', 'no', { ghost: part.points !== 0 }]} onclick={() => host('override', { qKey, playerId: p.id, part: i, points: 0 })} aria-label="Fout"><Icon name="x" size={16} /></button>
                        {/if}
                      {:else}
                        <button class={['small', { ghost: part.points !== n }]} onclick={() => host('override', { qKey, playerId: p.id, part: i, points: n })}>{n}</button>
                      {/if}
                    {/each}
                    {#if part.verdict === 'doubt'}<span class="badge warn">twijfel</span>{/if}
                  </span>
                {/each}
              </td>
              <td><b>{p.score}</b></td>
              <td class="row">
                <button class="small icon cardbtn" onclick={() => (cardFor = p)} aria-label="Gele kaart geven aan {p.name}" title="Gele kaart geven"><span class="mini"></span></button>
                {#if p.cards}<button class="small icon" onclick={() => confirm(`Laatste kaart van ${p.name} intrekken?`) && host('uncard', { playerId: p.id })} aria-label="Laatste kaart intrekken" title="Laatste kaart intrekken"><Icon name="arrow-back-up" size={16} /></button>{/if}
                <button class="small ghost" onclick={() => host('adjust', { playerId: p.id, delta: 1 })}>+1</button>
                <button class="small ghost" onclick={() => host('adjust', { playerId: p.id, delta: -1 })}>−1</button>
                <button class="small icon" onclick={() => confirm(`${p.name} verwijderen?`) && host('kick', { playerId: p.id })} aria-label="Speler verwijderen" title="Speler verwijderen"><Icon name="trash" size={16} /></button>
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </section>
  {:else if id === 'kaarten'}
    {#if v.cardLog?.length}
      {const reds = $derived(v.cardLog.filter((c) => c.kind === 'red').length)}
      <section class="card cardlog" aria-label="Gegeven kaarten">
        <header>
          <span class="eyebrow">Gegeven kaarten</span>
          <span class="muted">{v.cardLog.length - reds} geel · {reds} rood{reds ? ` (−${reds * 3} punten)` : ''}</span>
        </header>
        <ol>
          {#each v.cardLog as c, i (i)}
            <li>
              <time class="muted">{new Date(c.at).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })}</time>
              <span class={['mini', c.kind]} aria-label={c.kind === 'red' ? 'Rode kaart' : 'Gele kaart'}></span>
              <b>{c.name}</b>
              <span class={['why', { muted: !c.reason }]}>{c.reason ?? 'geen reden'}</span>
              {#if c.kind === 'red'}<span class="pen">−{v.settings?.redPenalty ?? 3}</span>{/if}
            </li>
          {/each}
        </ol>
      </section>
    {/if}
  {:else if id === 'overzicht'}
    {#if v.overview}<section class="card ovw" aria-label="Overzicht van de quiz"><Overview {v} onplay={(qid, what) => host('play', { qid, what })} /></section>{/if}
  {/if}
  {/if}
{/snippet}

{#if timelineOf && tl && tlPlayer && v}
  <div class="backdrop" role="presentation" onclick={(e) => e.target === e.currentTarget && (timelineOf = undefined)}>
    <div class="card tlbox" role="dialog" aria-modal="true" aria-label="Tijdlijn van {tlPlayer.name}">
      <header class="tlhead">
        <h3>Tijdlijn van {tlPlayer.name}</h3>
        <button class="icon" type="button" onclick={() => (timelineOf = undefined)} aria-label="Sluiten"><Icon name="x" size={20} /></button>
      </header>
      <div class="tlpick">
        {#each v.players as p (p.id)}<button type="button" class={['small', { ghost: p.id !== timelineOf }]} onclick={() => (timelineOf = p.id)}>{p.name} · {v.timelines?.[p.id]?.cards.length ?? 0}</button>{/each}
      </div>
      <ol class="tl">
        <li class="dir"><Icon name="chevron-up" size={15} /> Ouder</li>
        {#each tl.cards as c, i (i)}
          {#if tl.slot === i && current}{@render placed(tl.cards, i)}{/if}
          <li class={['tc', { start: c.start }]}><b>{c.year}</b><span>{c.title} <small class="muted">– {c.artists.join(', ')}</small></span>{#if c.start}<span class="badge">startkaart</span>{/if}</li>
        {/each}
        {#if tl.slot === tl.cards.length && current}{@render placed(tl.cards, tl.cards.length)}{/if}
        <li class="dir"><Icon name="chevron-down" size={15} /> Nieuwer</li>
      </ol>
      {#if current && tl.slot === undefined && (v.phase === 'open' || v.phase === 'closed')}<p class="muted">Nog geen plek gekozen voor de huidige vraag.</p>{/if}
    </div>
  </div>
{/if}

{#snippet placed(cards: { year: number }[], slot: number)}
  {const ok = $derived(slotOk(cards, slot, current!.year))}
  <li class={['tc placed', ok ? 'good' : 'bad']}>
    <b>{current!.year}</b><span>Hier gelegd: {current!.title} <small class="muted">– {current!.artists.join(', ')}</small></span>
    <span class="badge">{ok ? 'goed' : 'fout'}</span>
  </li>
{/snippet}

{#if cardFor}
  <div class="backdrop" role="presentation" onclick={(e) => e.target === e.currentTarget && (cardFor = undefined)}>
    <form class="card cardform" onsubmit={giveCard} aria-label="Gele kaart geven">
      <div class="cardhead">
        <span class={['bigcard', cardFor.cards % 2 ? 'red' : 'yellow']}></span>
        <div>
          <h3>{cardFor.cards % 2 ? 'Tweede gele kaart: rood' : 'Gele kaart'} voor {cardFor.name}</h3>
          <p class="muted">{cardFor.cards % 2 ? `Dit wordt een rode kaart: −${v?.settings?.redPenalty ?? 3} punten.` : `Een waarschuwing. De tweede gele kaart wordt rood (−${v?.settings?.redPenalty ?? 3} punten).`}</p>
        </div>
      </div>
      <label><span class="eyebrow">Reden (optioneel)</span><input bind:value={cardReason} maxlength="80" placeholder="Bijvoorbeeld: spieken" /></label>
      <div class="quick">{#each QUICK_REASONS as r (r)}<button class="small ghost" type="button" onclick={() => (cardReason = r)}>{r}</button>{/each}</div>
      <div class="row">
        <button class={cardFor.cards % 2 ? '' : 'yellowbtn'}>{cardFor.cards % 2 ? 'Rode kaart geven' : 'Gele kaart geven'}</button>
        <button class="ghost" type="button" onclick={() => (cardFor = undefined)}>Annuleren</button>
      </div>
    </form>
  </div>
{/if}

{#if designing && v}
  <StyleDesigner
    initial={v.customStyle}
    onsave={(c) => ((designing = false), host('customStyle', { style: c }))}
    oncancel={() => ((designing = false), applyStyle(v!.style, v!.customStyle))}
  />
{/if}

{#if settingsOpen && v}
  <Settings {socket} file={v.quizFile ?? ''} hasCustom={!!v.customStyle} admin={!!v.admin} onclose={() => (settingsOpen = false)} />
{/if}

{#if editingLayout}
  <aside class="card layoutpanel" aria-label="Host-paneel indelen">
    <header>
      <h3>Host-paneel indelen</h3>
      <button class="icon" type="button" onclick={() => (editingLayout = false)} aria-label="Sluiten"><Icon name="x" size={20} /></button>
    </header>
    <p class="muted hint">Zet blokken aan of uit, kies de kolom en de volgorde. Je ziet het meteen; het wordt op dit apparaat onthouden.</p>
    {#each [['left', 'Links (breed)'], ['right', 'Rechts (smal)']] as [col, title] (col)}
      <span class="eyebrow">{title}</span>
      <ul>
        {#each layout.filter((x) => x.col === col) as slot, i (slot.id)}
          {const w = $derived(info_(slot.id))}
          {const count = $derived(layout.filter((x) => x.col === col).length)}
          <li class={{ off: !slot.on }}>
            <label class="sw-on" title={w.fixed ? 'Altijd aan' : slot.on ? 'Verbergen' : 'Tonen'}>
              <input type="checkbox" bind:checked={slot.on} disabled={w.fixed} aria-label="{w.name} tonen" />
            </label>
            <span class="wtxt"><b>{w.name}</b><small class="muted">{w.desc}</small></span>
            <select value={slot.col} onchange={(e) => setCol(slot.id, e.currentTarget.value as Col)} aria-label="Kolom voor {w.name}">
              <option value="left">Links</option>
              <option value="right">Rechts</option>
            </select>
            <button class="icon small" type="button" disabled={i === 0} onclick={() => moveSlot(slot.id, -1)} aria-label="{w.name} omhoog"><Icon name="chevron-up" size={16} /></button>
            <button class="icon small" type="button" disabled={i === count - 1} onclick={() => moveSlot(slot.id, 1)} aria-label="{w.name} omlaag"><Icon name="chevron-down" size={16} /></button>
          </li>
        {:else}
          <li class="muted empty">Leeg: deze kolom verdwijnt.</li>
        {/each}
      </ul>
    {/each}
    <div class="row">
      <button class="ghost" type="button" onclick={() => confirm('Terug naar de standaardindeling?') && (layout = defaultLayout())}><Icon name="refresh" size={16} /> Standaardindeling</button>
      <button type="button" onclick={() => (editingLayout = false)}>Klaar</button>
    </div>
    <p class="muted hint">Op een smal scherm staan alle blokken onder elkaar (eerst links, dan rechts); het overzicht opent dan via de knop <i>Overzicht</i>.</p>
  </aside>
{/if}

{#if v?.overview && !store.fatal && showOverview}
  <aside class="card side open" aria-label="Overzicht van de quiz">
    <button class="icon close" type="button" onclick={() => (showOverview = false)} aria-label="Overzicht sluiten"><Icon name="x" size={20} /></button>
    <Overview {v} onplay={(qid, what) => host('play', { qid, what })} />
  </aside>
  <div class="scrim" role="presentation" onclick={() => (showOverview = false)}></div>
{/if}

<style>
  .thumb { max-width: 100%; max-height: 160px; border-radius: var(--radius); }
  .layout { max-width: 1440px; margin: 0 auto; padding: 1.25rem 1rem; display: grid; grid-template-columns: minmax(0, 1fr) 380px; gap: 1.25rem; align-items: start; }
  .layout.one { grid-template-columns: minmax(0, 1fr); max-width: 1100px; }
  .col { display: grid; gap: 1rem; min-width: 0; }
  .col.right { position: sticky; top: calc(52px + 1.25rem); max-height: calc(100vh - 52px - 2.5rem); overflow: auto; align-content: start; }
  .ovw { padding: 0.8rem 0.6rem; }
  .lock { margin-bottom: 0.5rem; }
  .players { overflow-x: auto; } /* smalle kolom: tabel scrollt in plaats van eruit te lopen */
  .optcard { display: grid; gap: 0.5rem; padding: 0.7rem 1rem; }
  .topbtn, .ovbtn { background: rgba(255, 255, 255, 0.15); color: #fff; border: 0; padding: 0.3em 0.7em; font-size: 0.85rem; }
  .topbtn:hover:not(:disabled), .ovbtn:hover:not(:disabled) { background: rgba(255, 255, 255, 0.25); }
  .ovbtn, .side, .scrim { display: none; }
  .layoutpanel { position: fixed; top: 52px; right: 0; bottom: 0; width: min(440px, 100vw); z-index: 35; border-radius: 0; overflow: auto; display: grid; align-content: start; gap: 0.6rem; box-shadow: -8px 0 30px rgba(0, 0, 0, 0.18); }
  .layoutpanel header { display: flex; justify-content: space-between; align-items: center; }
  .layoutpanel h3 { margin: 0; }
  .layoutpanel .hint { margin: 0; font-size: 0.85rem; }
  .layoutpanel ul { list-style: none; margin: 0 0 0.4rem; padding: 0; display: grid; border: 1px solid var(--line); border-radius: var(--radius); }
  .layoutpanel li { display: flex; align-items: center; gap: 0.5rem; padding: 0.45rem 0.5rem; border-top: 1px solid var(--line-soft); }
  .layoutpanel li:first-child { border-top: 0; }
  .layoutpanel li.off .wtxt { opacity: 0.5; }
  .layoutpanel li.empty { justify-content: center; font-size: 0.85rem; }
  .layoutpanel .wtxt { flex: 1; min-width: 0; display: grid; }
  .layoutpanel .wtxt small { font-size: 0.75rem; }
  .layoutpanel select { width: auto; padding: 0.25em 0.4em; font-size: 0.85rem; }
  .sw-on input { width: auto; accent-color: var(--accent); width: 1.1rem; height: 1.1rem; }
  @media (max-width: 1100px) {
    .layout { grid-template-columns: minmax(0, 1fr); }
    .col.right { position: static; max-height: none; overflow: visible; }
    .ovw { display: none; }
    .ovbtn { display: inline-flex; }
    .side { display: block; position: fixed; top: 0; right: 0; bottom: 0; width: min(420px, 100vw); z-index: 30; border-radius: 0; overflow: auto; padding: 3rem 0.6rem 0.8rem; }
    .close { display: inline-flex; position: absolute; top: 0.5rem; right: 0.5rem; z-index: 1; }
    .scrim { display: block; position: fixed; inset: 0; background: rgba(34, 40, 46, 0.45); z-index: 29; }
  }
  .row { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center; }
  .row select { width: auto; }
  input.pair { width: 9em; }
  .controls { display: grid; gap: 0.7rem; }
  .main { font-size: 1.2rem; padding: 0.75rem 1.5rem; }
  .status { display: grid; gap: 0.2rem; justify-items: start; }
  .status h2 { margin: 0; font-size: 1.5rem; }
  .opts { display: flex; flex-wrap: wrap; gap: 0.4rem 1.2rem; align-items: center; }
  .secs input { width: 5em !important; padding: 0.25em 0.4em; }
  .timerrow { display: flex; align-items: center; gap: 0.8rem; }
  .timerrow button { flex: none; white-space: nowrap; }
  .toggle { display: flex; align-items: center; gap: 0.5rem; font-size: 0.9rem; color: var(--muted); cursor: pointer; }
  .toggle input { width: auto; accent-color: var(--accent); }
  .restart { margin-left: auto; }
  .sep { width: 1px; align-self: stretch; background: var(--line); margin: 0 0.25rem; }
  .setup { display: grid; grid-template-columns: 2fr 1fr 1fr; gap: 1rem; align-items: end; }
  .setup label, .field { display: grid; gap: 0.35rem; }
  .loaded { grid-column: 1 / -1; margin: 0; }
  .stylerow { display: grid; gap: 0.5rem; padding: 0.7rem 1rem; }
  .styles { display: flex; flex-wrap: wrap; gap: 0.4rem; }
  .stylebtn { all: unset; box-sizing: border-box; cursor: pointer; display: inline-flex; align-items: center; gap: 0.5rem; padding: 0.35rem 0.7rem 0.35rem 0.4rem; border: 1px solid var(--line); border-radius: 999px; font-weight: 500; font-size: 0.9rem; color: var(--text); background: var(--bg); }
  .stylebtn:hover { background: var(--hover); }
  .stylebtn:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .stylebtn.on { border-color: var(--accent); box-shadow: 0 0 0 2px var(--accent-soft); font-weight: 600; }
  .sw { display: inline-flex; border-radius: 999px; overflow: hidden; box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.12); }
  .sw span { width: 12px; height: 18px; }
  .tvrow { display: flex; flex-wrap: wrap; gap: 0.75rem; align-items: center; padding: 0.7rem 1rem; }
  .tvrow select { width: auto; }
  .sp { display: inline-flex; align-items: center; gap: 0.25rem; color: #fff; }
  .sp.ok { color: #fff; opacity: 0.9; }
  a.sp { text-decoration: underline; }
  @media (max-width: 700px) { .setup { grid-template-columns: 1fr; } }
  table { width: 100%; border-collapse: collapse; }
  th { text-align: left; padding: 0.5rem; font-size: 0.72rem; font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; color: var(--muted); border-bottom: 1px solid var(--line); }
  td { text-align: left; padding: 0.55rem 0.5rem; border-bottom: 1px solid var(--line-soft); vertical-align: top; }
  tbody tr:hover { background: var(--hover); }
  .parts { display: grid; gap: 0.3rem; }
  .part { white-space: nowrap; }
  a { color: var(--accent); }
  .namebtn { all: unset; cursor: pointer; text-decoration: underline dotted; text-underline-offset: 3px; }
  .namebtn:hover { color: var(--accent); }
  .namebtn:focus-visible { outline: 2px solid var(--accent); }
  .namebtn small { color: var(--muted); text-decoration: none; }
  .tlbox { width: min(560px, 100%); max-height: 88vh; overflow: auto; display: grid; gap: 0.7rem; }
  .tlhead { display: flex; justify-content: space-between; align-items: center; }
  .tlhead h3 { margin: 0; }
  .tlpick { display: flex; flex-wrap: wrap; gap: 0.3rem; }
  .tl { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.35rem; }
  .tl .dir { display: flex; align-items: center; gap: 0.3rem; justify-content: center; font-size: 0.75rem; font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; color: var(--muted); }
  .tc { display: flex; align-items: center; gap: 0.8rem; border: 1px solid var(--line); border-radius: var(--radius); padding: 0.45rem 0.7rem; }
  .tc b { font-size: 1.15rem; color: var(--accent); min-width: 3ch; }
  .tc span:first-of-type { flex: 1; }
  .tc .badge { background: var(--app); color: var(--muted); }
  .tc.start { background: #faf8f6; }
  .tc.placed { border-style: dashed; border-width: 2px; }
  .tc.placed.good { border-color: var(--green); }
  .tc.placed.good .badge { background: #e7f6ec; color: var(--green); }
  .tc.placed.bad { border-color: var(--red); }
  .tc.placed.bad .badge { background: var(--accent-soft); color: var(--red); }
  .cardlog { display: grid; gap: 0.5rem; }
  .cardlog header { display: flex; justify-content: space-between; gap: 0.5rem; flex-wrap: wrap; }
  .cardlog ol { list-style: none; margin: 0; padding: 0; display: grid; }
  .cardlog li { display: flex; align-items: center; gap: 0.7rem; padding: 0.45rem 0.2rem; border-top: 1px solid var(--line-soft); }
  .cardlog li:first-child { border-top: 0; }
  .cardlog time { font-size: 0.85rem; min-width: 3.2em; }
  .cardlog .mini { flex: none; width: 12px; height: 16px; border-radius: 2px; transform: rotate(8deg); box-shadow: 0 1px 2px rgba(0, 0, 0, 0.25); }
  .cardlog .mini.yellow { background: #f6c400; }
  .cardlog .mini.red { background: #d2161b; }
  .cardlog .why { flex: 1; }
  .cardlog .pen { font-weight: 700; color: var(--red); }
  .cardbtn .mini { display: inline-block; width: 11px; height: 15px; border-radius: 2px; background: #f6c400; transform: rotate(8deg); box-shadow: 0 1px 2px rgba(0, 0, 0, 0.25); }
  .backdrop { position: fixed; inset: 0; background: rgba(34, 40, 46, 0.5); display: grid; place-items: center; z-index: 40; padding: 1rem; }
  .cardform { width: min(480px, 100%); display: grid; gap: 0.8rem; }
  .cardform label { display: grid; gap: 0.35rem; }
  .cardhead { display: flex; gap: 0.9rem; align-items: center; }
  .cardhead h3 { margin: 0 0 0.2rem; }
  .cardhead p { margin: 0; font-size: 0.9rem; }
  .bigcard { flex: none; width: 34px; height: 46px; border-radius: 4px; transform: rotate(8deg); box-shadow: 0 2px 6px rgba(0, 0, 0, 0.3); }
  .bigcard.yellow { background: #f6c400; }
  .bigcard.red { background: #d2161b; }
  .quick { display: flex; flex-wrap: wrap; gap: 0.35rem; }
  .yellowbtn { background: #f6c400; color: #22282e; }
  .yellowbtn:hover:not(:disabled) { background: #e0b200; }
  .dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; background: #c9c4be; margin-right: 0.3rem; }
  .dot.on { background: var(--green); }
  .yes:not(.ghost) { background: var(--green); color: #fff; }
  .no:not(.ghost) { background: var(--red); color: #fff; }
  @media (max-width: 700px) {
    .lbl, .sp { display: none; } /* bovenbalk past dan op een telefoon */
    .topbtn, .ovbtn { padding: 0.35em 0.45em; }
  }
</style>
