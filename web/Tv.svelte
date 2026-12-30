<script lang="ts">
  import type { PlayCommand, Song } from '../shared/types.ts';
  import { connect } from './socket.svelte.ts';
  import { answerText, askOf, hasQuestionAudio, roundInfo } from './format.ts';
  import * as spotify from './spotify.ts';
  import { youtubePlayer } from './youtube.ts';
  import { forgetKey, hostKey, rememberKey } from './key.ts';
  import Puzzle from './questions/Puzzle.svelte';
  import Reveal from './questions/Reveal.svelte';
  import Countdown from './Countdown.svelte';
  import Cards from './Cards.svelte';
  import CardShow from './CardShow.svelte';
  import Qr from './Qr.svelte';
  import type { CardEvent } from '../shared/types.ts';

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
  const onSegment = (l?: string, yt?: Song) => ((label = l), (youtube = yt), (ended = l === undefined), socket.emit('tvplaying', l !== undefined));
  const tvlog = (m: Record<string, unknown>) => socket.emit('tvlog', m);
  let cardEv = $state<CardEvent>(); // gele/rode kaart groot in beeld
  socket.on('card', (ev: CardEvent) => (cardEv = ev));
  socket.on('play', (cmd: PlayCommand) => spotify.play(cmd, onSegment, tvlog).catch((e) => (error = String(e))));
  // Afspeelbalk in het host-paneel: vanaf een punt spelen, zonder automatisch te stoppen.
  socket.on('seek', ({ positionMs, fallback }: { positionMs: number; fallback?: PlayCommand }) =>
    spotify.playFrom(positionMs, fallback, onSegment, tvlog).catch((e) => (error = String(e))),
  );
  // Positie doorgeven (alleen bij verandering; tijdens spelen elke halve seconde).
  let lastSent = '';
  const posTimer = setInterval(async () => {
    const p = await spotify.position();
    const json = JSON.stringify(p && { ...p, positionMs: Math.round(p.positionMs / 250) * 250 });
    if (json !== lastSent) (lastSent = json), socket.emit('tvpos', p);
  }, 500);
  $effect(() => () => clearInterval(posTimer));
  socket.on('pause', () => ((youtube = undefined), (ended ||= label !== undefined), (label = undefined), socket.emit('tvplaying', false), spotify.pause()));
  socket.on('resume', () => ((label = ''), (ended = false), socket.emit('tvplaying', true), spotify.resume()));

  const v = $derived(store.view);
  let shownKey = ''; // bewust niet reactief
  $effect(() => {
    const k = `${v?.round}.${v?.q}`;
    if (k !== shownKey) (shownKey = k), (ended = false); // alleen bij een echt nieuwe vraag de melding weg
  });
  const ranked = $derived(v ? [...v.players].sort((a, b) => b.score - a.score) : []);
  const host = $derived(v?.lanUrl?.replace(/^http:\/\//, ''));
  // Tv: nooit scrollen. De pagina is precies schermvullend; past de inhoud niet, dan schalen we hem kleiner.
  $effect(() => {
    const html = document.documentElement;
    const prev = html.style.overflow;
    html.style.overflow = 'hidden';
    return () => void (html.style.overflow = prev);
  });
  const fit = (node: HTMLElement) => {
    const measure = () => {
      const box = node.parentElement!;
      const cs = getComputedStyle(box);
      const w = box.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      const h = box.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
      const scale = Math.min(1, w / node.scrollWidth, h / node.scrollHeight);
      // Verkleinen vanaf de bovenkant en dan zelf verticaal centreren (bij te veel inhoud zet het raster hem bovenaan).
      node.style.alignSelf = scale < 1 ? 'start' : '';
      node.style.transform = scale < 1 ? `translateY(${(h - node.scrollHeight * scale) / 2}px) scale(${scale})` : '';
    };
    const ro = new ResizeObserver(measure); // inhoud verandert (andere fase, meer spelers, video)
    ro.observe(node);
    window.addEventListener('resize', measure);
    measure();
    return () => (ro.disconnect(), window.removeEventListener('resize', measure));
  };
  const gained = (id: string) => (v?.results?.[id] ?? []).reduce((s, p) => s + p.points, 0);
</script>

{#snippet yt(song: Song)}
  {#key song}
    <div {@attach youtubePlayer(song, (code) => (error = `YouTube-video niet afspeelbaar (fout ${code}). Host: sla deze vraag over.`))}></div>
  {/key}
{/snippet}

<main>
<div class="fit" {@attach fit}>
  {#if pairCode && !store.fatal}
    <div class="center">
      <h1>🎵 JukeQuiz</h1>
      <p class="join">Koppelcode</p>
      <p class="pair">{pairCode}</p>
      <p class="join">Typ deze code in het host-paneel bij <b>Tv-scherm</b>.</p>
    </div>
  {:else if !ready}
    <div class="center">
      <h1>🎵 JukeQuiz</h1>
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
        <h1 class="pop">{v.quizTitle || 'JukeQuiz'}</h1>
        <div class="joinrow">
          {#if v.showQr && v.lanUrl}
            <div class="qrbox">
              <Qr text="{v.lanUrl}/#/play?code={v.code}" label="QR-code om mee te doen met kamercode {v.code}" />
              <span>Scan om mee te doen</span>
            </div>
          {/if}
          <div class="jointxt">
            <p class="join">{#if v.showQr}Of ga naar{:else}Ga naar{/if} <b>{host}</b> en kies <b>Spelen</b></p>
            <p class="join">Code: <b class="code">{v.code}</b></p>
          </div>
        </div>
        <div class="chips big-chips">
          {#each v.players as p (p.id)}<span class={['chip pop', { off: !p.connected }]}>{p.name}<Cards count={p.cards} /></span>{/each}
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
        <h1 class={{ long: askOf(v.question).length > 45 }}>{askOf(v.question)}</h1>
        <div class="stage">
          {#if youtube}
            {@render yt(youtube)}
          {:else}
            <Puzzle q={v.question} {label} />
          {/if}
        </div>
        {#if ended && label === undefined && hasQuestionAudio(v.question)}<p class="ended pop">⏹ Muziek afgelopen</p>{/if}
        {#if v.timer}<Countdown timer={v.timer} big />{/if}
        {#if v.phase === 'closed'}<p class="kicker pop">Antwoorden zijn binnen!</p>{/if}
        <div class="chips answered">
          {#each v.players as p (p.id)}<span class={['chip', { done: p.answered, off: !p.connected }]}>{p.answered ? '✓ ' : ''}{p.name}<Cards count={p.cards} /></span>{/each}
        </div>
      </div>
    {:else if v.question && v.phase === 'reveal'}
      <div class="center">
        <p class="kicker">Het antwoord</p>
        {#if v.question.type === 'rebus'}<div class="reveal-puzzle"><Puzzle q={v.question} /></div>{/if}
        {#if youtube}{@render yt(youtube)}{/if}
        <Reveal q={v.question} big />
        {#if v.showAnswers && v.answers}
          <!-- Host heeft 'antwoorden tonen' aan: per speler wat hij antwoordde -->
          <div class="their" style="--cols:{Math.min(5, Math.max(1, Math.ceil(ranked.length / 4)))}">
            {#each ranked as p, i (p.id)}
              {const g = $derived(gained(p.id))}
              <div class={['ans fadeup', { good: g > 0 }]} style="animation-delay:{i * 0.12}s">
                <b>{p.name}<Cards count={p.cards} /></b>
                <span>{answerText(v.answers[p.id]?.answer, v.question)}</span>
                <em>{g > 0 ? `+${g}` : '0'}</em>
              </div>
            {/each}
          </div>
        {:else}
          <div class="chips answered">
            {#each ranked as p (p.id)}
              {const g = $derived(gained(p.id))}
              <span class={['chip pop', { done: g > 0 }]}>{p.name}<Cards count={p.cards} /> {g > 0 ? `+${g}` : ''}</span>
            {/each}
          </div>
        {/if}
      </div>
    {:else if v.phase === 'scores' || v.phase === 'end'}
      <div class="center">
        <h1 class="pop">{v.phase === 'end' ? '🏆 Eindstand' : 'Tussenstand'}</h1>
        {const cols = $derived(ranked.length > 16 ? 3 : ranked.length > 8 ? 2 : 1)}
        <ol class="board" style="--cols:{cols};--rows:{Math.ceil(ranked.length / cols)}">
          {#each ranked as p, i (p.id)}
            <li class={['fadeup', { winner: v.phase === 'end' && i === 0 }]} style="animation-delay:{(ranked.length - i) * 0.25}s">
              <span>{i + 1}. {p.name}<Cards count={p.cards} /></span>
              <span class="bar" style="width:{ranked[0].score ? (p.score / ranked[0].score) * 100 : 0}%"></span>
              <b>{p.score}</b>
            </li>
          {/each}
        </ol>
      </div>
    {/if}
  {/if}
</div>
</main>

{#if cardEv}<CardShow ev={cardEv} big onclose={() => (cardEv = undefined)} />{/if}

<style>
  .pair { font-size: 9rem; font-weight: 700; letter-spacing: 0.2em; margin: 0; }
  main { height: 100vh; height: 100dvh; overflow: hidden; display: grid; place-items: center; padding: 3vh 4vw; font-size: 1.6rem; }
  .fit { width: 100%; display: grid; justify-items: center; transform-origin: top center; }
  .center { text-align: center; width: 100%; display: grid; gap: 1.5rem; justify-items: center; }
  h1 { font-size: 4.5rem; margin: 0; font-weight: 700; line-height: 1.05; }
  h1.long { font-size: 3rem; max-width: 30ch; }
  a { color: var(--on-page); }
  .kicker { color: #fff; background: var(--ink); padding: 0.2em 0.8em; border-radius: var(--radius); text-transform: uppercase; letter-spacing: 0.1em; font-weight: 600; margin: 0; }
  .info { font-size: 2rem; max-width: 50ch; }
  .join { font-size: 2.4rem; margin: 0; }
  .code { color: var(--accent); background: #fff; padding: 0 0.3em; border-radius: var(--radius); letter-spacing: 0.2em; font-size: 1.4em; box-shadow: 0 0 0 1px var(--page-card-border); }
  .joinrow { display: flex; align-items: center; justify-content: center; gap: 3rem; flex-wrap: wrap; }
  .jointxt { display: grid; gap: 1.2rem; justify-items: center; }
  .qrbox { display: grid; gap: 0.4rem; justify-items: center; width: 15rem; background: #fff; color: #111; padding: 0.8rem 0.8rem 0.5rem; border-radius: var(--radius-card); box-shadow: 0 0 0 1px var(--page-card-border), 0 8px 24px rgba(0, 0, 0, 0.18); }
  .qrbox span { font-size: 1.1rem; font-weight: 600; }
  .big-chips { font-size: 1.8rem; justify-content: center; }
  .answered { justify-content: center; font-size: 1.3rem; }
  .reveal-puzzle :global(.rebus) { font-size: 3.5rem; }
  .reveal-puzzle :global(.rebus.missing) { font-size: 2.8rem; }
  .stage { min-height: 30vh; display: grid; place-items: center; width: 100%; }
  .huge { font-size: 2rem; padding: 1rem 2.5rem; background: #fff; color: var(--accent); }
  .ended { margin: 0; font-size: 2rem; font-weight: 700; color: var(--accent); background: #fff; border-radius: var(--radius); padding: 0.3em 1.2em; box-shadow: 0 0 0 1px var(--page-card-border); }
  .toast { position: fixed; top: 1rem; right: 1rem; background: var(--accent-soft); color: var(--red); padding: 0.6rem 1rem; border-radius: var(--radius); font-size: 1rem; max-width: 40ch; cursor: pointer; }
  /* kolommen groeien mee met het aantal spelers (max ±4 rijen), zodat alles groot genoeg past */
  .their { display: grid; grid-template-columns: repeat(var(--cols), minmax(0, 1fr)); gap: 0.6rem; width: min(1600px, 92vw); font-size: 1.25rem; }
  .ans { display: grid; grid-template-columns: 1fr auto; gap: 0.1rem 0.8rem; background: var(--card); color: var(--text); border-radius: var(--radius-card); padding: 0.6rem 1rem; text-align: left; }
  .ans b { grid-column: 1; }
  .ans span { grid-column: 1; color: #555; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ans em { grid-column: 2; grid-row: 1 / span 2; align-self: center; font-style: normal; font-weight: 700; font-size: 1.6rem; color: #aaa; }
  .ans.good { box-shadow: inset 6px 0 0 var(--green); }
  .ans.good em { color: var(--green); }
  /* veel spelers: meerdere kolommen (1–7 links, 8–14 rechts), zodat de stand groot blijft */
  .board { list-style: none; padding: 0; width: min(calc(var(--cols) * 820px), 92vw); display: grid; gap: 0.6rem 1.2rem; grid-template-rows: repeat(var(--rows), auto); grid-auto-flow: column; }
  .board li { position: relative; display: flex; justify-content: space-between; background: var(--card); color: var(--text); border-radius: var(--radius); padding: 0.7rem 1.2rem; overflow: hidden; font-size: 2rem; }
  .board li > *:not(.bar) { position: relative; z-index: 1; }
  .board .bar { position: absolute; left: 0; top: 0; bottom: 0; background: var(--accent-soft); }
  .board .winner { outline: 4px solid var(--ink); }
</style>
