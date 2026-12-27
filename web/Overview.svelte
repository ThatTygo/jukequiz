<script lang="ts">
  import type { Question, View } from '../shared/types.ts';
  import { checkQuestion, summarize, TYPE_NAMES } from '../shared/quiz.ts';
  import Icon from './Icon.svelte';

  let { v, onplay }: { v: View; onplay: (qid: string, what: 'question' | 'reveal') => void } = $props();

  const o = $derived(v.overview!);

  // ---------- tijdsschatting ----------
  const OVERHEAD = 45_000; // antwoorden, sluiten, onthullen
  const REVEAL = 15_000; // een stukje van de onthulling luisteren
  const ROUND = 60_000; // intro + tussenstand
  function audioMs(q: Question): number {
    switch (q.type) {
      case 'rebus':
      case 'translated':
        return 0;
      case 'medley':
        return q.mix ? (q.mix.starts.at(-1) ?? 0) + q.mix.segMs : q.songs.reduce((n, s) => n + s.durationMs, 0);
      case 'year_order':
        return q.songs.reduce((n, s) => n + s.durationMs, 0);
      case 'parody':
        return q.play?.durationMs ?? 0;
      default:
        return q.songs[0]?.durationMs ?? 0;
    }
  }
  const questionMs = (q: Question) => audioMs(q) + REVEAL + OVERHEAD;
  const roundMs = (qs: Question[]) => ROUND + qs.reduce((n, q) => n + questionMs(q), 0);
  const minutes = (ms: number) => Math.max(1, Math.round(ms / 60_000));

  // ---------- status per vraag ----------
  type Status = 'done' | 'skipped' | 'current' | 'next';
  function status(r: number, i: number, q: Question): Status {
    const played = () => (o.stats[q.id ?? ''] ? 'done' : 'skipped');
    if (v.phase === 'lobby') return 'next';
    if (r < v.round || (r === v.round && i < v.q)) return played();
    if (r === v.round && i === v.q) {
      if (v.phase === 'intro') return 'next';
      if (v.phase === 'scores' || v.phase === 'end') return played();
      return 'current';
    }
    return 'next';
  }
  const remaining = $derived.by(() => {
    if (v.phase === 'end') return 0;
    let ms = 0;
    o.rounds.forEach((round, r) => {
      if (v.phase !== 'lobby' && r < v.round) return;
      const left = round.questions.filter((q, i) => ['next', 'current'].includes(status(r, i, q)));
      ms += left.reduce((n, q) => n + questionMs(q), 0);
      if (v.phase === 'lobby' || r > v.round || v.phase === 'intro') ms += ROUND;
      else if (v.phase !== 'scores') ms += ROUND / 2;
    });
    return ms;
  });

  // ---------- rondestatistiek ----------
  function roundStats(qs: Question[]) {
    const played = qs.flatMap((q, i) => {
      const st = o.stats[q.id ?? ''];
      return st?.max ? [{ i, st, pct: st.points / st.max }] : [];
    });
    if (!played.length) return;
    const avg = Math.round((played.reduce((n, x) => n + x.st.points, 0) / played.reduce((n, x) => n + x.st.max, 0)) * 100);
    const sorted = [...played].sort((a, b) => b.pct - a.pct);
    return { avg, easiest: played.length > 1 ? sorted[0].i : undefined, hardest: played.length > 1 ? sorted.at(-1)!.i : undefined };
  }

  // ---------- bron ----------
  function source(q: Question): { icon: string; label: string } {
    if (q.type === 'medley') return q.mix ? { icon: 'music', label: q.mix.file ? 'Mix-bestand' : 'Live mix' } : { icon: 'music', label: 'Spotify, na elkaar' };
    const s = q.type === 'parody' ? q.play : q.songs[0];
    if (s?.youtubeId) return { icon: 'brand-youtube', label: 'YouTube' };
    if (s?.uri) return { icon: 'brand-spotify', label: 'Spotify' };
    return { icon: 'alert-triangle', label: 'Geen bron' };
  }
  const hasQuestionAudio = (q: Question) => !['rebus', 'translated'].includes(q.type);
  const hasRevealAudio = (q: Question) => !['year_order', 'medley'].includes(q.type);

  // ---------- open/dicht en spoilers ----------
  let manual = $state<Record<number, boolean>>({});
  const isOpen = (r: number) => manual[r] ?? r === v.round;
  let selected = $state<string>();
  let hideSpoilers = $state(localStorage.getItem('muziekquiz-spoilers') === 'hide');
  $effect(() => localStorage.setItem('muziekquiz-spoilers', hideSpoilers ? 'hide' : 'show'));
  const hidden = (st: Status) => hideSpoilers && st === 'next';

  function play(q: Question, what: 'question' | 'reveal') {
    const busy = v.phase !== 'lobby';
    if (busy && !confirm('Dit speelt op de tv: spelers horen het ook. Doorgaan?')) return;
    onplay(q.id!, what);
  }
