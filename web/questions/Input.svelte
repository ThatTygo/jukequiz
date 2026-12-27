<script lang="ts">
  import type { Answer, Question, Song } from '../../shared/types.ts';
  import { letter } from '../format.ts';

  let { q, timeline = [], sent, onsubmit, ondraft }: { q: Question; timeline?: Song[]; sent?: Answer; onsubmit: (a: Answer) => void; ondraft?: (a: Answer | null) => void } = $props();

  // Velden starten met het al ingestuurde antwoord (na herladen of wijzigen); component wordt per vraag opnieuw gemaakt.
  // svelte-ignore state_referenced_locally
  const s = (sent ?? {}) as Record<string, any>;
  let title = $state(s.title ?? '');
  let artist = $state(s.artist ?? '');
  let year = $state<number | undefined>(s.year);
  let text = $state(s.text ?? '');
  let order = $state<number[]>(s.order ?? []);
  let slot = $state<number | undefined>(s.slot);
  // svelte-ignore state_referenced_locally
  let items = $state(q.songs.map((_, i) => ({ title: s.items?.[i]?.title ?? '', artist: s.items?.[i]?.artist ?? '' })));

  const current = (): Answer | undefined =>
    ['title_artist', 'rebus', 'translated', 'parody', 'intro'].includes(q.type) ? (title.trim() || artist.trim() ? { title, artist } : undefined)
    : q.type === 'year_exact' ? (year ? { year } : undefined)
    : q.type === 'lyrics_finish' ? (text.trim() ? { text } : undefined)
    : q.type === 'year_order' ? (order.length === q.songs.length ? { order } : undefined)
    : q.type === 'timeline' ? (slot !== undefined ? { slot } : undefined)
    : q.type === 'medley' ? (items.some((i) => i.title.trim() || i.artist.trim()) ? { items: $state.snapshot(items) } : undefined)
    : undefined;

  function send(e: Event) {
    e.preventDefault();
    const a = current();
    if (a) onsubmit(a);
  }

  // Nog niets ingestuurd? Dan gaat wat je typt als concept mee en telt het als de vraag sluit.
  // Na insturen niet meer: een wijziging moet je zelf insturen.
  const typed = $derived(current());
  const unsent = $derived(!!sent && !('pass' in sent) && !!typed && JSON.stringify(typed) !== JSON.stringify(sent));
  let drafted = false;
  $effect(() => {
    const a = typed;
    if (sent || !ondraft || (!a && !drafted)) return;
    const t = setTimeout(() => ((drafted = !!a), ondraft(a ?? null)), 300); // leeggemaakt: concept weg
    return () => clearTimeout(t);
  });

  const toggle = (i: number) => (order = order.includes(i) ? order.filter((x) => x !== i) : [...order, i]);
</script>

<form onsubmit={send}>
  {#if ['title_artist', 'rebus', 'translated', 'parody', 'intro'].includes(q.type)}
    <input placeholder="Titel" bind:value={title} autocomplete="off" />
    <input placeholder="Artiest" bind:value={artist} autocomplete="off" />
  {:else if q.type === 'year_exact'}
    <input type="number" inputmode="numeric" min="1900" max="2030" placeholder="Jaartal" bind:value={year} />
  {:else if q.type === 'year_decade'}
    <div class="grid">
      {#each q.options ?? [] as d (d)}
        <button class={{ ghost: sent && 'decade' in sent && sent.decade !== d }} type="button" onclick={() => onsubmit({ decade: d })}>{d}s</button>
      {/each}
    </div>
  {:else if q.type === 'lyrics_finish'}
    <input placeholder="Volgende zin…" bind:value={text} autocomplete="off" />
  {:else if q.type === 'year_order'}
    <p class="muted">Tik de fragmenten aan van oud naar nieuw.</p>
    <div class="grid">
      {#each q.songs as _, i (i)}
        <button class={{ ghost: !order.includes(i) }} type="button" onclick={() => toggle(i)}>
          {letter(i)}{#if order.includes(i)} · {order.indexOf(i) + 1}{/if}
        </button>
      {/each}
    </div>
  {:else if q.type === 'timeline'}
    <p class="muted">Tik op de plek waar dit nummer hoort.</p>
    <div class="timeline">
      <div class="dir">▲ Ouder</div>
      {#each [...timeline, null] as card, i (i)}
        <button class={['gap', { ghost: slot !== i }]} type="button" onclick={() => (slot = i)}>hier</button>
        {#if card}
          <div class="tcard"><b>{card.year}</b><span>{card.title}</span><small class="muted">{card.artists.join(', ')}</small></div>
        {/if}
      {/each}
      <div class="dir">▼ Nieuwer</div>
    </div>
  {:else if q.type === 'medley'}
    {#each items as item, i (i)}
      <fieldset>
        <legend>Nummer {i + 1}</legend>
        <input placeholder="Titel" bind:value={item.title} autocomplete="off" />
        <input placeholder="Artiest" bind:value={item.artist} autocomplete="off" />
      </fieldset>
    {/each}
  {/if}

  {const passed = $derived(!!sent && 'pass' in sent)}
  <div class="actions">
    {#if q.type !== 'year_decade'}
      <button type="submit">{sent && !passed ? 'Wijzig antwoord' : 'Insturen'}</button>
    {/if}
    <button class={['pass', { ghost: !passed }]} type="button" onclick={() => onsubmit({ pass: true })}>{passed ? 'Gepast' : 'Pas'}</button>
  </div>
  {#if passed}<p class="muted">Je hebt gepast. Weet je het toch? Stuur dan alsnog een antwoord in tot de host de vraag sluit.</p>
  {:else if unsent}<p class="warn">Gewijzigd maar nog niet ingestuurd: druk op <b>Wijzig antwoord</b>, anders telt je eerdere antwoord.</p>
  {:else if sent}<p class="ok">✓ Antwoord ingestuurd — je kunt het nog wijzigen tot de host de vraag sluit.</p>
  {:else if typed && q.type !== 'year_decade'}<p class="muted">Vergeten in te sturen? Wat je nu hebt ingevuld telt automatisch mee als de vraag sluit.</p>{/if}
</form>

<style>
  form { display: grid; gap: 0.7rem; }
  .actions { display: grid; grid-template-columns: 1fr auto; gap: 0.5rem; }
  .actions .pass:only-child { grid-column: 1 / -1; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 0.6rem; }
  .grid button { padding: 1em; font-size: 1.2em; }
  fieldset { border: 1px solid var(--line); border-radius: var(--radius); display: grid; gap: 0.5rem; }
  .timeline { display: grid; gap: 0.4rem; }
  .gap { padding: 0.3em; font-size: 0.9em; }
  .dir { text-align: center; font-weight: 700; color: var(--accent); text-transform: uppercase; letter-spacing: 0.08em; font-size: 0.85em; }
  .tcard { display: grid; background: var(--card); border: 1px solid var(--line); border-radius: var(--radius); padding: 0.5rem 0.8rem; }
  .tcard b { color: var(--accent); font-size: 1.3em; }
  .warn { color: var(--accent); font-weight: 600; margin: 0; }
</style>
