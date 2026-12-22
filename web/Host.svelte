<script lang="ts">
  import { connect } from './socket.svelte.ts';
  import { saveHostKey } from './key.ts';
  import { answerText, artists, songText } from './format.ts';

  const key = new URLSearchParams(location.hash.split('?')[1] ?? '').get('key') ?? '';
  const { socket, store } = connect({ role: 'host', key });
  // Werkt de sleutel (we krijgen spelstatus), dan onthoudt de startpagina hem; fout = vergeten.
  socket.once('state', () => saveHostKey(key));
  socket.on('fatal', () => saveHostKey(''));
  let error = $state('');
  let file = $state('');
  let pairCode = $state('');
  let info = $state('');

  function host(action: string, extra: Record<string, unknown> = {}) {
    socket.emit('host', { action, ...extra }, (r: { error?: string }) => (error = r?.error ?? ''));
  }

  const v = $derived(store.view);
  const q = $derived(v?.question);
  const qKey = $derived(v?.question?.id ?? (v ? `${v.round}.${v.q}` : ''));
  const nextLabel: Record<string, string> = {
    lobby: '▶ Start quiz',
    intro: '▶ Eerste vraag',
    open: '■ Sluit vraag',
    closed: '👁 Onthul antwoord',
    reveal: '▶ Volgende',
    scores: '▶ Volgende ronde',
    end: '✓ Klaar: terug naar de lobby',
  };
  const ranked = $derived(v ? [...v.players].sort((a, b) => b.score - a.score) : []);
  const answeredCount = $derived(v?.players.filter((p) => p.answered).length ?? 0);
</script>

