<script lang="ts">
  import type { Question, Song } from '../../shared/types.ts';
  import { checkQuestion } from '../../shared/quiz.ts';
  import QuestionForm from './QuestionForm.svelte';

  let {
    q = $bindable(),
    index,
    count,
    rounds,
    live,
    onmove,
    ontoround,
    ondelete,
    onplay,
    onreplace,
    onaddsong,
    onclaude,
    getLyrics,
  }: {
    q: Question;
    index: number;
    count: number;
    rounds: string[]; // titels, om naar een andere ronde te verplaatsen
    live: boolean;
    onmove: (d: number) => void;
    ontoround: (r: number) => void;
    ondelete: () => void;
    onplay?: (s: Song) => void;
    onreplace?: (i: number, which?: 'play') => void;
    onaddsong?: () => void;
    onclaude?: () => void;
    getLyrics?: (s: Song) => Promise<{ ms: number; text: string }[] | undefined>;
  } = $props();

  let open = $state(false);
  let tab = $state<'form' | 'json'>('form');
  let json = $state('');
  let jsonError = $state('');
  const problems = $derived(checkQuestion(q));

  const summary = $derived.by(() => {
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
      default:
        return `${name}${first?.year ? ` (${first.year})` : ''}`;
    }
  });

  function showJson() {
    json = JSON.stringify(q, null, 2);
    jsonError = '';
    tab = 'json';
  }
  function applyJson() {
    try {
      const parsed = JSON.parse(json);
      if (typeof parsed?.type !== 'string' || !Array.isArray(parsed.songs)) throw new Error('Een vraag heeft minstens "type" en "songs" nodig');
      q = { ...parsed, id: q.id };
      jsonError = '';
      tab = 'form';
    } catch (e) {
      jsonError = e instanceof Error ? e.message : String(e);
    }
  }
</script>

<article class="card question">
  <header>
    <button class="toggle" type="button" onclick={() => (open = !open)} aria-expanded={open}>
      <span class="nr">{index + 1}</span>
      <span class="sum">{summary}</span>
      {#if problems.length}<span class="warn" title={problems.join('\n')}>⚠ {problems.length}</span>{/if}
    </button>
    <span class="tools">
      <button class="small ghost" type="button" disabled={index === 0} onclick={() => onmove(-1)} aria-label="Vraag omhoog">▲</button>
      <button class="small ghost" type="button" disabled={index === count - 1} onclick={() => onmove(1)} aria-label="Vraag omlaag">▼</button>
      <select class="small" value="" onchange={(e) => { const r = Number(e.currentTarget.value); e.currentTarget.value = ''; if (!Number.isNaN(r)) ontoround(r); }} aria-label="Naar andere ronde">
        <option value="">Naar ronde…</option>
        {#each rounds as title, r (r)}<option value={r}>{title}</option>{/each}
      </select>
      {#if onclaude}<button class="small ghost" type="button" onclick={onclaude} title="Laat Claude deze vraag aanpassen">✨</button>{/if}
      <button class="small ghost" type="button" onclick={() => confirm(live ? 'Vraag verwijderen? De quiz speelt nu: punten voor deze vraag vervallen na opslaan.' : 'Vraag verwijderen?') && ondelete()} aria-label="Vraag verwijderen">🗑</button>
    </span>
  </header>

  {#if open}
    {#if problems.length}
      <ul class="problems">{#each problems as p (p)}<li>{p}</li>{/each}</ul>
    {/if}
    <div class="tabs">
      <button type="button" class={['small', { ghost: tab !== 'form' }]} onclick={() => (tab = 'form')}>Formulier</button>
      <button type="button" class={['small', { ghost: tab !== 'json' }]} onclick={showJson}>JSON</button>
    </div>
    {#if tab === 'form'}
      <QuestionForm bind:q {onplay} {onreplace} {onaddsong} {getLyrics} />
    {:else}
      <textarea class="json" rows="16" bind:value={json} spellcheck="false"></textarea>
      {#if jsonError}<p class="wrong">{jsonError}</p>{/if}
      <div class="row">
        <button class="small" type="button" onclick={applyJson}>Toepassen</button>
        <button class="small ghost" type="button" onclick={() => (tab = 'form')}>Annuleren</button>
      </div>
    {/if}
  {/if}
</article>

<style>
  .question { padding: 0.5rem 0.7rem; display: grid; gap: 0.5rem; }
  header { display: flex; gap: 0.5rem; align-items: center; justify-content: space-between; flex-wrap: wrap; }
  .toggle { all: unset; cursor: pointer; display: flex; gap: 0.6rem; align-items: center; flex: 1; min-width: 0; color: var(--text); }
  .nr { font-weight: 700; color: var(--accent); min-width: 1.5em; }
  .sum { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .warn { color: var(--warn); font-weight: 600; white-space: nowrap; }
  .tools { display: flex; gap: 0.25rem; align-items: center; }
  .tools select { width: auto; padding: 0.2em 0.3em; font-size: 0.8rem; }
  .problems { margin: 0; padding-left: 1.2rem; color: var(--warn); font-size: 0.85rem; }
  .tabs, .row { display: flex; gap: 0.4rem; }
  .json { font-family: ui-monospace, monospace; font-size: 0.8rem; width: 100%; border: 1px solid var(--line); border-radius: var(--radius); padding: 0.5em; color: var(--text); }
</style>
