<script lang="ts">
  import type { PlayCommand, Song } from '../shared/types.ts';
  import { connect } from './socket.svelte.ts';
  import { prompt, roundInfo } from './format.ts';
  import * as spotify from './spotify.ts';
  import Puzzle from './questions/Puzzle.svelte';
  import Reveal from './questions/Reveal.svelte';

  const { socket, store } = connect({ role: 'tv' });
  let ready = $state(false);
  let error = $state('');
  let label = $state<string | undefined>();
  let youtube = $state<Song | undefined>();
  let sdkReady = $state(false);
  spotify.loadSdk().then(() => (sdkReady = true));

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
      .play(cmd, (l, yt) => ((label = l), (youtube = yt), (ended = l === undefined)), (m) => socket.emit('tvlog', m))
      .catch((e) => (error = String(e))),
  );
  socket.on('pause', () => ((youtube = undefined), (label = undefined), (ended = true), spotify.pause()));
  socket.on('resume', () => ((label = ''), (ended = false), spotify.resume()));

  // YouTube meldt via postMessage als een video niet ingesloten mag worden.
  window.addEventListener('message', (e) => {
    if (!/youtube/.test(e.origin)) return;
    try {
      if (JSON.parse(e.data).event === 'onError') error = 'YouTube-video niet afspeelbaar (mag niet ingesloten worden). Host: sla deze vraag over.';
    } catch {}
  });

  const v = $derived(store.view);
  $effect(() => {
    v?.round, v?.q; // nieuwe vraag: melding weg
    ended = false;
  });
  const ranked = $derived(v ? [...v.players].sort((a, b) => b.score - a.score) : []);
  const host = $derived(v?.lanUrl?.replace(/^http:\/\//, ''));
  const gained = (id: string) => (v?.results?.[id] ?? []).reduce((s, p) => s + p.points, 0);
</script>

<main>
  {#if !ready}
    <div class="center">
      <h1>🎵 Muziekquiz</h1>
      {#if location.hostname !== '127.0.0.1'}
        <p class="wrong">Open dit tv-scherm op <b>http://127.0.0.1:{location.port}/#/tv</b> (nodig voor Spotify).</p>
      {/if}
      <button class="huge" disabled={!sdkReady} onclick={start}>{sdkReady ? 'Start tv-scherm' : 'Spotify laden…'}</button>
      <button class="ghost" onclick={() => (ready = true)}>Zonder Spotify verder (geen geluid)</button>
      {#if error}
        <p class="wrong">{error}</p>
        <p><a href="/auth/login">Inloggen bij Spotify</a> (Premium nodig). Gebruik Chrome, Firefox of Edge: Spotify werkt niet in elke browser.</p>
      {/if}
    </div>
  {:else if v}
    {#if error}<p class="toast wrong" onclick={() => (error = '')} role="presentation">{error}</p>{/if}

    {#if v.phase === 'lobby'}
      <div class="center">
        <h1 class="pop">{v.quizTitle || 'Muziekquiz'}</h1>
        <p class="join">Ga naar <b>{host}</b></p>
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
            <iframe
              title="Fragment"
              width="640" height="360"
              src="https://www.youtube.com/embed/{youtube.youtubeId}?autoplay=1&start={Math.floor(youtube.startMs / 1000)}&end={Math.floor((youtube.startMs + youtube.durationMs) / 1000)}&controls=0&enablejsapi=1"
              allow="autoplay; encrypted-media"
              onload={(e) => (e.currentTarget as HTMLIFrameElement).contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), '*')}
            ></iframe>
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
  main { min-height: 100vh; display: grid; place-items: center; padding: 3vh 4vw; font-size: 1.6rem; }
  .center { text-align: center; width: 100%; display: grid; gap: 1.5rem; justify-items: center; }
  h1 { font-size: 4.5rem; margin: 0; background: linear-gradient(90deg, var(--pink), var(--yellow)); -webkit-background-clip: text; background-clip: text; color: transparent; }
  .kicker { color: var(--cyan); text-transform: uppercase; letter-spacing: 0.15em; font-weight: 700; margin: 0; }
  .info { font-size: 2rem; max-width: 50ch; }
  .join { font-size: 2.4rem; margin: 0; }
  .code { color: var(--yellow); letter-spacing: 0.2em; font-size: 1.4em; }
  .big-chips { font-size: 1.8rem; justify-content: center; }
  .answered { justify-content: center; font-size: 1.3rem; }
  .stage { min-height: 30vh; display: grid; place-items: center; width: 100%; }
  .huge { font-size: 2rem; padding: 1rem 2.5rem; }
  .ended { margin: 0; font-size: 2rem; font-weight: 800; color: var(--yellow); background: var(--card); border: 2px solid var(--yellow); border-radius: 999px; padding: 0.3em 1.2em; }
  .toast { position: fixed; top: 1rem; right: 1rem; background: var(--card); padding: 0.6rem 1rem; border-radius: 12px; font-size: 1rem; max-width: 40ch; cursor: pointer; }
  .board { list-style: none; padding: 0; width: min(900px, 90vw); display: grid; gap: 0.6rem; }
  .board li { position: relative; display: flex; justify-content: space-between; background: var(--card); border-radius: 14px; padding: 0.7rem 1.2rem; overflow: hidden; font-size: 2rem; }
  .board li > * { position: relative; }
  .board .bar { position: absolute; left: 0; top: 0; bottom: 0; background: linear-gradient(90deg, #ff2e8855, #ffd23f33); }
  .board .winner { outline: 3px solid var(--yellow); }
</style>
