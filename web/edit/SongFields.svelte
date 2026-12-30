<script lang="ts">
  import type { Song } from '../../shared/types.ts';
  import { getContext } from 'svelte';
  import { fmtTime, LOOKUP, parseTime, splitList, spotifyUri, type Lookup } from './api.ts';
  import Icon from '../Icon.svelte';

  let {
    song = $bindable(),
    clip = true, // startmoment en lengte tonen
    onplay,
    onreplace,
    onremove,
  }: { song: Song; clip?: boolean; onplay?: () => void; onreplace?: () => void; onremove?: () => void } = $props();

  // Andere Spotify-link: hoes en lengte van het nieuwe nummer ophalen (titel en artiest blijven zoals je ze typt).
  const lookup = getContext<Lookup | undefined>(LOOKUP);
  let note = $state('');
  let linked = $state<{ title: string; artists: string[] }>(); // wat de nieuwe link echt is
  const norm = (x: string) => x.toLowerCase().replace(/\s*[-(].*$/, '').replace(/[^\p{L}\p{N}]/gu, '');
  const mismatch = $derived(!!linked && !!song.title && !norm(song.title).startsWith(norm(linked.title).slice(0, 6)) && !norm(linked.title).startsWith(norm(song.title).slice(0, 6)));
  async function setUri(v: string, el: HTMLInputElement) {
    const uri = spotifyUri(v);
    el.value = uri;
    if (uri === (song.uri ?? '')) return;
    song.uri = uri || undefined;
    song.cover = undefined; // hoort bij het oude nummer
    song.trackMs = undefined;
    note = '';
    linked = undefined;
    if (!uri) return;
    if (!/^spotify:track:[A-Za-z0-9]{22}$/.test(uri)) return void (note = 'Geen Spotify-nummer herkend (plak de link van het nummer)');
    try {
      const t = await lookup?.(uri);
      if (!t) return void (note = 'Nummer niet gevonden op Spotify');
      if (song.uri !== uri) return; // intussen weer veranderd
      song.cover = t.cover;
      song.trackMs = t.trackMs;
      linked = { title: t.title, artists: t.artists };
    } catch (e) {
      note = `Hoes en lengte ophalen lukt niet: ${e instanceof Error ? e.message : e}`;
    }
  }
  function setYoutube(v: string) {
    const id = v.trim().match(/(?:youtu\.be\/|v=|shorts\/|embed\/)([\w-]{11})/)?.[1] ?? v.trim();
    if (id === (song.youtubeId ?? '')) return;
    song.youtubeId = id || undefined;
    if (!song.uri) song.cover = undefined; // hoes kwam van het oude nummer
  }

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
    <label class="wide">Spotify <input value={song.uri ?? ''} onchange={(e) => setUri(e.currentTarget.value, e.currentTarget)} placeholder="spotify:track:… of link" /></label>
    <label>YouTube-ID <input value={song.youtubeId ?? ''} onchange={(e) => setYoutube(e.currentTarget.value)} placeholder="dQw4w9WgXcQ" /></label>
    {#if note}<p class="note wide">{note}</p>
    {:else if mismatch && linked}<p class="note wide">Let op: deze link is “{linked.title} – {linked.artists.join(', ')}”. <button class="link" type="button" onclick={() => ((song.title = linked!.title), (song.artists = [...linked!.artists]))}>Titel en artiest overnemen</button></p>{/if}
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
  .note { margin: 0; font-size: 0.8rem; color: var(--warn); }
  .link { all: unset; cursor: pointer; text-decoration: underline; color: var(--accent); }
  @media (max-width: 600px) { .wide { grid-column: span 1; } .song { flex-wrap: wrap; } }
</style>
