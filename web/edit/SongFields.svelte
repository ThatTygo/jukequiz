<script lang="ts">
  import type { Song } from '../../shared/types.ts';
  import { fmtTime, parseTime, splitList } from './api.ts';
  import Icon from '../Icon.svelte';

  let {
    song = $bindable(),
    clip = true, // startmoment en lengte tonen
    onplay,
    onreplace,
    onremove,
  }: { song: Song; clip?: boolean; onplay?: () => void; onreplace?: () => void; onremove?: () => void } = $props();

  const setTime = (field: 'startMs' | 'durationMs', v: string, el: HTMLInputElement) => {
    const ms = field === 'startMs' ? parseTime(v) : Math.round(Number(v.replace(',', '.')) * 1000);
    if (ms === undefined || Number.isNaN(ms) || ms < 0) return void (el.value = field === 'startMs' ? fmtTime(song.startMs) : String(song.durationMs / 1000));
    song[field] = ms;
  };
</script>

<div class="song">
  {#if song.cover}<img class="cover" src={song.cover} alt="" width="56" height="56" />{/if}
  <div class="grid">
    <label class="wide">Titel <input bind:value={song.title} /></label>
    <label class="wide">Artiest(en) <input value={song.artists.join(', ')} onchange={(e) => (song.artists = splitList(e.currentTarget.value))} placeholder="komma's tussen artiesten" /></label>
    <label>Jaar <input type="number" min="1900" max="2100" bind:value={song.year} /></label>
    <label class="wide">Ook goed <input value={(song.alt ?? []).join(', ')} onchange={(e) => (song.alt = splitList(e.currentTarget.value))} placeholder="andere titels, met komma's" /></label>
    <label class="wide">Spotify <input bind:value={song.uri} placeholder="spotify:track:…" /></label>
    <label>YouTube-ID <input bind:value={song.youtubeId} placeholder="dQw4w9WgXcQ" /></label>
    {#if clip}
      <label>Start (m:ss) <input value={fmtTime(song.startMs)} onchange={(e) => setTime('startMs', e.currentTarget.value, e.currentTarget)} /></label>
      <label>Lengte (sec) <input value={song.durationMs / 1000} inputmode="decimal" onchange={(e) => setTime('durationMs', e.currentTarget.value, e.currentTarget)} /></label>
    {/if}
  </div>
  <div class="actions">
    {#if onplay}<button class="icon small" type="button" onclick={onplay} title="Fragment beluisteren" aria-label="Fragment beluisteren"><Icon name="player-play" /></button>{/if}
    {#if onreplace}<button class="icon small" type="button" onclick={onreplace} title="Ander nummer kiezen" aria-label="Ander nummer kiezen"><Icon name="search" /></button>{/if}
    {#if onremove}<button class="icon small" type="button" onclick={onremove} title="Nummer weghalen" aria-label="Nummer weghalen"><Icon name="trash" /></button>{/if}
  </div>
</div>

<style>
  .song { display: flex; gap: 0.7rem; align-items: flex-start; padding: 0.6rem 0; }
  .grid { flex: 1; display: grid; grid-template-columns: repeat(auto-fill, minmax(120px, 1fr)); gap: 0.4rem 0.6rem; }
  .wide { grid-column: span 2; }
  label { display: grid; gap: 0.2rem; font-size: 0.75rem; font-weight: 600; color: var(--muted); }
  label input { font-size: 0.95rem; padding: 0.35em 0.5em; color: var(--text); }
  .actions { display: grid; gap: 0.1rem; }
  @media (max-width: 600px) { .wide { grid-column: span 1; } .song { flex-wrap: wrap; } }
</style>
