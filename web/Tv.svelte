<script lang="ts">
  import type { PlayCommand, Song } from '../shared/types.ts';
  import { connect } from './socket.svelte.ts';
  import { prompt, roundInfo } from './format.ts';
  import * as spotify from './spotify.ts';
  import { youtubePlayer } from './youtube.ts';
  import { forgetKey, hostKey, rememberKey } from './key.ts';
  import Puzzle from './questions/Puzzle.svelte';
  import Reveal from './questions/Reveal.svelte';

  const { socket, store } = connect({ role: 'tv', key: hostKey });
  let ready = $state(false);
  let error = $state('');
  let label = $state<string | undefined>();
  let youtube = $state<Song | undefined>();
  let sdkReady = $state(false);
  spotify.loadSdk().then(() => (sdkReady = true));

  // Extern scherm: koppelcode tonen tot de host hem intypt, daarna de sleutel onthouden.
  let pairCode = $state('');
  socket.on('pair', (code: string) => ((pairCode = code), forgetKey()));
  socket.on('paired', (key: string) => {
    rememberKey(key);
    location.replace('/#/tv');
    location.reload();
  });

  async function start() {
    try {
      await spotify.startPlayer();
      ready = true;
      error = '';
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
  }

  let ended = $state(false); // fragment is klaar: duidelijk tonen op tv
  socket.on('play', (cmd: PlayCommand) =>
    spotify
      .play(cmd, (l, yt) => ((label = l), (youtube = yt), (ended = l === undefined), socket.emit('tvplaying', l !== undefined)), (m) => socket.emit('tvlog', m))
      .catch((e) => (error = String(e))),
  );
  socket.on('pause', () => ((youtube = undefined), (label = undefined), (ended = true), socket.emit('tvplaying', false), spotify.pause()));
  socket.on('resume', () => ((label = ''), (ended = false), socket.emit('tvplaying', true), spotify.resume()));

  const v = $derived(store.view);
  let shownKey = ''; // bewust niet reactief
  $effect(() => {
    const k = `${v?.round}.${v?.q}`;
    if (k !== shownKey) (shownKey = k), (ended = false); // alleen bij een echt nieuwe vraag de melding weg
  });
  const ranked = $derived(v ? [...v.players].sort((a, b) => b.score - a.score) : []);
  const host = $derived(v?.lanUrl?.replace(/^http:\/\//, ''));
  const gained = (id: string) => (v?.results?.[id] ?? []).reduce((s, p) => s + p.points, 0);
</script>

{#snippet yt(song: Song)}
  {#key song}
    <div {@attach youtubePlayer(song, (code) => (error = `YouTube-video niet afspeelbaar (fout ${code}). Host: sla deze vraag over.`))}></div>
  {/key}
{/snippet}

<main>
  {#if pairCode && !store.fatal}
    <div class="center">
      <h1>🎵 Muziekquiz</h1>
      <p class="join">Koppelcode</p>
      <p class="pair">{pairCode}</p>
      <p class="join">Typ deze code in het host-paneel bij <b>Tv-scherm</b>.</p>
    </div>
  {:else if !ready}
    <div class="center">
      <h1>🎵 Muziekquiz</h1>
      {#if store.fatal}<p class="card wrong">{store.fatal}.</p>{/if}
      {#if location.hostname !== '127.0.0.1' && !hostKey}
        <p class="card wrong">Open dit tv-scherm op <b>http://127.0.0.1:{location.port}/#/tv</b> (nodig voor Spotify).</p>
      {/if}
      <button class="huge" disabled={!sdkReady} onclick={start}>{sdkReady ? 'Start tv-scherm' : 'Spotify laden…'}</button>
      <button class="ghost" onclick={() => (ready = true)}>Zonder Spotify verder (geen geluid)</button>
      {#if error}
        <p class="card wrong">{error}</p>
        <p><a href="/auth/login?key={hostKey}">Inloggen bij Spotify</a> (Premium nodig). Gebruik Chrome, Firefox of Edge: Spotify werkt niet in elke browser.</p>
      {/if}
    </div>
  {:else if v}
    {#if error}<p class="toast wrong" onclick={() => (error = '')} role="presentation">{error}</p>{/if}

    {#if v.phase === 'lobby'}
      <div class="center">
        <h1 class="pop">{v.quizTitle || 'Muziekquiz'}</h1>
        <p class="join">Ga naar <b>{host}</b> en kies <b>Spelen</b></p>
        <p class="join">Code: <b class="code">{v.code}</b></p>
        <div class="chips big-chips">
          {#each v.players as p (p.id)}<span class={['chip pop', { off: !p.connected }]}>{p.name}</span>{/each}
        </div>
      </div>
    {:else if v.phase === 'intro'}
      <div class="center">
        <p class="kicker">Ronde {v.round + 1} van {v.roundCount}</p>
        <h1 class="pop">{v.roundTitle}</h1>
        {#if v.roundType}<p class="info fadeup">{roundInfo[v.roundType]}</p>{/if}
      </div>
    {:else if v.question && (v.phase === 'open' || v.phase === 'closed')}
      <div class="center">
        <p class="kicker">Ronde {v.round + 1} · Vraag {v.q + 1}/{v.questionCount}</p>
        <h1>{prompt[v.question.type]}</h1>
        <div class="stage">
          {#if youtube}
            {@render yt(youtube)}
          {:else}
            <Puzzle q={v.question} {label} />
          {/if}
        </div>
        {#if ended && label === undefined}<p class="ended pop">⏹ Muziek afgelopen</p>{/if}
        {#if v.phase === 'closed'}<p class="kicker pop">Antwoorden zijn binnen!</p>{/if}
        <div class="chips answered">
          {#each v.players as p (p.id)}<span class={['chip', { done: p.answered, off: !p.connected }]}>{p.answered ? '✓ ' : ''}{p.name}</span>{/each}
        </div>
      </div>
    {:else if v.question && v.phase === 'reveal'}
      <div class="center">
        <p class="kicker">Het antwoord</p>
        {#if v.question.type === 'rebus'}<div class="reveal-puzzle"><Puzzle q={v.question} /></div>{/if}
        {#if youtube}{@render yt(youtube)}{/if}
        <Reveal q={v.question} big />
        <div class="chips answered">
          {#each ranked as p (p.id)}
            {const g = $derived(gained(p.id))}
            <span class={['chip pop', { done: g > 0 }]}>{p.name} {g > 0 ? `+${g}` : ''}</span>
          {/each}
        </div>
      </div>
    {:else if v.phase === 'scores' || v.phase === 'end'}
      <div class="center">
        <h1 class="pop">{v.phase === 'end' ? '🏆 Eindstand' : 'Tussenstand'}</h1>
        <ol class="board">
          {#each ranked as p, i (p.id)}
            <li class={['fadeup', { winner: v.phase === 'end' && i === 0 }]} style="animation-delay:{(ranked.length - i) * 0.25}s">
              <span>{i + 1}. {p.name}</span>
              <span class="bar" style="width:{ranked[0].score ? (p.score / ranked[0].score) * 100 : 0}%"></span>
              <b>{p.score}</b>
            </li>
          {/each}
        </ol>
      </div>
    {/if}
  {/if}
</main>

<style>
  .pair { font-size: 9rem; font-weight: 700; letter-spacing: 0.2em; margin: 0; }
  main { min-height: 100vh; display: grid; place-items: center; padding: 3vh 4vw; font-size: 1.6rem; }
  .center { text-align: center; width: 100%; display: grid; gap: 1.5rem; justify-items: center; }
  h1 { font-size: 4.5rem; margin: 0; font-weight: 700; line-height: 1.05; }
  a { color: #fff; }
  .kicker { color: #fff; background: var(--ink); padding: 0.2em 0.8em; border-radius: var(--radius); text-transform: uppercase; letter-spacing: 0.1em; font-weight: 600; margin: 0; }
  .info { font-size: 2rem; max-width: 50ch; }
  .join { font-size: 2.4rem; margin: 0; }
  .code { color: var(--accent); background: #fff; padding: 0 0.3em; border-radius: var(--radius); letter-spacing: 0.2em; font-size: 1.4em; }
  .big-chips { font-size: 1.8rem; justify-content: center; }
  .answered { justify-content: center; font-size: 1.3rem; }
  .reveal-puzzle :global(.rebus) { font-size: 3.5rem; }
  .reveal-puzzle :global(.rebus.missing) { font-size: 2.8rem; }
  .stage { min-height: 30vh; display: grid; place-items: center; width: 100%; }
  .huge { font-size: 2rem; padding: 1rem 2.5rem; background: #fff; color: var(--accent); }
  .ended { margin: 0; font-size: 2rem; font-weight: 700; color: var(--accent); background: #fff; border-radius: var(--radius); padding: 0.3em 1.2em; }
  .toast { position: fixed; top: 1rem; right: 1rem; background: var(--accent-soft); color: var(--red); padding: 0.6rem 1rem; border-radius: var(--radius); font-size: 1rem; max-width: 40ch; cursor: pointer; }
  .board { list-style: none; padding: 0; width: min(900px, 90vw); display: grid; gap: 0.6rem; }
  .board li { position: relative; display: flex; justify-content: space-between; background: var(--card); color: var(--text); border-radius: var(--radius); padding: 0.7rem 1.2rem; overflow: hidden; font-size: 2rem; }
  .board li > *:not(.bar) { position: relative; z-index: 1; }
  .board .bar { position: absolute; left: 0; top: 0; bottom: 0; background: var(--accent-soft); }
  .board .winner { outline: 4px solid var(--ink); }
</style>
