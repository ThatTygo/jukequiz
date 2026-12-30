<script lang="ts">
  import Icon from '../Icon.svelte';
  import type { QuestionType } from '../../shared/types.ts';
  import { DEFAULT_ROUNDS, MANUAL_TYPES, TYPE_NAMES } from '../../shared/quiz.ts';

  let { onstart, onclose, onempty }: { onempty?: () => void; onstart: (opts: { link: string; name: string; rounds: QuestionType[]; perRound?: number; claude: boolean }) => void; onclose: () => void } = $props();

  let link = $state('');
  let name = $state('');
  let claude = $state(true);
  let perRound = $state('');
  // Volgorde: standaardrondes eerst (aangevinkt), daarna de rest.
  const all = [...DEFAULT_ROUNDS.map(([t]) => t), ...(Object.keys(TYPE_NAMES) as QuestionType[]).filter((t) => !DEFAULT_ROUNDS.some(([d]) => d === t) && !MANUAL_TYPES.includes(t)), ...MANUAL_TYPES]; // zelf in te vullen types onderaan
  let rounds = $state(all.map((t) => ({ type: t, on: DEFAULT_ROUNDS.some(([d]) => d === t) })));
  const NEEDS_CLAUDE: QuestionType[] = ['translated', 'parody'];
  // Zelf in te vullen: de quiz zet ze klaar, jij vult aan in de editor (geen AI nodig).
  const MANUAL_HINT: Partial<Record<QuestionType, string>> = {
    artist_photo: '· nummers uit de playlist, jij voegt foto’s toe',
    video_still: '· nummers uit de playlist, jij voegt screenshots toe',
    connection: '· lege vragen: jij kiest nummers en verband',
    trivia: '· lege vragen: jij typt vraag en antwoord',
    soundtrack: '· lege vragen: jij kiest de tune en film',
  };

  const move = (i: number, d: number) => {
    const j = i + d;
    if (j >= 0 && j < rounds.length) [rounds[i], rounds[j]] = [rounds[j], rounds[i]];
  };

  // Slepen (muis en touch) aan het grijpertje: de ronde schuift mee naar de rij onder de vinger.
  let dragging = $state<number>();
  let list = $state<HTMLElement>();
  function grab(e: PointerEvent, i: number) {
    e.preventDefault();
    dragging = i;
    const stop = () => (drop(), removeEventListener('pointermove', drag), removeEventListener('pointerup', stop), removeEventListener('pointercancel', stop));
    addEventListener('pointermove', drag);
    addEventListener('pointerup', stop);
    addEventListener('pointercancel', stop);
  }
  function drag(e: PointerEvent) {
    if (dragging === undefined || !list) return;
    const rows = [...list.querySelectorAll<HTMLElement>('.round')];
    const j = rows.findIndex((r) => { const b = r.getBoundingClientRect(); return e.clientY >= b.top && e.clientY < b.bottom; });
    if (j < 0 || j === dragging) return;
    const [r] = rounds.splice(dragging, 1);
    rounds.splice(j, 0, r);
    dragging = j;
  }
  const drop = () => (dragging = undefined);

  function submit(e: Event) {
    e.preventDefault();
    onstart({ link: link.trim(), name: name.trim(), rounds: rounds.filter((r) => r.on && (claude || !NEEDS_CLAUDE.includes(r.type))).map((r) => r.type), perRound: Number(perRound) || undefined, claude });
  }
</script>

