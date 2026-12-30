<script lang="ts">
  import type { Socket } from 'socket.io-client';
  import type { QuestionType, Quiz } from '../shared/types.ts';
  import { BASE_POINTS, mergeSettings, type QuizSettings } from '../shared/settings.ts';
  import { STYLES } from '../shared/styles.ts';
  import { TYPE_NAMES } from '../shared/quiz.ts';
  import { makeCall } from './edit/api.ts';
  import Icon from './Icon.svelte';

  /** Instellingen van de geladen quiz: opslaan in de quiz, of als standaard voor alle quizzes. */
  let { socket, file, hasCustom, admin = false, onclose }: { socket: Socket; file: string; hasCustom: boolean; admin?: boolean; onclose: () => void } = $props();
  // svelte-ignore state_referenced_locally
  const call = makeCall(socket);

  let quiz = $state<Quiz>();
  let s = $state<QuizSettings>(mergeSettings());
  let own = $state(false); // quiz heeft eigen instellingen (anders de standaard)
  let error = $state('');
  let busy = $state(false);
  let done = $state('');

  async function load() {
    try {
      const [q, d] = await Promise.all([file ? call<Quiz>('read', { file }) : undefined, call<QuizSettings>('defaults')]);
      quiz = q;
      own = !!q?.settings;
      s = mergeSettings(d, q?.settings);
    } catch (e) {
      error = (e as Error).message;
    }
  }
  load();

  // Punten per vraagtype: de types in deze quiz (zonder quiz: alle).
  const types = $derived(quiz ? [...new Set(quiz.rounds.map((r) => r.type))] : (Object.keys(BASE_POINTS) as QuestionType[]));
  function move(i: number, d: -1 | 1) {
    const r = quiz!.rounds;
    if (i + d < 0 || i + d >= r.length) return;
    [r[i], r[i + d]] = [r[i + d], r[i]];
  }

  async function run(what: string, f: () => Promise<unknown>) {
    busy = true;
    error = done = '';
    try {
      await f();
      done = what;
    } catch (e) {
      error = (e as Error).message;
    } finally {
      busy = false;
    }
  }
  const saveQuiz = (settings: QuizSettings | undefined) =>
    run(settings ? 'Opgeslagen voor deze quiz.' : 'Deze quiz gebruikt weer de standaard.', async () => {
      const q = $state.snapshot(quiz!) as Quiz;
      if (settings) q.settings = settings;
      else delete q.settings;
      quiz = (await call<{ quiz: Quiz }>('save', { file, quiz: q, message: 'Instellingen aangepast' })).quiz;
      own = !!settings;
      if (!settings) s = mergeSettings(await call('defaults'));
    });
  const saveDefaults = () => run('Opgeslagen als standaard voor alle quizzes zonder eigen instellingen.', () => call('saveDefaults', { settings: $state.snapshot(s) }));
</script>

