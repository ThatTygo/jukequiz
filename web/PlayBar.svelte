<script lang="ts">
  import type { PlayCommand, PlayerPos } from '../shared/types.ts';
  import Icon from './Icon.svelte';

  /** Afspeelbalk: wat de tv speelt (of het standaardfragment), met het fragment gemarkeerd. Klik = vanaf daar spelen. */
  let { pos, audio, onseek, onpause }: { pos: PlayerPos | null; audio?: PlayCommand; onseek: (ms: number) => void; onpause: () => void } = $props();

  const mixTotal = (c: PlayCommand) => (c.mix ? (c.mix.starts.at(-1) ?? 0) + c.mix.segMs : 0);

  // Wat de tv meldt hoort bij deze vraag? Dan dat; anders het standaardfragment (nog niets gespeeld).
  const info = $derived.by(() => {
    if (pos && audio && pos.qid === audio.qid) return pos;
    if (!audio) return null;
    if (audio.mix) return { qid: audio.qid, title: 'Medley-mix', positionMs: 0, durationMs: mixTotal(audio), playing: false, fragStart: 0, fragEnd: mixTotal(audio), seekable: !!audio.mix.file } satisfies PlayerPos;
    const s = audio.segments[0];
    if (!s) return null;
    return { qid: audio.qid, title: `${s.title} – ${s.artists[0] ?? ''}`, positionMs: s.startMs, durationMs: s.trackMs ?? 0, playing: false, fragStart: s.startMs, fragEnd: s.startMs + s.durationMs, seekable: true } satisfies PlayerPos;
  });
  // Lengte onbekend (oude quiz, nog niet gespeeld): fragment + een minuut ruimte.
  const total = $derived(info ? Math.max(info.durationMs || 0, info.fragEnd + (info.durationMs ? 0 : 60_000), 1) : 1);

  // Tussen de meldingen (elke ½ sec) de positie zelf laten doorlopen, voor een vloeiende balk.
  let receivedAt = $state(performance.now());
  let tick = $state(0);
  $effect(() => {
    info?.positionMs;
    receivedAt = performance.now();
  });
  $effect(() => {
    if (!info?.playing) return;
    const t = setInterval(() => (tick = performance.now()), 200);
    return () => clearInterval(t);
  });
  const shown = $derived(info ? Math.min(total, info.positionMs + (info.playing ? Math.max(0, tick - receivedAt) : 0)) : 0);

  const pct = (ms: number) => `${Math.max(0, Math.min(100, (ms / total) * 100))}%`;
  const fmt = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, '0')}`;

  let hoverMs = $state<number>();
  const msAt = (e: MouseEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return Math.round(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * total);
  };
  function key(e: KeyboardEvent) {
    const step = e.shiftKey ? 15_000 : 5_000;
    if (e.key === 'ArrowRight') onseek(Math.min(total, shown + step));
    else if (e.key === 'ArrowLeft') onseek(Math.max(0, shown - step));
    else if (e.key === 'Home') onseek(info!.fragStart);
    else if (e.key === ' ' || e.key === 'Enter') info!.playing ? onpause() : onseek(shown);
    else return;
    e.preventDefault();
  }
</script>

{#if info}
  <div class="pb">
    <div class="top">
      <button class="icon" type="button" onclick={() => (info.playing ? onpause() : onseek(shown))} aria-label={info.playing ? 'Pauze' : 'Spelen vanaf hier'} title={info.playing ? 'Pauze' : 'Spelen vanaf hier (speelt door)'}>
        <Icon name={info.playing ? 'player-pause' : 'player-play'} size={22} />
      </button>
      <div class="what">
        <b>{info.title}</b>
        <small class="muted">Standaardfragment {fmt(info.fragStart)}–{fmt(info.fragEnd)}</small>
      </div>
      <span class="time">{fmt(shown)} / {info.durationMs ? fmt(total) : '?'}</span>
    </div>
    <div
      class={['track', { off: !info.seekable }]}
      role="slider"
      tabindex={info.seekable ? 0 : -1}
      aria-label="Afspeelpositie (klik om vanaf daar te spelen)"
      aria-valuemin={0}
      aria-valuemax={Math.round(total / 1000)}
      aria-valuenow={Math.round(shown / 1000)}
      aria-valuetext={fmt(shown)}
      onclick={(e) => info.seekable && onseek(msAt(e))}
      onmousemove={(e) => (hoverMs = msAt(e))}
      onmouseleave={() => (hoverMs = undefined)}
      onkeydown={(e) => info.seekable && key(e)}
    >
      <span class="frag" style="left:{pct(info.fragStart)};width:calc({pct(info.fragEnd)} - {pct(info.fragStart)})" title="Standaardfragment"></span>
      <span class="done" style="width:{pct(shown)}"></span>
      <span class="head" style="left:{pct(shown)}"></span>
      {#if hoverMs !== undefined && info.seekable}<span class="hover" style="left:{pct(hoverMs)}">{fmt(hoverMs)}</span>{/if}
    </div>
    <small class="muted hint">
      {#if info.seekable}Klik op de balk om vanaf dat punt te spelen; de muziek speelt dan door tot je pauzeert. Het rode stuk is het standaardfragment.
      {:else}Live gemixte medley: niet te verschuiven, alleen pauzeren of opnieuw starten.{/if}
    </small>
  </div>
{/if}

<style>
  .pb { display: grid; gap: 0.45rem; padding-top: 0.6rem; border-top: 1px solid var(--line-soft); }
  .top { display: flex; align-items: center; gap: 0.6rem; }
  .what { flex: 1; min-width: 0; display: grid; }
  .what b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .time { font-weight: 600; font-size: 0.9rem; white-space: nowrap; }
  .track { position: relative; height: 14px; border-radius: 999px; background: #e9e5e0; cursor: pointer; margin: 0.6rem 0 0.2rem; }
  .track.off { cursor: default; opacity: 0.6; }
  .track:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
  .frag { position: absolute; top: 0; bottom: 0; background: color-mix(in srgb, var(--accent) 28%, transparent); border-radius: 999px; }
  .done { position: absolute; left: 0; top: 0; bottom: 0; background: rgba(34, 40, 46, 0.18); border-radius: 999px; pointer-events: none; }
  .head { position: absolute; top: 50%; width: 16px; height: 16px; margin: -8px 0 0 -8px; border-radius: 50%; background: var(--accent); box-shadow: 0 0 0 3px #fff, 0 1px 3px rgba(0, 0, 0, 0.3); pointer-events: none; }
  .hover { position: absolute; bottom: 170%; transform: translateX(-50%); background: var(--ink); color: #fff; font-size: 0.75rem; padding: 0.1em 0.45em; border-radius: 4px; pointer-events: none; white-space: nowrap; }
  .hint { font-size: 0.78rem; }
</style>
