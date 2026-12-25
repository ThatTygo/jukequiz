<script lang="ts">
  /** Kaartjes achter een naam: rode (elke 2 gele) en een losse gele. */
  let { count }: { count: number } = $props();
  const reds = $derived(Math.floor(count / 2));
  const label = $derived([reds && `${reds} rode kaart${reds > 1 ? 'en' : ''}`, count % 2 && 'gele kaart'].filter(Boolean).join(' en '));
</script>

{#if count}
  <span class="cards" title={label} aria-label={label}>
    {#if reds}<span class="pc red"></span>{#if reds > 1}<small>×{reds}</small>{/if}{/if}
    {#if count % 2}<span class="pc yellow"></span>{/if}
  </span>
{/if}

<style>
  .cards { display: inline-flex; align-items: center; gap: 0.15em; margin-left: 0.3em; vertical-align: -0.1em; }
  .pc { display: inline-block; width: 0.62em; height: 0.85em; border-radius: 0.1em; transform: rotate(8deg); box-shadow: 0 1px 2px rgba(0, 0, 0, 0.3); }
  .yellow { background: #f6c400; }
  .red { background: #d2161b; outline: 1px solid rgba(255, 255, 255, 0.8); }
  small { font-size: 0.7em; font-weight: 700; }
</style>
