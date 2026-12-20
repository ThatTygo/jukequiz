<script lang="ts">
  import type { Answer } from '../shared/types.ts';
  import { connect } from './socket.svelte.ts';
  import { answerText, prompt } from './format.ts';
  import Input from './questions/Input.svelte';
  import Reveal from './questions/Reveal.svelte';

  const { socket, store } = connect({ role: 'player' });
  let code = $state(localStorage.getItem('mq-code') ?? '');
  let name = $state(localStorage.getItem('mq-name') ?? '');
  let id = $state(localStorage.getItem('mq-id') ?? '');
  let joined = $state(false);
  let error = $state('');

  function join(e?: Event) {
    e?.preventDefault();
    socket.emit('join', { code, name, id: id || undefined }, (r: { id?: string; error?: string }) => {
      if (r.error) {
        error = r.error;
        joined = false;
        if (id) (id = ''), localStorage.removeItem('mq-id'); // oude sessie bestaat niet meer
        return;
      }
      error = '';
      joined = true;
      id = r.id!;
      localStorage.setItem('mq-id', id);
      localStorage.setItem('mq-code', code.toUpperCase());
      localStorage.setItem('mq-name', name);
    });
  }

  // Automatisch opnieuw aanmelden na herladen of wegvallen van de verbinding.
  socket.on('connect', () => id && join());
  socket.on('kicked', () => {
    joined = false;
    id = '';
    localStorage.removeItem('mq-id');
  });

  const v = $derived(store.view);
  const me = $derived(v?.me);
  const rank = $derived(v && me ? [...v.players].sort((a, b) => b.score - a.score).findIndex((p) => p.id === me.id) + 1 : 0);
  const answer = (a: Answer) => socket.emit('answer', a);
  const qKey = $derived(v ? `${v.round}.${v.q}` : '');
</script>

<main class="surface">
  {#if !joined || !v || !me}
    <h1>🎵 Muziekquiz</h1>
    <form class="card" onsubmit={join}>
      <label>Kamercode <input bind:value={code} maxlength="4" autocapitalize="characters" autocomplete="off" /></label>
      <label>{v?.mode === 'teams' ? 'Teamnaam' : 'Naam'} <input bind:value={name} maxlength="24" /></label>
      <button disabled={!store.connected}>Meedoen</button>
      {#if error}<p class="wrong">{error}</p>{/if}
    </form>
  {:else}
    <header><b>{me.name}</b><span>{me.score} pt</span></header>

    {#if v.phase === 'lobby'}
      <p class="center">Je doet mee! Wachten tot de host begint…</p>
    {:else if v.phase === 'intro'}
      <h2 class="center">Ronde {v.round + 1}</h2>
      <p class="center">{v.roundTitle}</p>
    {:else if v.question && v.phase === 'open'}
      <p class="muted">Vraag {v.q + 1}/{v.questionCount}</p>
      <h2>{prompt[v.question.type]}</h2>
      {#if v.playing}<div class="playing"><span class="eq"><span></span><span></span><span></span><span></span><span></span></span> Muziek speelt</div>{/if}
      {#key qKey}
        <Input q={v.question} timeline={me.timeline} sent={me.submission?.answer} onsubmit={answer} />
      {/key}
    {:else if v.question && v.phase === 'closed'}
      <p class="center">Vraag gesloten. Even wachten op de uitslag…</p>
      <p class="center muted">Jouw antwoord: {answerText(me.submission?.answer)}</p>
    {:else if v.question && v.phase === 'reveal'}
      {const parts = $derived(me.submission?.parts ?? [])}
      <h2 class="center">+{parts.reduce((s, p) => s + p.points, 0)} punten</h2>
      <ul>
        {#each parts as p, i (i)}
          <li class={p.verdict}>{p.verdict === 'ok' ? '✓' : p.verdict === 'wrong' ? '✗' : '~'} {p.label}: {p.points}/{p.max}</li>
        {/each}
      </ul>
      <p class="muted">Jouw antwoord: {answerText(me.submission?.answer)}</p>
      <Reveal q={v.question} />
    {:else if v.phase === 'scores' || v.phase === 'end'}
      <h2 class="center">{v.phase === 'end' ? 'Eindstand' : 'Tussenstand'}</h2>
      <p class="center big">#{rank} · {me.score} punten</p>
    {/if}
  {/if}
  {#if !store.connected}<p class="wrong center">Verbinding kwijt… opnieuw verbinden</p>{/if}
</main>

<style>
  main { max-width: 480px; margin: 1rem auto; padding: 1rem; display: grid; gap: 1rem; background: var(--bg); border-radius: var(--radius); }
  form.card { display: grid; gap: 0.8rem; }
  label { display: grid; gap: 0.3rem; }
  header { display: flex; justify-content: space-between; background: var(--card); border-radius: var(--radius); padding: 0.6rem 1rem; }
  header span { color: var(--accent); font-weight: 600; }
  .center { text-align: center; }
  .big { font-size: 2rem; font-weight: 600; }
  ul { list-style: none; padding: 0; }
  .playing { display: flex; align-items: center; gap: 0.6rem; color: var(--accent); font-weight: 600; margin-top: -0.5rem; }
  .playing .eq { height: 24px; gap: 3px; }
  .playing .eq span { width: 5px; background: var(--accent); }
</style>
