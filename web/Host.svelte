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
  const ranked = $derived(v ? [...v.players].sort((a, b) => b.score - a.score) : []);
  const answeredCount = $derived(v?.players.filter((p) => p.answered).length ?? 0);
</script>

{#if !store.fatal}
  <TopBar active="host" hostKey={key} editFile={v?.quizFile}>
    {#if v}
      <span class="badge live">Code {v.code}</span>
      {#if v.spotify}<span class="sp ok"><Icon name="check" size={16} /> Spotify</span>{:else}<a class="sp" href="{v.lanUrl?.startsWith('https') ? '' : `http://127.0.0.1:${location.port}`}/auth/login?key={key}">Spotify inloggen</a>{/if}
      {#if !store.connected}<span class="sp">Verbinding kwijt…</span>{/if}
      <button class="ovbtn" type="button" onclick={() => (showOverview = true)}><Icon name="list-details" size={16} /> Overzicht</button>
    {/if}
  </TopBar>
{/if}

<div class="layout">
<main>
  {#if store.fatal}
    <p class="card wrong">{store.fatal}. Gebruik de host-link uit de terminal.</p>
  {:else if v}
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
              : host('next')}><Icon name={nextLabel[v.phase][0]} size={20} /> {nextLabel[v.phase][1]}</button>
        {#if q}
          <span class="sep"></span>
          <button class="ghost" onclick={() => host('play', { what: 'question' })}><Icon name="player-play" /> Fragment</button>
          <button class="ghost" onclick={() => host('play', { what: 'reveal' })}><Icon name="player-play" /> Onthulling</button>
          <button class="ghost" onclick={() => host('skip')}>Overslaan</button>
        {/if}
      </div>
      {#if q && v.audio}<PlayBar {pos} audio={v.audio} onseek={(ms) => host('seek', { positionMs: ms })} onpause={() => host('pause')} />{/if}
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
          <input type="checkbox" checked={v.showAnswers} onchange={(e) => host('showAnswers', { on: e.currentTarget.checked })} />
          Antwoorden van spelers op de tv tonen bij het onthullen
        </label>
      </div>
      {#if error}<p class="wrong">{error}</p>{/if}
    </section>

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
          <button class="ghost" onclick={() => confirm('Nieuwe kamer? Alle spelers moeten opnieuw meedoen.') && host('newRoom')}><Icon name="refresh" /> Nieuwe kamercode</button>
        </div>
        <p class="muted loaded">Geladen: <b>{v.quizTitle || '—'}</b> ({v.roundCount} rondes)</p>
      </section>
    {/if}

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
          <input class="pair" bind:value={pairCode} inputmode="numeric" maxlength="4" placeholder="Code van de tv" aria-label="Koppelcode van het tv-scherm" />
          <button class="ghost" disabled={pairCode.trim().length !== 4}>Koppel</button>
        </form>
        {#if info}<span class="ok">{info}</span>{/if}
      {/if}
    </section>

    {#if q}
      <section class="card">
        <span class="eyebrow">Antwoord</span>
        {#if q.answer}<p>Zin: <b>{q.answer}</b></p>{/if}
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

    <section class="card">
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
              <td>{q ? answerText(sub?.answer, q) : ''}</td>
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
  {:else}
    <p>Verbinden…</p>
  {/if}
</main>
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
          <p class="muted">{cardFor.cards % 2 ? `Dit wordt een rode kaart: −3 punten.` : 'Een waarschuwing. De tweede gele kaart wordt rood (−3 punten).'}</p>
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

{#if v?.overview && !store.fatal}
  <aside class={['card side', { open: showOverview }]} aria-label="Overzicht van de quiz">
    <button class="icon close" type="button" onclick={() => (showOverview = false)} aria-label="Overzicht sluiten"><Icon name="x" size={20} /></button>
    <Overview {v} onplay={(qid, what) => host('play', { qid, what })} />
  </aside>
  {#if showOverview}<div class="scrim" role="presentation" onclick={() => (showOverview = false)}></div>{/if}
{/if}
</div>

<style>
  .layout { max-width: 1440px; margin: 0 auto; padding: 1.25rem 1rem; display: grid; grid-template-columns: minmax(0, 1fr) 360px; gap: 1.25rem; align-items: start; }
  main { display: grid; gap: 1rem; min-width: 0; }
  .side { position: sticky; top: calc(52px + 1.25rem); max-height: calc(100vh - 52px - 2.5rem); overflow: auto; padding: 0.8rem 0.6rem; }
  .close, .ovbtn, .scrim { display: none; }
  .ovbtn { background: rgba(255, 255, 255, 0.15); color: #fff; border: 0; padding: 0.3em 0.7em; font-size: 0.85rem; }
  @media (max-width: 1100px) {
    .layout { grid-template-columns: minmax(0, 1fr); }
    .ovbtn { display: inline-flex; }
    .side { display: none; position: fixed; top: 0; right: 0; bottom: 0; width: min(420px, 100vw); max-height: none; z-index: 30; border-radius: 0; }
    .side.open { display: block; padding-top: 3rem; }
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
  .sep { width: 1px; align-self: stretch; background: var(--line); margin: 0 0.25rem; }
  .setup { display: grid; grid-template-columns: 2fr 1fr 1fr; gap: 1rem; align-items: end; }
  .setup label, .field { display: grid; gap: 0.35rem; }
  .loaded { grid-column: 1 / -1; margin: 0; }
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
</style>
