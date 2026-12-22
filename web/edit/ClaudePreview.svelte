<script lang="ts">
  import type { Question, Round } from '../../shared/types.ts';
  import { checkQuestion, stableJson, summarize } from '../../shared/quiz.ts';
  import Icon from '../Icon.svelte';

  /** Voor en na als lijst rondes (bij één vraag of één ronde: één ronde). */
  let { title, before, after, onapply, oncancel }: { title: string; before: Round[]; after: Round[]; onapply: () => void; oncancel: () => void } = $props();

  const strip = (q: Question) => stableJson({ ...q, mix: undefined });
  /** Velden die verschillen, in gewone woorden. */
  function changed(a: Question, b: Question): string[] {
    const names: Record<string, string> = { songs: 'nummer(s)', play: 'parodie', puzzle: 'puzzel', variant: 'soort', lines: 'regels', answer: 'zin', options: 'opties' };
    return Object.keys({ ...a, ...b })
      .filter((k) => k !== 'mix' && k !== 'id' && stableJson((a as any)[k]) !== stableJson((b as any)[k]))
      .map((k) => names[k] ?? k);
  }

  const rows = $derived(
    after.map((r, ri) => {
      const old = before.find((o) => o.questions.some((q) => r.questions.some((n) => n.id && n.id === q.id))) ?? before[ri];
      const oldById = new Map(old?.questions.map((q) => [q.id, q]) ?? []);
      const items = r.questions.map((q) => {
        const prev = q.id ? oldById.get(q.id) : undefined;
        return { q, prev, status: !prev ? 'new' : strip(prev) === strip(q) ? 'same' : 'changed' };
      });
      const removed = old?.questions.filter((q) => !r.questions.some((n) => n.id === q.id)) ?? [];
      return { round: r, titleChanged: !!old && old.title !== r.title, oldTitle: old?.title, items, removed };
    }),
  );
  const removedRounds = $derived(before.filter((o) => !rows.some((x) => x.round.questions.some((q) => o.questions.some((oq) => oq.id === q.id)) || x.oldTitle === o.title)));
  const changes = $derived(rows.reduce((n, r) => n + r.items.filter((i) => i.status !== 'same').length + r.removed.length + (r.titleChanged ? 1 : 0), 0) + removedRounds.length);
</script>

<div class="backdrop" role="presentation">
  <div class="card dialog" role="dialog" aria-modal="true" aria-label={title}>
    <header>
      <h3>{title}</h3>
      <span class="muted">{changes} wijziging{changes === 1 ? '' : 'en'}</span>
    </header>
    {#each rows as row, i (i)}
      {#if rows.length > 1 || row.titleChanged}
        <h4>{row.round.title}{#if row.titleChanged}<small class="chg"> (was: {row.oldTitle})</small>{/if}</h4>
      {/if}
      <ul>
        {#each row.items as it, j (j)}
          <li class={it.status}>
            <span class="tag">{it.status === 'new' ? 'Nieuw' : it.status === 'changed' ? 'Gewijzigd' : '='}</span>
            <div>
              {#if it.status === 'changed' && it.prev}
                <div class="old">{summarize(it.prev)}</div>
                <div>{summarize(it.q)} <small class="chg">({changed(it.prev, it.q).join(', ')})</small></div>
              {:else}
                <div>{summarize(it.q)}</div>
              {/if}
              {#if it.status !== 'same'}
                {#each checkQuestion(it.q) as p (p)}<div class="warn"><Icon name="alert-triangle" size={13} /> {p}</div>{/each}
              {/if}
            </div>
          </li>
        {/each}
        {#each row.removed as q (q.id)}
          <li class="removed"><span class="tag">Weg</span><div class="old">{summarize(q)}</div></li>
        {/each}
      </ul>
    {/each}
    {#each removedRounds as r (r.title)}
      <p class="removed">Ronde weg: {r.title} ({r.questions.length} vragen)</p>
    {/each}
    <div class="row">
      <button type="button" disabled={!changes} onclick={onapply}>Toepassen</button>
      <button class="ghost" type="button" onclick={oncancel}>Weggooien</button>
      <span class="muted note">Toepassen zet het in de editor (nog niet opgeslagen; ↶ draait het terug).</span>
    </div>
  </div>
</div>

<style>
  .backdrop { position: fixed; inset: 0; background: rgba(34, 40, 46, 0.5); display: grid; place-items: center; z-index: 30; padding: 1rem; }
  .dialog { width: min(760px, 100%); max-height: 92vh; overflow: auto; display: grid; gap: 0.5rem; }
  header { display: flex; justify-content: space-between; align-items: baseline; }
  h3, h4 { margin: 0; }
  ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.3rem; }
  li { display: flex; gap: 0.6rem; align-items: flex-start; padding: 0.3rem; border-radius: var(--radius); }
  .tag { font-size: 0.75rem; font-weight: 700; min-width: 5.5em; padding-top: 0.1rem; }
  .new { background: #e7f6ec; }
  .new .tag { color: var(--green); }
  .changed { background: #fff6e0; }
  .changed .tag { color: var(--warn); }
  .removed { background: #fde7e8; }
  .removed .tag { color: var(--red); }
  .same { opacity: 0.55; }
  .old { text-decoration: line-through; color: #777; }
  .chg { color: var(--warn); }
  .warn { color: var(--warn); font-size: 0.8rem; }
  .row { display: flex; gap: 0.5rem; align-items: center; flex-wrap: wrap; }
  .note { font-size: 0.8rem; }
</style>
