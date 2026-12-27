<script lang="ts">
  /** Aftellen voor de open vraag. De server stuurt de resterende tijd mee; hier tellen we zelf verder. */
  let { timer, big = false }: { timer: { leftMs: number; totalMs: number; autoClose: boolean }; big?: boolean } = $props();

  let endAt = $state(0);
  let now = $state(performance.now());
  $effect(() => {
    endAt = performance.now() + timer.leftMs; // bij elke nieuwe stand van de server
  });
  $effect(() => {
    const t = setInterval(() => (now = performance.now()), 200);
    return () => clearInterval(t);
  });
  const left = $derived(Math.max(0, endAt - now));
  const secs = $derived(Math.ceil(left / 1000));
  const pct = $derived(Math.min(100, (left / timer.totalMs) * 100));
</script>

<div class={['cd', { big, low: secs <= 5, out: left <= 0 }]} role="timer" aria-live="off" aria-label={left > 0 ? `Nog ${secs} seconden` : 'Tijd is om'}>
  {#if left > 0}
    <span class="num">{secs}</span>
    <span class="bar"><span style="width:{pct}%"></span></span>
  {:else}
    <span class="num out-txt">{timer.autoClose ? 'Tijd is om — vraag sluit' : 'Tijd is om!'}</span>
  {/if}
</div>

<style>
  .cd { display: flex; align-items: center; gap: 0.6rem; width: 100%; }
  .num { font-weight: 700; font-variant-numeric: tabular-nums; min-width: 2ch; text-align: right; }
  .bar { flex: 1; height: 8px; border-radius: 999px; background: rgba(34, 40, 46, 0.12); overflow: hidden; }
  .bar span { display: block; height: 100%; background: var(--ink); border-radius: 999px; transition: width 0.2s linear; }
  .low .num { color: var(--accent); }
  .low .bar span { background: var(--accent); }
  .out-txt { color: var(--accent); text-align: left; }
  /* tv: groot, wit op rood */
  .big { font-size: 3.2rem; width: min(900px, 80vw); }
  .big .bar { height: 14px; background: color-mix(in srgb, var(--on-page) 30%, transparent); }
  .big .bar span { background: var(--on-page); }
  .big.low .num { color: var(--on-page); }
  .big.low .bar span { background: var(--on-page); animation: blink 0.5s steps(2) infinite; }
  .big .out-txt { color: var(--accent); background: #fff; padding: 0 0.5em; border-radius: var(--radius); font-size: 0.7em; }
  @keyframes blink { 50% { opacity: 0.35; } }
</style>