</script>

<div class="ov">
  <header>
    <span class="eyebrow">Overzicht</span>
    <span class="time" title="Schatting: fragmenten + ±45 sec per vraag + 1 min per ronde">
      <Icon name="clock" size={15} /> {remaining ? `nog ±${minutes(remaining)} min` : 'klaar'}
    </span>
    <button class="icon small" type="button" onclick={() => (hideSpoilers = !hideSpoilers)} aria-pressed={hideSpoilers}
      aria-label={hideSpoilers ? 'Antwoorden van komende vragen tonen' : 'Antwoorden van komende vragen verbergen'}
      title={hideSpoilers ? 'Antwoorden tonen' : 'Antwoorden van komende vragen verbergen'}>
      <Icon name={hideSpoilers ? 'eye-off' : 'eye'} size={17} />
    </button>
  </header>

  {#if !o.rounds.length}
    <p class="muted empty">Nog geen quiz geladen.</p>
  {/if}

  {#each o.rounds as round, r (r)}
    {const statuses = $derived(round.questions.map((q, i) => status(r, i, q)))}
    {const rs = $derived(roundStats(round.questions))}
    {const isCurrent = $derived(v.phase !== 'lobby' && v.phase !== 'end' && r === v.round)}
    <section class={['round', { current: isCurrent }]}>
      <button class="rhead" type="button" onclick={() => (manual[r] = !isOpen(r))} aria-expanded={isOpen(r)}>
        <Icon name={isOpen(r) ? 'chevron-down' : 'chevron-right'} size={15} />
        <span class="rt">
          <b>{round.title}</b>
          <span class="dots" aria-hidden="true">{#each statuses as st, i (i)}<span class="dot {st}"></span>{/each}</span>
        </span>
        <small class="muted">{statuses.every((s) => s === 'done' || s === 'skipped') ? '' : `±${minutes(roundMs(round.questions))} min`}</small>
      </button>

      {#if isOpen(r)}
        {#if rs || round.best}
          <p class="rstats">
            {#if rs}<span>Gemiddeld <b>{rs.avg}%</b> goed</span>{/if}
            {#if round.best}<span><Icon name="trophy" size={14} /> {round.best.names.join(', ')} ({round.best.points} pt)</span>{/if}
            {#if rs?.easiest !== undefined && rs.easiest !== rs.hardest}<span>Makkelijkst: {rs.easiest + 1} · moeilijkst: {rs.hardest! + 1}</span>{/if}
          </p>
        {/if}
        <ol class="qs">
          {#each round.questions as q, i (q.id ?? i)}
            {const st = $derived(statuses[i])}
            {const st2 = $derived(o.stats[q.id ?? ''])}
            {const problems = $derived(checkQuestion(q))}
            {const src = $derived(source(q))}
            <li class={['q', st, { sel: selected === q.id }]}>
              <button class="qrow" type="button" onclick={() => (selected = selected === q.id ? undefined : q.id)} aria-expanded={selected === q.id}>
                <span class="dot {st}" aria-hidden="true"></span>
                <span class="n">{i + 1}</span>
                <span class="sum">{hidden(st) ? 'Antwoord verborgen' : summarize(q)}</span>
                {#if problems.length}<span class="badge warn" title={problems.join('\n')}><Icon name="alert-triangle" size={12} /> {problems.length}</span>{/if}
                {#if st2}<span class="score" title="Spelers met alle punten">{st2.good}/{st2.total}</span>{:else if st === 'skipped'}<span class="muted skip">overgeslagen</span>{/if}
              </button>
              {#if selected === q.id}
                <div class="detail">
                  <div class="meta">
                    <span><Icon name={src.icon} size={14} /> {src.label}</span>
                    <span>{TYPE_NAMES[q.type]}</span>
                    {#if st2}<span>{st2.points}/{st2.max} punten totaal</span>{/if}
                  </div>
                  {#if hidden(st)}
                    <p class="muted">Antwoorden zijn verborgen (oogje bovenaan).</p>
                  {:else}
                    {#if q.type === 'rebus'}<p class="puzzle">{(q.puzzle ?? []).map((p) => (typeof p === 'string' ? p : p.emoji + (p.minus ? `−${p.minus}` : ''))).join(' ')}</p>{/if}
                    {#if q.type === 'translated'}<p class="lines">{#each q.lines ?? [] as l, k (k)}<span>“{l}”</span>{/each}</p>{/if}
                    {#if q.answer}<p>Zin: <b>{q.answer}</b></p>{/if}
                    {#if q.play}<p>Speelt: {q.play.title} – {q.play.artists.join(', ')}</p>{/if}
                    <ul class="songs">
                      {#each q.songs as s, k (k)}<li>{s.title} – {s.artists.join(', ')}{s.year ? ` (${s.year})` : ''}</li>{/each}
                    </ul>
                  {/if}
                  {#if problems.length}<ul class="problems">{#each problems as p (p)}<li><Icon name="alert-triangle" size={13} /> {p}</li>{/each}</ul>{/if}
                  {#if q.id}
                    <div class="row">
                      {#if hasQuestionAudio(q)}<button class="small ghost" type="button" onclick={() => play(q, 'question')}><Icon name="player-play" size={15} /> Fragment op tv</button>{/if}
                      {#if hasRevealAudio(q)}<button class="small ghost" type="button" onclick={() => play(q, 'reveal')}><Icon name="player-play" size={15} /> Onthulling op tv</button>{/if}
                    </div>
                  {/if}
                </div>
              {/if}
            </li>
          {/each}
        </ol>
      {/if}
    </section>
  {/each}

  <p class="legend muted" aria-hidden="true">
    <span><span class="dot done"></span> gespeeld</span>
    <span><span class="dot current"></span> nu</span>
    <span><span class="dot skipped"></span> overgeslagen</span>
    <span><span class="dot next"></span> straks</span>
  </p>
</div>

<style>
  .ov { display: grid; gap: 0.25rem; }
  header { display: flex; align-items: center; gap: 0.5rem; padding: 0 0.2rem 0.4rem; }
  .time { margin-left: auto; display: inline-flex; align-items: center; gap: 0.25rem; font-size: 0.85rem; color: var(--muted); }
  .empty { margin: 0.5rem 0.2rem; }
  .round { border-radius: var(--radius); }
  .round.current { background: var(--accent-soft); }
  .rhead { all: unset; box-sizing: border-box; cursor: pointer; width: 100%; display: flex; align-items: center; gap: 0.4rem; padding: 0.45rem 0.4rem; border-radius: var(--radius); color: var(--text); }
  .rhead:hover { background: var(--hover); }
  .round.current .rhead:hover { background: transparent; }
  .rhead:focus-visible { outline: 2px solid var(--accent); }
  .rt { flex: 1; min-width: 0; display: grid; gap: 0.2rem; }
  .rt b { font-size: 0.92rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .dots { display: flex; gap: 4px; flex-wrap: wrap; }
  .dot { display: inline-block; width: 9px; height: 9px; border-radius: 50%; flex: none; }
  .dot.done { background: var(--ink); }
  .dot.current { background: var(--accent); box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 25%, transparent); }
  .dot.skipped { border: 1.5px dashed #b5afa8; }
  .dot.next { background: #d9d4ce; }
  .rstats { display: flex; flex-wrap: wrap; gap: 0.3rem 0.8rem; margin: 0 0.5rem 0.3rem 1.6rem; font-size: 0.8rem; color: var(--muted); }
  .rstats span { display: inline-flex; align-items: center; gap: 0.2rem; }
  .qs { list-style: none; margin: 0 0 0.4rem; padding: 0 0 0 1.1rem; display: grid; }
  .qrow { all: unset; box-sizing: border-box; cursor: pointer; width: 100%; display: flex; align-items: center; gap: 0.45rem; padding: 0.3rem 0.4rem; border-radius: var(--radius); font-size: 0.88rem; color: var(--text); }
  .qrow:hover { background: rgba(34, 40, 46, 0.05); }
  .qrow:focus-visible { outline: 2px solid var(--accent); }
  .q.done .sum, .q.skipped .sum { color: var(--muted); }
  .q.current .qrow { font-weight: 600; }
  .n { color: var(--muted); min-width: 1.1em; text-align: right; }
  .sum { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .score { font-weight: 600; font-size: 0.8rem; background: var(--app); border-radius: 999px; padding: 0 0.45em; }
  .skip { font-size: 0.75rem; }
  .detail { margin: 0.1rem 0.4rem 0.5rem 1.9rem; padding: 0.55rem 0.7rem; background: var(--bg); border: 1px solid var(--line); border-radius: var(--radius); display: grid; gap: 0.35rem; font-size: 0.85rem; }
  .detail p { margin: 0; }
  .meta { display: flex; flex-wrap: wrap; gap: 0.3rem 0.8rem; color: var(--muted); font-size: 0.78rem; }
  .meta span { display: inline-flex; align-items: center; gap: 0.2rem; }
  .puzzle { font-size: 1.3rem; }
  .lines { display: grid; font-style: italic; }
  .songs { margin: 0; padding-left: 1.1rem; }
  .problems { margin: 0; padding: 0; list-style: none; color: var(--warn); }
  .row { display: flex; flex-wrap: wrap; gap: 0.35rem; }
  .legend { display: flex; flex-wrap: wrap; gap: 0.3rem 0.8rem; font-size: 0.75rem; margin: 0.4rem 0.3rem 0; }
  .legend span { display: inline-flex; align-items: center; gap: 0.3rem; }
</style>
