<script lang="ts">
  import Icon from '../Icon.svelte';
  import type { Song } from '../../shared/types.ts';
  import type { Call } from './api.ts';
  import { parseTime, splitList } from './api.ts';

  type Lyrics = { ms: number; text: string }[];
  let {
    call,
    playlist,
    title,
    onpick,
    onclose,
  }: {
    call: Call;
    playlist: Song[]; // nummers uit de playlist die nog niet in de quiz zitten
    title: string;
    onpick: (song: Song, lyrics?: Lyrics) => void;
    onclose: () => void;
  } = $props();

  let tab = $state<'spotify' | 'playlist' | 'youtube'>('spotify');
  let query = $state('');
  let results = $state<Song[]>([]);
  let filter = $state('');
  let yt = $state({ link: '', title: '', artists: '', start: '0:00', duration: '20' });
  let busy = $state(false);
  let error = $state('');

  const shown = $derived(
    playlist.filter((s) => !filter || `${s.title} ${s.artists.join(' ')}`.toLowerCase().includes(filter.toLowerCase())).slice(0, 100),
  );

  async function search(e: Event) {
    e.preventDefault();
    if (!query.trim()) return;
    busy = true;
    error = '';
    try {
      results = await call<Song[]>('search', { query });
      if (!results.length) error = 'Niets gevonden';
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    } finally {
      busy = false;
    }
  }

  /** Aanvullen (jaar, startmoment, lyrics) en teruggeven. */
  async function pick(s: Song) {
    busy = true;
    error = '';
    try {
      const r = await call<{ song: Song; lyrics?: Lyrics }>('enrich', { song: s, withLyrics: true });
      onpick(r.song, r.lyrics);
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    } finally {
      busy = false;
    }
  }

  function pickYoutube(e: Event) {
    e.preventDefault();
    const id = yt.link.match(/(?:youtu\.be\/|v=|shorts\/|embed\/)([\w-]{11})/)?.[1] ?? (/^[\w-]{11}$/.test(yt.link.trim()) ? yt.link.trim() : '');
    if (!id) return void (error = 'Geen YouTube-link herkend');
    const fromLink = Number(yt.link.match(/[?&]t=(\d+)/)?.[1]);
    const startMs = fromLink ? fromLink * 1000 : (parseTime(yt.start) ?? 0);
    pick({ youtubeId: id, title: yt.title.trim(), artists: splitList(yt.artists), year: 0, startMs, durationMs: Math.round(Number(yt.duration) * 1000) || 20000 });
  }
</script>

<div class="backdrop" role="presentation" onclick={(e) => e.target === e.currentTarget && onclose()}>
  <div class="card dialog" role="dialog" aria-modal="true" aria-label={title}>
    <header>
      <h3>{title}</h3>
      <button class="icon" type="button" onclick={onclose} aria-label="Sluiten"><Icon name="x" size={20} /></button>
    </header>
    <div class="tabs">
      <button type="button" class={['small', { ghost: tab !== 'spotify' }]} onclick={() => (tab = 'spotify')}>Spotify zoeken</button>
      <button type="button" class={['small', { ghost: tab !== 'playlist' }]} onclick={() => (tab = 'playlist')}>Uit playlist ({playlist.length})</button>
      <button type="button" class={['small', { ghost: tab !== 'youtube' }]} onclick={() => (tab = 'youtube')}>YouTube-link</button>
    </div>

    {#if tab === 'spotify'}
      <form class="row" onsubmit={search}>
        <input bind:value={query} placeholder="Titel en/of artiest" aria-label="Zoeken op Spotify" />
        <button class="small" disabled={busy}>Zoek</button>
      </form>
      <ul class="results">
        {#each results as s (s.uri)}
          <li><button type="button" disabled={busy} onclick={() => pick(s)}>{#if s.cover}<img src={s.cover} alt="" width="36" height="36" />{/if}<span>{s.title} – {s.artists.join(', ')} <small>({s.year})</small></span></button></li>
        {/each}
      </ul>
    {:else if tab === 'playlist'}
      {#if playlist.length}
        <input bind:value={filter} placeholder="Filter" aria-label="Filter playlist" />
        <ul class="results">
          {#each shown as s (s.uri)}
            <li><button type="button" disabled={busy} onclick={() => pick(s)}>{#if s.cover}<img src={s.cover} alt="" width="36" height="36" />{/if}<span>{s.title} – {s.artists.join(', ')}</span></button></li>
          {/each}
        </ul>
      {:else}
        <p class="muted">Deze quiz heeft geen opgeslagen playlist (alleen quizzes die met de editor of na deze update gemaakt zijn), of alle nummers zitten er al in.</p>
      {/if}
    {:else}
      <form class="yt" onsubmit={pickYoutube}>
        <label class="wide">YouTube-link <input bind:value={yt.link} placeholder="https://youtu.be/…" /></label>
        <label class="wide">Titel <input bind:value={yt.title} required /></label>
        <label class="wide">Artiest(en) <input bind:value={yt.artists} required /></label>
        <label>Start (m:ss) <input bind:value={yt.start} /></label>
        <label>Lengte (sec) <input bind:value={yt.duration} inputmode="decimal" /></label>
        <button class="small" disabled={busy}>Gebruiken</button>
      </form>
    {/if}
    {#if busy}<p class="muted">Bezig (jaar en lyrics opzoeken)…</p>{/if}
    {#if error}<p class="wrong">{error}</p>{/if}
  </div>
</div>

<style>
  .backdrop { position: fixed; inset: 0; background: rgba(34, 40, 46, 0.5); display: grid; place-items: center; z-index: 20; padding: 1rem; }
  .dialog { width: min(640px, 100%); max-height: 90vh; overflow: auto; display: grid; gap: 0.6rem; }
  header { display: flex; justify-content: space-between; align-items: center; }
  h3 { margin: 0; }
  .tabs, .row { display: flex; gap: 0.4rem; flex-wrap: wrap; }
  .results { list-style: none; padding: 0; margin: 0; display: grid; gap: 0.25rem; }
  .results button { all: unset; cursor: pointer; display: flex; gap: 0.5rem; align-items: center; width: 100%; padding: 0.3rem; border-radius: var(--radius); color: var(--text); }
  .results button:hover { background: var(--accent-soft); }
  .results img { border-radius: var(--radius); }
  .yt { display: grid; grid-template-columns: 1fr 1fr; gap: 0.5rem; align-items: end; }
  .yt .wide { grid-column: span 2; }
  label { display: grid; gap: 0.2rem; font-size: 0.85rem; color: var(--muted); }
  label input { color: var(--text); }
</style>
