<script lang="ts">
  import type { Answer } from '../shared/types.ts';
  import { connect } from './socket.svelte.ts';
  import { answerText, askOf } from './format.ts';
  import Input from './questions/Input.svelte';
  import Reveal from './questions/Reveal.svelte';
  import Puzzle from './questions/Puzzle.svelte';
  import Icon from './Icon.svelte';
  import TopBar from './TopBar.svelte';
  import Countdown from './Countdown.svelte';
  import Cards from './Cards.svelte';
  import CardShow from './CardShow.svelte';
  import type { CardEvent } from '../shared/types.ts';

  // Speler-ID gaat mee bij elke herverbinding: een antwoord dat tijdens een wifi-hapering werd ingestuurd,
  // komt dan meteen goed aan (socket.io verstuurt zulke berichten nog vóór 'connect' en dus vóór opnieuw aanmelden).
  // Via de QR-code op de tv: kamercode staat in de link (…/#/play?code=ABCD)
  const linkCode = new URLSearchParams(location.hash.split('?')[1] ?? '').get('code')?.toUpperCase().slice(0, 6);
  // Kamercode ook mee: met meerdere kamers weet de server zo bij welke kamer deze telefoon hoort.
  const { socket, store } = connect(() => ({ role: 'player', id: localStorage.getItem('jq-id') ?? '', code: linkCode || localStorage.getItem('jq-code') || '' }));
  let code = $state(linkCode || localStorage.getItem('jq-code') || '');
  let name = $state(localStorage.getItem('jq-name') ?? '');
  let id = $state(localStorage.getItem('jq-id') ?? '');
  let joined = $state(false);
  let error = $state('');

  function join(e?: Event) {
    e?.preventDefault();
    socket.emit('join', { code, name, id: id || undefined }, (r: { id?: string; error?: string }) => {
      if (r.error) {
        error = r.error;
        joined = false;
        if (id) (id = ''), localStorage.removeItem('jq-id'); // oude sessie bestaat niet meer
        return;
      }
      error = '';
      joined = true;
      id = r.id!;
      localStorage.setItem('jq-id', id);
      localStorage.setItem('jq-code', code.toUpperCase());
      localStorage.setItem('jq-name', name);
    });
  }

  // Automatisch opnieuw aanmelden na herladen of wegvallen van de verbinding.
  socket.on('connect', () => id && join());
  let cardEv = $state<CardEvent>(); // je kreeg een kaart
  socket.on('card', (ev: CardEvent) => (cardEv = ev));
  socket.on('kicked', () => {
    joined = false;
    id = '';
    localStorage.removeItem('jq-id');
  });

  const v = $derived(store.view);
  const me = $derived(v?.me);
  const rank = $derived(me?.rank ?? 0);
  const answer = (a: Answer) => socket.emit('answer', a);
  const qKey = $derived(v ? `${v.round}.${v.q}` : '');
</script>