<aside class="card settings" aria-label="Instellingen">
  <header>
    <h3>Instellingen</h3>
    <button class="icon" type="button" onclick={onclose} aria-label="Sluiten"><Icon name="x" size={20} /></button>
  </header>
  <p class="muted hint">
    {#if !quiz}Geen quiz geladen: je past alleen de standaard aan.
    {:else if own}<b>{quiz.title}</b> heeft eigen instellingen.
    {:else}<b>{quiz.title}</b> gebruikt de standaardinstellingen.{/if}
    Het blok Opties in het paneel wijzigt alleen het spel van nu; hier sla je het op.
  </p>

  {#if quiz}
    <fieldset>
      <legend class="eyebrow">Quiz</legend>
      <label class="field">Titel <input bind:value={quiz.title} /></label>
      <span class="sub">Rondes <small class="muted">(uitgezette rondes worden overgeslagen)</small></span>
      <ul class="rounds">
        {#each quiz.rounds as r, i (r)}
          <li class={{ off: r.off }}>
            <input type="checkbox" checked={!r.off} onchange={(e) => (r.off = !e.currentTarget.checked || undefined)} aria-label="Ronde {i + 1} aan" />
            <input class="rtitle" bind:value={r.title} aria-label="Titel ronde {i + 1}" />
            <small class="muted">{r.questions.length} vr.</small>
            <button class="icon" type="button" disabled={i === 0} onclick={() => move(i, -1)} aria-label="Omhoog"><Icon name="chevron-up" size={16} /></button>
            <button class="icon" type="button" disabled={i === quiz.rounds.length - 1} onclick={() => move(i, 1)} aria-label="Omlaag"><Icon name="chevron-down" size={16} /></button>
          </li>
        {/each}
      </ul>
    </fieldset>
  {/if}

  <fieldset>
    <legend class="eyebrow">Tijdens het spel</legend>
    <label class="toggle"><input type="checkbox" bind:checked={s.timer.on} /> Timer per vraag</label>
    {#if s.timer.on}
      <div class="indent">
        <label class="toggle"><input class="num" type="number" min="5" max="600" step="5" bind:value={s.timer.seconds} /> seconden</label>
        <label class="toggle"><input type="checkbox" bind:checked={s.timer.autoClose} /> daarna automatisch sluiten</label>
      </div>
    {/if}
    <label class="toggle"><input type="checkbox" bind:checked={s.showQr} /> QR-code om mee te doen op de tv (lobby)</label>
    <label class="toggle"><input type="checkbox" bind:checked={s.showAnswers} /> Antwoorden van spelers op de tv tonen bij het onthullen</label>
    <label class="field">Stijl
      <select bind:value={s.style}>
        {#each STYLES as st (st.id)}<option value={st.id}>{st.name}</option>{/each}
        {#if hasCustom || s.style === 'custom'}<option value="custom">Eigen stijl</option>{/if}
      </select>
    </label>
    <label class="field">Fragmentlengte bij gewone vragen
      <select bind:value={s.clipSeconds}>
        <option value={0}>Zoals in de quiz</option>
        {#each [10, 15, 20, 30, 45, 60] as n (n)}<option value={n}>{n} seconden</option>{/each}
      </select>
      <small class="muted">Niet bij intro, outro, finish the lyrics en medley: die spelen een vast stuk.</small>
    </label>
  </fieldset>

  <fieldset>
    <legend class="eyebrow">Punten en kaarten</legend>
    {#each types as t (t)}
      <label class="prow">
        <span><b>{TYPE_NAMES[t]}</b><small class="muted">Standaard: {BASE_POINTS[t]}</small></span>
        <select value={s.points[t] ?? 1} onchange={(e) => (s.points[t] = Number(e.currentTarget.value))}>
          {#each [0, 1, 2, 3, 4, 5] as n (n)}<option value={n}>{n === 1 ? 'normaal' : n === 0 ? 'geen punten' : `× ${n}`}</option>{/each}
        </select>
      </label>
    {/each}
    <label class="prow">
      <span><b>Rode kaart</b><small class="muted">Elke tweede gele kaart is rood</small></span>
      <span class="pen">− <input class="num" type="number" min="0" max="50" bind:value={s.redPenalty} /> punten</span>
    </label>
  </fieldset>

  {#if error}<p class="error">{error}</p>{/if}
  {#if done}<p class="ok"><Icon name="check" size={16} /> {done}</p>{/if}
  <div class="actions">
    {#if quiz}
      <button type="button" disabled={busy} onclick={() => saveQuiz($state.snapshot(s))}><Icon name="device-floppy" size={16} /> Opslaan voor deze quiz</button>
    {/if}
    {#if admin}<button class={{ ghost: !!quiz }} type="button" disabled={busy} onclick={saveDefaults}>Opslaan als standaard</button>{/if}
    {#if quiz && own}
      <button class="ghost" type="button" disabled={busy} onclick={() => saveQuiz(undefined)} title="Eigen instellingen van deze quiz weghalen (titel en rondes blijven)">Standaard gebruiken</button>
    {/if}
  </div>
</aside>

<style>
  .settings { position: fixed; top: 52px; right: 0; bottom: 0; width: min(480px, 100vw); z-index: 36; border-radius: 0; overflow: auto; display: grid; align-content: start; gap: 0.8rem; box-shadow: -8px 0 30px rgba(0, 0, 0, 0.18); }
  header { display: flex; justify-content: space-between; align-items: center; }
  h3 { margin: 0; }
  .hint { margin: 0; font-size: 0.85rem; }
  fieldset { border: 1px solid var(--line); border-radius: var(--radius); display: grid; gap: 0.55rem; padding: 0.6rem 0.8rem 0.8rem; margin: 0; min-width: 0; }
  legend { padding: 0 0.3rem; }
  .field { display: grid; gap: 0.25rem; font-size: 0.9rem; }
  .sub { font-size: 0.9rem; }
  .toggle { display: flex; align-items: center; gap: 0.5rem; font-size: 0.9rem; cursor: pointer; }
  input[type='checkbox'] { width: auto; flex: none; accent-color: var(--accent); }
  .indent { display: grid; gap: 0.4rem; padding-left: 1.6rem; }
  .num { width: 5em; padding: 0.25em 0.4em; }
  .rounds { list-style: none; margin: 0; padding: 0; display: grid; border: 1px solid var(--line); border-radius: var(--radius); }
  .rounds li { display: flex; align-items: center; gap: 0.4rem; padding: 0.35rem 0.5rem; border-top: 1px solid var(--line-soft); }
  .rounds li:first-child { border-top: 0; }
  .rounds li.off .rtitle { opacity: 0.5; text-decoration: line-through; }
  .rtitle { flex: 1; min-width: 0; padding: 0.25em 0.45em; }
  .rounds small { white-space: nowrap; }
  .prow { display: flex; align-items: center; justify-content: space-between; gap: 0.6rem; }
  .prow > span:first-child { display: grid; min-width: 0; }
  .prow small { font-size: 0.75rem; }
  .prow select { width: auto; }
  .pen { display: flex; align-items: center; gap: 0.3rem; white-space: nowrap; }
  .error { color: var(--accent); margin: 0; }
  .ok { margin: 0; display: flex; align-items: center; gap: 0.3rem; }
  .actions { display: flex; gap: 0.5rem; flex-wrap: wrap; position: sticky; bottom: -1rem; background: var(--card); padding: 0.6rem 0 0.2rem; }
</style>