<main>
  {#if store.fatal}
    <p class="card wrong">{store.fatal}. Gebruik de host-link uit de terminal.</p>
  {:else if v}
    <section class="card top">
      <div>Code <b class="code">{v.code}</b> · spelers via <b>{v.lanUrl}</b></div>
      <div>
        Spotify: {#if v.spotify}<span class="ok">ingelogd</span>{:else}<a href="{v.lanUrl?.startsWith('https') ? '' : `http://127.0.0.1:${location.port}`}/auth/login?key={key}">inloggen</a>{/if}
        {#if !store.connected}<span class="wrong"> · verbinding kwijt</span>{/if}
        · <a href="#/edit?key={encodeURIComponent(key)}{v.quizFile ? `&file=${encodeURIComponent(v.quizFile)}` : ''}" target="_blank" rel="noopener">✎ Quiz bewerken</a>
      </div>
      <div class="row">
        Tv-scherm:
        <select value={v.screen} onchange={(e) => host('screen', { screen: e.currentTarget.value })}>
          <option value="intern">Intern (tv-link met sleutel)</option>
          <option value="extern">Extern (koppelcode)</option>
        </select>
        {#if v.screen === 'extern'}
          <form class="row" onsubmit={(e) => {
            e.preventDefault();
            socket.emit('host', { action: 'pair', code: pairCode }, (r: { error?: string }) => {
              error = r?.error ?? '';
              info = error ? '' : 'Tv-scherm gekoppeld';
              if (!error) pairCode = '';
            });
          }}>
            <input class="pair" bind:value={pairCode} inputmode="numeric" maxlength="4" placeholder="code van de tv" aria-label="Koppelcode van het tv-scherm" />
            <button class="ghost" disabled={pairCode.trim().length !== 4}>Koppel</button>
          </form>
          {#if info}<span class="ok">{info}</span>{/if}
        {/if}
      </div>
    </section>

    {#if v.phase === 'lobby'}
      <section class="card row">
        <select bind:value={file}>
          <option value="">Kies een quiz…</option>
          {#each v.quizzes ?? [] as f (f)}<option>{f}</option>{/each}
        </select>
        <button class="ghost" disabled={!file} onclick={() => host('load', { file })}>Laden</button>
        <select value={v.mode} onchange={(e) => host('mode', { mode: e.currentTarget.value })}>
          <option value="solo">Individueel</option>
          <option value="teams">Teams</option>
        </select>
        <button class="ghost" onclick={() => confirm('Nieuwe kamer? Alle spelers moeten opnieuw meedoen.') && host('newRoom')}>Nieuwe kamer</button>
      </section>
      <p>Geladen: <b>{v.quizTitle || '—'}</b> ({v.roundCount} rondes)</p>
    {/if}

    <section class="card controls">
      <div class="status">
        {#if v.phase !== 'lobby' && v.phase !== 'end'}Ronde {v.round + 1}/{v.roundCount}: {v.roundTitle} · vraag {v.q + 1}/{v.questionCount}{/if}
        {#if v.phase === 'open'} · {answeredCount}/{v.players.length} geantwoord{/if}
      </div>
      <div class="row">
        <button class="ghost" disabled={v.phase === 'lobby'} onclick={() => host('back')}>◀ Terug</button>
        <button
          class="main"
          onclick={() =>
            v.phase === 'end'
              ? confirm('Terug naar de lobby? De scores worden gewist; spelers blijven verbonden.') && host('finish')
              : host('next')}>{nextLabel[v.phase]}</button>
        {#if q}
          <button class="ghost" onclick={() => host('skip')}>Overslaan</button>
          <button class="ghost" onclick={() => host('play', { what: 'question' })}>▶ Fragment</button>
          <button class="ghost" onclick={() => host('play', { what: 'reveal' })}>▶ Onthulling</button>
          <button class="ghost" onclick={() => host('pause')}>⏸</button>
          <button class="ghost" onclick={() => host('resume')}>⏵</button>
        {/if}
      </div>
      {#if error}<p class="wrong">{error}</p>{/if}
    </section>

    {#if q}
      <section class="card">
        <h3>Antwoord</h3>
        {#if q.answer}<p>Zin: <b>{q.answer}</b></p>{/if}
        {#if q.type === 'medley'}<p class="muted">{q.mix ? (q.mix.file ? 'Echte mix (bestand)' : 'Echte mix, live op de tv') : 'Geen mix: nummers na elkaar via Spotify'}</p>{/if}
        {#if q.play}
          <p>
            Speelt: {q.play.title} – {artists(q.play)}
            {#if q.play.youtubeId}<a href="https://youtu.be/{q.play.youtubeId}?t={Math.floor(q.play.startMs / 1000)}" target="_blank" rel="noreferrer">YouTube ↗</a>{/if}
          </p>
        {/if}
        <ol>{#each q.songs as s, i (i)}<li>{songText(s)}{s.fromPlaylist === false ? ' · (extra)' : ''}</li>{/each}</ol>
      </section>
    {/if}

    <section class="card">
      <table>
        <thead><tr><th>Speler</th><th>Antwoord</th><th>Nakijken</th><th>Score</th><th></th></tr></thead>
        <tbody>
          {#each ranked as p (p.id)}
            {const sub = $derived(v.answers?.[p.id])}
            <tr>
              <td><span class={{ ok: p.connected, muted: !p.connected }}>●</span> {p.name}</td>
              <td>{q ? answerText(sub?.answer, q) : ''}</td>
              <td class="parts">
                {#each sub?.parts ?? [] as part, i (i)}
                  <span class="part {part.verdict}" title={part.label}>
                    {part.label}:
                    {#each Array.from({ length: part.max + 1 }, (_, n) => n) as n (n)}
                      {#if part.max === 1}
                        {#if n === 1}
                          <button class={['small', 'yes', { ghost: part.points !== 1 }]} onclick={() => host('override', { qKey, playerId: p.id, part: i, points: 1 })}>✓</button>
                        {:else}
                          <button class={['small', 'no', { ghost: part.points !== 0 }]} onclick={() => host('override', { qKey, playerId: p.id, part: i, points: 0 })}>✗</button>
                        {/if}
                      {:else}
                        <button class={['small', { ghost: part.points !== n }]} onclick={() => host('override', { qKey, playerId: p.id, part: i, points: n })}>{n}</button>
                      {/if}
                    {/each}
                    {#if part.verdict === 'doubt'}<b class="doubt">❓</b>{/if}
                  </span>
                {/each}
              </td>
              <td><b>{p.score}</b></td>
              <td class="row">
                <button class="small ghost" onclick={() => host('adjust', { playerId: p.id, delta: 1 })}>+1</button>
                <button class="small ghost" onclick={() => host('adjust', { playerId: p.id, delta: -1 })}>−1</button>
                <button class="small ghost" onclick={() => confirm(`${p.name} verwijderen?`) && host('kick', { playerId: p.id })}>✕</button>
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </section>
  {:else}
    <p>Verbinden…</p>
  {/if}
</main>

<style>
  main { max-width: 1100px; margin: 0 auto; padding: 1rem; display: grid; gap: 1rem; }
  .top { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 0.5rem; }
  .code { color: var(--accent); letter-spacing: 0.15em; }
  .row { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center; }
  .row select { width: auto; }
  input.pair { width: 9em; }
  .controls { display: grid; gap: 0.7rem; }
  .main { font-size: 1.3rem; padding: 0.8rem 1.6rem; }
  .status { color: var(--accent); font-weight: 500; }
  table { width: 100%; border-collapse: collapse; }
  th, td { text-align: left; padding: 0.45rem; border-bottom: 1px solid var(--line); vertical-align: top; }
  .parts { display: grid; gap: 0.3rem; }
  .part { white-space: nowrap; }
  a { color: var(--accent); }
  .yes:not(.ghost) { background: var(--green); color: #fff; }
  .no:not(.ghost) { background: var(--red); color: #fff; }
</style>
