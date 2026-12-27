<script lang="ts">
  import type { Question } from '../../shared/types.ts';
  import { letter } from '../format.ts';

  let { q, label, small = false }: { q: Question; label?: string; small?: boolean } = $props(); // small: telefoon
</script>

{#if q.type === 'rebus'}
  <div class={['rebus', { missing: q.variant === 'missing', small }]}>
    {#each q.puzzle ?? [] as part, i (i)}
      {#if typeof part === 'string'}
        <span class="txt pop" style="animation-delay:{i * 0.15}s">{part}</span>
      {:else}
        <span class="pic pop" style="animation-delay:{i * 0.15}s">
          {part.emoji}{#if part.minus}<small>−{part.minus}</small>{/if}
        </span>
      {/if}
    {/each}
  </div>
{:else if q.type === 'translated'}
  <div class="lines">
    {#each q.lines ?? [] as line, i (i)}
      <p class="fadeup" style="animation-delay:{i * 3}s">“{line}”</p>
    {/each}
  </div>
{:else if q.type === 'year_decade'}
  <div class="opts">
    {#each q.options ?? [] as d (d)}<span class="chip">{d}s</span>{/each}
  </div>
{:else if q.type === 'year_order' || q.type === 'medley'}
  <div class="opts">
    {#each q.songs as _, i (i)}
      {const l = $derived(q.type === 'medley' ? `${i + 1}` : letter(i))}
      <span class={['slot', { active: label === l }]}>{l}</span>
    {/each}
  </div>
{:else if label !== undefined}
  <div class="eq"><span></span><span></span><span></span><span></span><span></span></div>
{/if}

<style>
  .rebus { display: flex; flex-wrap: wrap; gap: 1.5rem; justify-content: center; align-items: center; font-size: 6rem; background: var(--bg); color: var(--text); border-radius: var(--radius); padding: 0.4em 0.8em; box-shadow: 0 0 0 1px var(--page-card-border); }
  .rebus.missing { font-size: 4.5rem; font-weight: 700; letter-spacing: 0.08em; }
  .pic { position: relative; }
  .pic small { position: absolute; right: -0.6em; top: -0.3em; font-size: 0.4em; color: var(--accent); font-weight: 700; }
  .txt { font-weight: 700; color: var(--accent); overflow-wrap: anywhere; text-align: center; }
  /* telefoon: compact, lange anagrammen lopen door op de volgende regel */
  .rebus.small { font-size: 2.6rem; gap: 0.5rem 0.8rem; padding: 0.4em 0.5em; border: 1px solid var(--line); }
  .rebus.small.missing { font-size: 1.6rem; letter-spacing: 0.06em; }
  .lines p { font-size: 2.6rem; margin: 0.4em 0; font-style: italic; }
  .opts { display: flex; gap: 1.2rem; justify-content: center; font-size: 2.5rem; }
  .slot {
    width: 5rem; height: 5rem; display: grid; place-items: center; border-radius: var(--radius);
    background: var(--card); color: var(--text); border: 2px solid var(--line); font-weight: 700; transition: 0.2s;
  }
  .slot.active { background: var(--ink); border-color: #fff; color: #fff; transform: scale(1.15); }
</style>
