<script lang="ts">
  import type { CardEvent } from '../shared/types.ts';

  /** Grote kaart over het scherm (tv en telefoon), verdwijnt na een paar seconden of bij tikken. */
  let { ev, big = false, onclose }: { ev: CardEvent; big?: boolean; onclose: () => void } = $props();
  $effect(() => {
    ev;
    const t = setTimeout(onclose, big ? 6000 : 8000);
    return () => clearTimeout(t);
  });
</script>

<div class={['show', { big }]} role="alertdialog" aria-label={ev.kind === 'red' ? 'Rode kaart' : 'Gele kaart'} onclick={onclose} onkeydown={(e) => e.key === 'Escape' && onclose()} tabindex="-1">
  {#key ev}
    <div class="box">
      <span class={['flag', ev.kind]}></span>
      <div class="txt">
        <p class="kind">{ev.kind === 'red' ? 'Rode kaart!' : 'Gele kaart'}</p>
        <p class="name">{ev.name}</p>
        {#if ev.reason}<p class="reason">“{ev.reason}”</p>{/if}
        <p class="sub">{ev.kind === 'red' ? `−${ev.penalty} punten` : 'Waarschuwing: nog één en het is rood'}</p>
      </div>
    </div>
  {/key}
</div>

<style>
  .show { position: fixed; inset: 0; z-index: 50; display: grid; place-items: center; background: rgba(20, 22, 25, 0.72); padding: 1rem; cursor: pointer; animation: fade 0.25s ease-out both; }
  .box { display: flex; align-items: center; gap: 1.2rem; background: #fff; color: var(--text); border-radius: 14px; padding: 1.2rem 1.6rem; max-width: 92vw; box-shadow: 0 20px 60px rgba(0, 0, 0, 0.4); }
  .flag { flex: none; width: 70px; height: 96px; border-radius: 8px; box-shadow: 0 6px 16px rgba(0, 0, 0, 0.35); animation: flip 0.7s cubic-bezier(0.2, 1.4, 0.4, 1) both; }
  .flag.yellow { background: #f6c400; }
  .flag.red { background: #d2161b; }
  .txt p { margin: 0; }
  .kind { font-weight: 700; font-size: 1.1rem; text-transform: uppercase; letter-spacing: 0.06em; color: #8a6d00; }
  .flag.red + .txt .kind { color: var(--red); }
  .name { font-size: 1.8rem; font-weight: 700; line-height: 1.15; }
  .reason { font-style: italic; color: #555; margin-top: 0.15rem !important; }
  .sub { color: var(--muted); margin-top: 0.35rem !important; }
  /* tv: groot */
  .big .box { gap: 3vw; padding: 3vh 4vw; border-radius: 24px; }
  .big .flag { width: 18vh; height: 25vh; border-radius: 1.6vh; }
  .big .kind { font-size: 3.5vh; }
  .big .name { font-size: 9vh; }
  .big .reason { font-size: 4vh; }
  .big .sub { font-size: 3.5vh; }
  @keyframes fade { from { opacity: 0; } }
  @keyframes flip { from { transform: rotate(-35deg) scale(0.3); opacity: 0; } to { transform: rotate(8deg) scale(1); opacity: 1; } }
</style>