<div class="backdrop" role="presentation" onclick={(e) => e.target === e.currentTarget && onclose()}>
  <form class="card dialog" onsubmit={submit} aria-label="Nieuwe quiz van een playlist">
    <header>
      <h3>Nieuwe quiz van een Spotify-playlist</h3>
      <button class="icon" type="button" onclick={onclose} aria-label="Sluiten"><Icon name="x" size={20} /></button>
    </header>
    <label>Playlist-link <input bind:value={link} required placeholder="https://open.spotify.com/playlist/…" /></label>
    <p class="muted note">Alleen playlists uit je eigen Spotify-account (een playlist van iemand anders kopieer je eerst naar je eigen account).</p>
    <label>Naam <input bind:value={name} placeholder="bv. Kerstquiz (leeg = naam van de playlist)" /></label>
    <div class="row">
      <label>Vragen per ronde <input bind:value={perRound} inputmode="numeric" placeholder="standaard" class="num" /></label>
      <label class="check"><input type="checkbox" bind:checked={claude} /> Met Claude (rebussen, vertalingen, parodieën, jaartal-check)</label>
    </div>
    <fieldset bind:this={list}>
      <legend>Rondes (in deze volgorde, sleep om te verplaatsen)</legend>
      {#each rounds as r, i (r.type)}
        <div class={['round', { dragging: dragging === i }]}>
          <span class="grip" role="button" tabindex="-1" aria-label="Sleep om te verplaatsen" title="Sleep om te verplaatsen" onpointerdown={(e) => grab(e, i)}><Icon name="grip-vertical" size={16} /></span>
          <label class="check"><input type="checkbox" bind:checked={r.on} disabled={!claude && NEEDS_CLAUDE.includes(r.type)} /> {TYPE_NAMES[r.type]}{!claude && NEEDS_CLAUDE.includes(r.type) ? ' (alleen met Claude)' : ''}{#if MANUAL_TYPES.includes(r.type)}<small class="muted">{MANUAL_HINT[r.type]}</small>{/if}</label>
          <span>
            <button class="small icon" type="button" disabled={i === 0} onclick={() => move(i, -1)} aria-label="Omhoog"><Icon name="chevron-up" size={16} /></button>
            <button class="small icon" type="button" disabled={i === rounds.length - 1} onclick={() => move(i, 1)} aria-label="Omlaag"><Icon name="chevron-down" size={16} /></button>
          </span>
        </div>
      {/each}
    </fieldset>
    <p class="muted note">Maken duurt een paar minuten (MusicBrainz 1 nummer per seconde, Claude). Je ziet de voortgang onderin; je kunt intussen verder werken.</p>
    <div class="row">
      <button disabled={!link.trim() || !rounds.some((r) => r.on)}>Maken</button>
      {#if onempty}<button class="ghost" type="button" onclick={onempty}>Liever een lege quiz</button>{/if}
    </div>
  </form>
</div>

<style>
  .backdrop { position: fixed; inset: 0; background: rgba(34, 40, 46, 0.5); display: grid; place-items: center; z-index: 20; padding: 1rem; }
  .dialog { width: min(560px, 100%); max-height: 92vh; overflow: auto; display: grid; gap: 0.6rem; }
  header { display: flex; justify-content: space-between; align-items: center; }
  h3 { margin: 0; }
  label { display: grid; gap: 0.2rem; font-size: 0.85rem; color: var(--muted); }
  label input { color: var(--text); }
  .check { display: flex; gap: 0.4rem; align-items: center; color: var(--text); font-size: 0.95rem; }
  .check input { width: auto; }
  .check small { font-size: 0.8rem; }
  .num { width: 7em; }
  .row { display: flex; gap: 1rem; align-items: end; flex-wrap: wrap; }
  fieldset { border: 1px solid var(--line); border-radius: var(--radius); display: grid; gap: 0.2rem; color: var(--text); }
  .round { display: flex; gap: 0.3rem; align-items: center; border-radius: var(--radius); user-select: none; }
  .round > label { flex: 1; }
  .round.dragging { background: var(--accent-soft); box-shadow: 0 2px 8px rgba(0, 0, 0, 0.15); }
  .grip { display: inline-flex; color: var(--muted); cursor: grab; touch-action: none; padding: 0.2rem 0; }
  .round.dragging .grip { cursor: grabbing; color: var(--accent); }
  .note { font-size: 0.8rem; margin: 0; }
</style>