<TopBar active="play">
  {#if joined && me}<span class="me"><b>{me.name}<Cards count={me.cards} /></b><span class="pts">{me.score} pt</span></span>{/if}
</TopBar>

<main>
  {#if !joined || !v || !me}
    <form class="card join" onsubmit={join}>
      <h1>Meedoen</h1>
      <p class="muted">Vul de kamercode in die op de tv staat.</p>
      <label><span class="eyebrow">Kamercode</span><input class="code" bind:value={code} maxlength="6" autocapitalize="characters" autocomplete="off" placeholder="ABCD" /></label>
      <label><span class="eyebrow">{v?.mode === 'teams' ? 'Teamnaam' : 'Naam'}</span><input bind:value={name} maxlength="24" /></label>
      <button disabled={!store.connected}>Meedoen</button>
      {#if error}<p class="wrong">{error}</p>{/if}
      <a class="help" href="#/uitleg?deel=spelers"><Icon name="help-circle" size={16} /> Eerste keer? Zo werkt het</a>
    </form>
  {:else}
    <section class="card">
      {#if v.phase === 'lobby'}
        <div class="state">
          <span class="big-ic"><Icon name="check" size={32} /></span>
          <h2>Je doet mee!</h2>
          <p class="muted">Wachten tot de host begint…</p>
        </div>
      {:else if v.phase === 'intro'}
        <div class="state">
          <span class="eyebrow">Ronde {v.round + 1}</span>
          <h2>{v.roundTitle}</h2>
        </div>
      {:else if v.question && v.phase === 'open'}
        <span class="eyebrow">Vraag {v.q + 1} van {v.questionCount}</span>
        {#if v.timer}<Countdown timer={v.timer} />{/if}
        <h2 class="q">{askOf(v.question)}</h2>
        {#if v.question.type === 'rebus' || v.question.image}<Puzzle q={v.question} small />{/if}
        {#if v.playing}<div class="playing"><span class="eq"><span></span><span></span><span></span><span></span><span></span></span> Muziek speelt</div>{/if}
        {#key qKey}
          <Input q={v.question} timeline={me.timeline} sent={me.submission?.answer} onsubmit={answer} ondraft={(a) => socket.emit('draft', a)} />
        {/key}
      {:else if v.question && v.phase === 'closed'}
        <div class="state">
          <span class="big-ic muted-ic"><Icon name="clock" size={30} /></span>
          <h2>Vraag gesloten</h2>
          <p class="muted">Even wachten op de uitslag…</p>
          <p class="mine">Jouw antwoord: <b>{answerText(me.submission?.answer, v.question)}</b></p>
        </div>
      {:else if v.question && v.phase === 'reveal'}
        {const parts = $derived(me.submission?.parts ?? [])}
        {const gained = $derived(parts.reduce((s, p) => s + p.points, 0))}
        <div class="state">
          <h2 class={gained ? 'ok' : 'muted'}>+{gained} punt{gained === 1 ? '' : 'en'}</h2>
        </div>
        <ul class="parts">
          {#each parts as p, i (i)}
            <li class={p.verdict}>
              <Icon name={p.verdict === 'ok' ? 'check' : p.verdict === 'wrong' ? 'x' : 'alert-triangle'} size={18} />
              <span>{p.label}</span><b>{p.points}/{p.max}</b>
            </li>
          {/each}
        </ul>
        <p class="mine">Jouw antwoord: <b>{answerText(me.submission?.answer, v.question)}</b></p>
        {#if v.question.type === 'rebus'}<Puzzle q={v.question} small />{/if}
        <Reveal q={v.question} />
      {:else if v.phase === 'scores' || v.phase === 'end'}
        <div class="state">
          <span class="big-ic"><Icon name="trophy" size={32} /></span>
          <span class="eyebrow">{v.phase === 'end' ? 'Eindstand' : 'Tussenstand'}</span>
          <p class="rank">#{rank}</p>
          <p class="muted">{me.score} punten</p>
        </div>
      {/if}
    </section>
  {/if}
  {#if store.fatal}<p class="card wrong center">{store.fatal}</p>{:else if !store.connected}<p class="card wrong center">Verbinding kwijt… opnieuw verbinden</p>{/if}
</main>

{#if cardEv}<CardShow ev={cardEv} onclose={() => (cardEv = undefined)} />{/if}

<style>
  main { max-width: 480px; margin: 0 auto; padding: 1.25rem 1rem; display: grid; gap: 1rem; }
  .join { display: grid; gap: 0.9rem; padding: 1.4rem; }
  .join h1 { margin: 0; font-size: 1.6rem; }
  .join p { margin: 0; }
  label { display: grid; gap: 0.35rem; }
  .code { font-size: 1.6rem; font-weight: 700; letter-spacing: 0.3em; text-transform: uppercase; text-align: center; }
  .me { display: inline-flex; align-items: center; gap: 0.6rem; }
  .pts { background: rgba(255, 255, 255, 0.18); border-radius: 999px; padding: 0.1em 0.6em; font-weight: 700; }
  section.card { display: grid; gap: 0.8rem; padding: 1.25rem; }
  .q { margin: -0.4rem 0 0; font-size: 1.4rem; }
  .state { display: grid; justify-items: center; text-align: center; gap: 0.35rem; padding: 0.6rem 0; }
  .state h2 { margin: 0; font-size: 1.6rem; }
  .state p { margin: 0; }
  .big-ic { width: 60px; height: 60px; border-radius: 50%; display: grid; place-items: center; background: var(--accent-soft); color: var(--accent); margin-bottom: 0.3rem; }
  .muted-ic { background: var(--app); color: var(--muted); }
  .help { display: inline-flex; align-items: center; gap: 0.3rem; justify-self: center; font-size: 0.9rem; color: var(--muted); }
  .rank { font-size: 3rem; font-weight: 700; line-height: 1; }
  .mine { margin: 0; color: var(--muted); }
  .mine b { color: var(--text); }
  .parts { list-style: none; padding: 0; margin: 0; display: grid; border: 1px solid var(--line); border-radius: var(--radius); }
  .parts li { display: flex; align-items: center; gap: 0.6rem; padding: 0.55rem 0.8rem; border-top: 1px solid var(--line-soft); }
  .parts li:first-child { border-top: 0; }
  .parts li span { flex: 1; color: var(--text); }
  .parts li b { color: var(--text); }
  .center { text-align: center; }
  .playing { display: flex; align-items: center; gap: 0.6rem; color: var(--accent); font-weight: 600; margin-top: -0.4rem; }
  .playing .eq { height: 22px; gap: 3px; }
  .playing .eq span { width: 5px; }
</style>
