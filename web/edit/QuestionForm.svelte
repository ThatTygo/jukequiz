<script lang="ts">
  import type { Question, RebusPart, Song } from '../../shared/types.ts';
  import { decadeOptions, introClip, missingPuzzle } from '../../shared/quiz.ts';
  import SongFields from './SongFields.svelte';
  import { emptySong, splitList } from './api.ts';
  import Icon from '../Icon.svelte';

  let {
    q = $bindable(),
    onplay,
    onreplace,
    onaddsong,
    getLyrics,
  }: {
    q: Question;
    onplay?: (s: Song) => void;
    onreplace?: (i: number, which?: 'play') => void;
    onaddsong?: () => void;
    getLyrics?: (s: Song) => Promise<{ ms: number; text: string }[] | undefined>;
  } = $props();

  let lyricLines = $state<{ ms: number; text: string }[]>();
  let lyricsMsg = $state('');
  async function loadLyrics() {
    lyricsMsg = 'Lyrics ophalen…';
    lyricLines = await getLyrics!(q.songs[0]).catch(() => undefined);
    lyricsMsg = lyricLines?.length ? '' : 'Geen gesynchroniseerde lyrics gevonden voor dit nummer.';
  }
  /** Zelfde als bij het maken: muziek start 15 sec vóór de zin en stopt vlak ervoor. */
  function pickLine(l: { ms: number; text: string }) {
    const start = Math.max(0, l.ms - 15000);
    q.answer = l.text;
    q.songs[0].startMs = start;
    q.songs[0].durationMs = Math.max(1000, l.ms - start - 300);
    lyricLines = undefined;
  }
  /** Intro: eindpunt opnieuw uit de lyrics halen (tot de eerste gezongen regel). */
  async function introFromLyrics() {
    lyricsMsg = 'Lyrics ophalen…';
    const c = introClip(await getLyrics!(q.songs[0]).catch(() => undefined), q.songs[0]);
    if (!c) return void (lyricsMsg = 'Geen gesynchroniseerde lyrics gevonden: stel het eindpunt zelf in.');
    q.songs[0].startMs = 0;
    q.songs[0].durationMs = c.durationMs;
    lyricsMsg = c.early ? 'Er wordt meteen gezongen: luister even of het eindpunt goed is.' : '';
  }
  const mmss = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, '0')}`;

  const multi = $derived(q.type === 'year_order' || q.type === 'medley');
  const move = <T,>(a: T[], i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= a.length) return;
    [a[i], a[j]] = [a[j], a[i]];
  };
  const isText = (p: RebusPart): p is string => typeof p === 'string';
</script>

<div class="form">
  {#if q.type === 'parody'}
    <h4>Wat er klinkt (de parodie)</h4>
    {#if q.play}
      <SongFields bind:song={q.play} onplay={onplay && (() => onplay(q.play!))} onreplace={onreplace && (() => onreplace(0, 'play'))} />
    {:else}
      <button class="small ghost" type="button" onclick={() => (q.play = emptySong())}><Icon name="plus" size={16} /> Parodie toevoegen</button>
    {/if}
    <h4>Het origineel (het antwoord)</h4>
  {/if}

  {#if multi}
    <h4>{q.type === 'medley' ? 'Nummers in de medley' : 'Nummers (worden op volgorde van jaar gezet)'}</h4>
    {#each q.songs as _, i (i)}
      <div class="row-song">
        <div class="order">
          <button class="icon small" type="button" disabled={i === 0} onclick={() => move(q.songs, i, -1)} aria-label="Omhoog"><Icon name="chevron-up" size={16} /></button>
          <button class="icon small" type="button" disabled={i === q.songs.length - 1} onclick={() => move(q.songs, i, 1)} aria-label="Omlaag"><Icon name="chevron-down" size={16} /></button>
        </div>
        <SongFields bind:song={q.songs[i]} onplay={onplay && (() => onplay(q.songs[i]))} onreplace={onreplace && (() => onreplace(i))} onremove={() => q.songs.splice(i, 1)} />
      </div>
    {/each}
    {#if onaddsong}<button class="small ghost" type="button" onclick={onaddsong}><Icon name="plus" size={16} /> Nummer toevoegen</button>{/if}
    {#if q.type === 'medley'}
      <p class="muted note">
        {q.mix ? (q.mix.file ? 'Echte mix (bestand).' : 'Echte mix, live gemixt op de tv.') : 'Nog geen mix: de nummers spelen na elkaar via Spotify.'}
        De mix gebruikt de fragmenten van Deezer; het startmoment hieronder geldt alleen zonder mix. Na opslaan wordt de mix opnieuw gemaakt als de nummers veranderd zijn.
      </p>
    {/if}
  {:else if q.songs[0]}
    <SongFields bind:song={q.songs[0]} onplay={onplay && (() => onplay(q.songs[0]))} onreplace={onreplace && (() => onreplace(0))} />
  {:else if onaddsong}
    <button class="small ghost" type="button" onclick={onaddsong}><Icon name="plus" size={16} /> Nummer kiezen</button>
  {/if}

  {#if q.type === 'year_decade'}
    <label>Decennium-opties
      <span class="row">
        <input value={(q.options ?? []).join(', ')} onchange={(e) => (q.options = splitList(e.currentTarget.value).map(Number).filter((n) => n > 1000))} />
        <button class="small ghost" type="button" onclick={() => (q.options = decadeOptions(q.songs[0]?.year ?? 1980))}>Opnieuw</button>
      </span>
    </label>
  {/if}

  {#if q.type === 'lyrics_finish'}
    <label>De zin die spelers moeten aanvullen <input bind:value={q.answer} /></label>
    <p class="muted note">De muziek stopt aan het eind van het fragment, vlak vóór deze zin.</p>
    {#if getLyrics && q.songs[0]}
      <div class="row"><button class="small ghost" type="button" onclick={loadLyrics}>Kies zin uit lyrics</button>{#if lyricsMsg}<span class="muted note">{lyricsMsg}</span>{/if}</div>
      {#if lyricLines?.length}
        <ul class="lyrics">
          {#each lyricLines as l, i (i)}
            <li><button type="button" disabled={l.ms < 5000} onclick={() => pickLine(l)}><small>{mmss(l.ms)}</small> {l.text}</button></li>
          {/each}
        </ul>
      {/if}
    {/if}
  {/if}

  {#if q.type === 'intro' && q.songs[0]}
    <p class="muted note">Het fragment loopt vanaf 0:00 tot de zang begint. Pas zo nodig de lengte aan (luister met ▶).</p>
    {#if getLyrics}<div class="row"><button class="small ghost" type="button" onclick={introFromLyrics}>Eindpunt uit lyrics</button>{#if lyricsMsg}<span class="muted note">{lyricsMsg}</span>{/if}</div>{/if}
  {/if}

  {#if q.type === 'translated'}
    <label>Soort
      <select bind:value={q.variant}>
        <option value="literal">Letterlijk vertaald</option>
        <option value="chain">Google Translate-keten</option>
      </select>
    </label>
    <label>Vertaalde regels (één per regel)
      <textarea rows="5" value={(q.lines ?? []).join('\n')} oninput={(e) => (q.lines = e.currentTarget.value.split('\n'))}></textarea>
    </label>
  {/if}

  {#if q.type === 'rebus'}
    <label>Soort
      <select bind:value={q.variant}>
        <option value="emoji">Emoji</option>
        <option value="classic">Klassieke rebus</option>
        <option value="missing">Letters (anagram of klinkers weg)</option>
      </select>
    </label>
    <div class="parts">
      {#each q.puzzle ?? [] as part, i (i)}
        <span class="part">
          {#if isText(part)}
            <input class="txt" value={part} oninput={(e) => (q.puzzle![i] = e.currentTarget.value)} aria-label="Tekst" />
          {:else}
            <input class="emo" bind:value={part.emoji} aria-label="Emoji" />
            <input class="minus" value={part.minus ?? ''} placeholder="−" oninput={(e) => (part.minus = e.currentTarget.value || undefined)} aria-label="Letters eraf" title="Letters eraf" />
          {/if}
          <button class="icon small" type="button" onclick={() => q.puzzle!.splice(i, 1)} aria-label="Onderdeel weghalen"><Icon name="x" size={14} /></button>
        </span>
      {/each}
    </div>
    <div class="row">
      <button class="small ghost" type="button" onclick={() => (q.puzzle ??= []).push('')}><Icon name="plus" size={16} /> Tekst</button>
      <button class="small ghost" type="button" onclick={() => (q.puzzle ??= []).push({ emoji: '' })}><Icon name="plus" size={16} /> Emoji</button>
      <button class="small ghost" type="button" onclick={() => ((q.variant = 'missing'), (q.puzzle = missingPuzzle(q.songs[0]?.title ?? '', false)))}>Maak anagram</button>
      <button class="small ghost" type="button" onclick={() => ((q.variant = 'missing'), (q.puzzle = missingPuzzle(q.songs[0]?.title ?? '', true)))}>Klinkers weg</button>
    </div>
  {/if}
</div>

<style>
  .form { display: grid; gap: 0.5rem; }
  h4 { margin: 0.4rem 0 0; font-size: 0.72rem; font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; color: var(--muted); }
  label { display: grid; gap: 0.2rem; font-size: 0.85rem; color: var(--muted); }
  label input, label select, textarea { color: var(--text); }
  textarea { font: inherit; width: 100%; border: 1px solid var(--line); border-radius: var(--radius); padding: 0.5em; }
  .row { display: flex; gap: 0.4rem; flex-wrap: wrap; align-items: center; }
  .row-song { display: flex; gap: 0.4rem; }
  .order { display: grid; align-content: start; gap: 0.2rem; padding-top: 0.6rem; }
  .note { font-size: 0.8rem; margin: 0; }
  .lyrics { list-style: none; margin: 0; padding: 0; max-height: 260px; overflow: auto; border: 1px solid var(--line); border-radius: var(--radius); }
  .lyrics button { all: unset; cursor: pointer; display: block; width: 100%; padding: 0.2rem 0.5rem; color: var(--text); }
  .lyrics button:hover { background: var(--accent-soft); }
  .lyrics button:disabled { opacity: 0.4; cursor: default; }
  .lyrics small { color: #888; margin-right: 0.4rem; }
  .parts { display: flex; flex-wrap: wrap; gap: 0.4rem; }
  .part { display: inline-flex; gap: 0.2rem; align-items: center; border: 1px solid var(--line); padding: 0.2rem; border-radius: var(--radius); }
  .part input { width: auto; padding: 0.3em; }
  .txt { min-width: 8em; }
  .emo { width: 3.5em !important; font-size: 1.3rem; text-align: center; }
  .minus { width: 3em !important; }
</style>
