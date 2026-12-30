<script lang="ts">
  import type { Question, Song } from '../../shared/types.ts';
  import { checkQuestion, summarize } from '../../shared/quiz.ts';
  import QuestionForm from './QuestionForm.svelte';
  import Icon from '../Icon.svelte';

  let {
    q = $bindable(),
    index,
    startOpen = false,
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
    startOpen?: boolean;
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

  // svelte-ignore state_referenced_locally
  let open = $state(startOpen);
  let tab = $state<'form' | 'json'>('form');
  let json = $state('');
  let jsonError = $state('');
  const problems = $derived(checkQuestion(q));

  const summary = $derived(summarize(q));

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

<article class={['question', { open }]}>
  <header>
    <button class="toggle" type="button" onclick={() => (open = !open)} aria-expanded={open}>
      <span class="chev"><Icon name={open ? 'chevron-down' : 'chevron-right'} size={16} /></span>
      <span class="nr">{index + 1}</span>
      <span class="sum">{summary}</span>
      {#if problems.length}<span class="badge warn" title={problems.join('\n')}><Icon name="alert-triangle" size={13} /> {problems.length}</span>{/if}
    </button>
    <span class="tools">
      {#if onplay && q.songs[0]}<button class="icon small" type="button" onclick={() => onplay!(q.play ?? q.songs[0])} aria-label="Beluisteren" title="Beluisteren"><Icon name="player-play" size={17} /></button>{/if}
      {#if onclaude}<button class="icon small" type="button" onclick={onclaude} aria-label="Laat Claude deze vraag aanpassen" title="Laat Claude deze vraag aanpassen"><Icon name="sparkles" size={17} /></button>{/if}
      <button class="icon small" type="button" disabled={index === 0} onclick={() => onmove(-1)} aria-label="Vraag omhoog" title="Omhoog"><Icon name="chevron-up" size={17} /></button>
      <button class="icon small" type="button" disabled={index === count - 1} onclick={() => onmove(1)} aria-label="Vraag omlaag" title="Omlaag"><Icon name="chevron-down" size={17} /></button>
      <button class="icon small" type="button" onclick={() => confirm(live ? 'Vraag verwijderen? De quiz speelt nu: punten voor deze vraag vervallen na opslaan.' : 'Vraag verwijderen?') && ondelete()} aria-label="Vraag verwijderen" title="Verwijderen"><Icon name="trash" size={17} /></button>
    </span>
  </header>

  {#if open}
    <div class="body">
      {#if problems.length}
        <ul class="problems">{#each problems as p (p)}<li><Icon name="alert-triangle" size={14} /> {p}</li>{/each}</ul>
      {/if}
      <div class="tabs">
        <span class="seg">
          <button type="button" class={['small', { ghost: tab !== 'form' }]} onclick={() => (tab = 'form')}>Formulier</button>
          <button type="button" class={['small', { ghost: tab !== 'json' }]} onclick={showJson}>JSON</button>
        </span>
        <select class="move" value="" onchange={(e) => { const r = e.currentTarget.value; e.currentTarget.value = ''; if (r !== '') ontoround(Number(r)); }} aria-label="Naar andere ronde">
          <option value="">Naar andere ronde…</option>
          {#each rounds as title, r (r)}<option value={r}>{title}</option>{/each}
        </select>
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
    </div>
  {/if}
</article>

<style>
  .question { border-bottom: 1px solid var(--line-soft); }
  .question:last-of-type { border-bottom: 0; }
  .question.open { background: #fcfbfa; }
  header { display: flex; gap: 0.4rem; align-items: center; padding: 0.15rem 0.6rem 0.15rem 0.4rem; }
  header:hover { background: var(--hover); }
  .toggle { all: unset; cursor: pointer; display: flex; gap: 0.5rem; align-items: center; flex: 1; min-width: 0; color: var(--text); padding: 0.45rem 0.2rem; }
  .toggle:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; border-radius: 4px; }
  .chev { color: #b5afa8; display: inline-flex; }
  .nr { color: var(--muted); min-width: 1.4em; text-align: right; font-size: 0.9rem; }
  .sum { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .tools { display: flex; gap: 0.05rem; align-items: center; opacity: 0; transition: opacity 0.12s; }
  header:hover .tools, .question:focus-within .tools, .question.open .tools { opacity: 1; }
  @media (hover: none) { .tools { opacity: 1; } }
  .body { padding: 0.2rem 1rem 1rem 2.6rem; display: grid; gap: 0.7rem; }
  .problems { margin: 0; padding: 0; list-style: none; color: var(--warn); font-size: 0.85rem; display: grid; gap: 0.2rem; }
  .tabs { display: flex; gap: 0.5rem; align-items: center; justify-content: space-between; flex-wrap: wrap; }
  .seg { display: inline-flex; gap: 0.25rem; }
  .move { width: auto; max-width: 16em; font-size: 0.85rem; padding: 0.3em 0.5em; }
  .row { display: flex; gap: 0.4rem; }
  .json { font-family: ui-monospace, monospace; font-size: 0.8rem; width: 100%; }
  @media (max-width: 600px) {
    header { flex-wrap: wrap; }
    .toggle { flex-basis: 100%; }
    .sum { white-space: normal; }
    .tools { margin-left: auto; }
    .body { padding-left: 0.8rem; padding-right: 0.8rem; }
  }
</style>
