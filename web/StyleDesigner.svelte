<script lang="ts">
  import { customVars, FONTS, type CustomStyle } from '../shared/styles.ts';
  import { applyStyle } from './theme.ts';
  import { setPreviewing } from './socket.svelte.ts';
  import Icon from './Icon.svelte';

  /** Eigen stijl ontwerpen: live voorbeeld op deze pagina, pas na Opslaan voor iedereen. */
  let { initial, onsave, oncancel }: { initial?: CustomStyle; onsave: (c: CustomStyle) => void; oncancel: () => void } = $props();

  /** Beginpunt: de bestaande eigen stijl, of de kleuren van de stijl die nu actief is. */
  function fromCurrent(): CustomStyle {
    const cs = getComputedStyle(document.documentElement);
    const hex = (name: string, fb: string) => {
      const v = cs.getPropertyValue(name).trim().toLowerCase();
      return /^#[0-9a-f]{6}$/.test(v) ? v : fb;
    };
    return {
      page: hex('--page', '#d9151b'), page2: hex('--page-dark', '#c81218'), background: 'stripes',
      accent: hex('--accent', '#d9151b'), brand: hex('--brand', '#c8141a'), ink: hex('--ink', '#22282e'), app: hex('--app', '#f3f1ee'),
      font: 'barlow', radius: parseInt(cs.getPropertyValue('--radius')) || 6, onPage: 'auto',
    };
  }
  // svelte-ignore state_referenced_locally
  let c = $state<CustomStyle>(initial ? { ...initial } : fromCurrent());

  // Live voorbeeld op deze pagina (zonder op te slaan); de server-stand mag er zolang niet overheen.
  $effect(() => {
    setPreviewing(true);
    applyStyle('custom', $state.snapshot(c) as CustomStyle, false);
  });
  function close(save: boolean) {
    setPreviewing(false);
    if (save) onsave($state.snapshot(c) as CustomStyle);
    else oncancel();
  }
  const preview = $derived(customVars(c));
  const COLORS: [keyof CustomStyle, string, string][] = [
    ['accent', 'Knoppen en accenten', 'Hoofdknoppen, kamercode, markeringen'],
    ['brand', 'Bovenbalk', 'Balk bovenaan host-paneel, editor en telefoon'],
    ['ink', 'Donkere tint', 'Labels, "Spelen"-knop, gespeelde vragen'],
    ['app', 'Achtergrond werkschermen', 'Host-paneel, editor en spelersscherm'],
  ];
</script>

<aside class="card designer" aria-label="Eigen stijl ontwerpen">
  <header>
    <h3>Eigen stijl ontwerpen</h3>
    <button class="icon" type="button" onclick={() => close(false)} aria-label="Sluiten zonder opslaan"><Icon name="x" size={20} /></button>
  </header>
  <p class="muted hint">Je ziet het meteen op deze pagina. Pas na <b>Opslaan en gebruiken</b> gaan de tv en de telefoons mee.</p>

  <div class="previews" aria-hidden="true">
    <div class="tv" style="background:{preview['--page-bg'].replace(' fixed', '')};color:{preview['--on-page']};font-family:{preview['--font']}">
      <small>Tv-scherm</small>
      <b>Muziekquiz</b>
      <span class="code" style="color:{c.accent};border-radius:{c.radius}px">ABCD</span>
    </div>
    <div class="phone" style="background:{c.app};font-family:{preview['--font']}">
      <div class="bar" style="background:{c.brand}">Muziekquiz</div>
      <div class="pcard" style="border-radius:{Math.round(c.radius * 1.6)}px">
        <small style="color:{c.ink}">Vraag 1</small>
        <span class="btn" style="background:{c.accent};border-radius:{c.radius}px">Insturen</span>
      </div>
    </div>
  </div>

  <fieldset>
    <legend class="eyebrow">Achtergrond van tv en startpagina</legend>
    <div class="seg" role="radiogroup" aria-label="Soort achtergrond">
      {#each [['stripes', 'Banen'], ['gradient', 'Verloop'], ['solid', 'Effen']] as [k, label] (k)}
        <button type="button" role="radio" aria-checked={c.background === k} class={['small', { ghost: c.background !== k }]} onclick={() => (c.background = k as CustomStyle['background'])}>{label}</button>
      {/each}
    </div>
    <div class="colors">
      <label class="color"><input type="color" bind:value={c.page} /> <span>{c.background === 'solid' ? 'Kleur' : 'Eerste kleur'}</span></label>
      {#if c.background !== 'solid'}<label class="color"><input type="color" bind:value={c.page2} /> <span>Tweede kleur</span></label>{/if}
    </div>
    <label class="field">Tekst op de achtergrond
      <select bind:value={c.onPage}>
        <option value="auto">Automatisch (licht of donker)</option>
        <option value="light">Licht (wit)</option>
        <option value="dark">Donker (zwart)</option>
      </select>
    </label>
  </fieldset>

  <fieldset>
    <legend class="eyebrow">Kleuren</legend>
    {#each COLORS as [key, name, desc] (key)}
      <label class="color row-color">
        <input type="color" bind:value={c[key] as string} />
        <span class="ctxt"><b>{name}</b><small class="muted">{desc}</small></span>
      </label>
    {/each}
  </fieldset>

  <fieldset>
    <legend class="eyebrow">Vorm</legend>
    <label class="field">Lettertype
      <select bind:value={c.font}>
        {#each Object.entries(FONTS) as [k, f] (k)}<option value={k}>{f.name}</option>{/each}
      </select>
    </label>
    <label class="field">Afronding: {c.radius}px
      <input type="range" min="0" max="16" step="1" bind:value={c.radius} />
    </label>
  </fieldset>

  <div class="actions">
    <button type="button" onclick={() => close(true)}><Icon name="check" size={16} /> Opslaan en gebruiken</button>
    <button class="ghost" type="button" onclick={() => close(false)}>Annuleren</button>
  </div>
</aside>

<style>
  .designer { position: fixed; top: 52px; right: 0; bottom: 0; width: min(440px, 100vw); z-index: 36; border-radius: 0; overflow: auto; display: grid; align-content: start; gap: 0.8rem; box-shadow: -8px 0 30px rgba(0, 0, 0, 0.18); }
  header { display: flex; justify-content: space-between; align-items: center; }
  h3 { margin: 0; }
  .hint { margin: 0; font-size: 0.85rem; }
  .previews { display: grid; grid-template-columns: 1.4fr 1fr; gap: 0.6rem; }
  .tv { display: grid; place-items: center; gap: 0.2rem; min-height: 120px; border-radius: 8px; padding: 0.6rem; text-align: center; }
  .tv small { opacity: 0.75; font-size: 0.7rem; }
  .tv b { font-size: 1.2rem; }
  .code { background: #fff; padding: 0 0.4em; font-weight: 700; letter-spacing: 0.15em; }
  .phone { border-radius: 10px; overflow: hidden; border: 1px solid var(--line); display: grid; align-content: start; }
  .bar { color: #fff; font-weight: 700; font-size: 0.8rem; padding: 0.35rem 0.5rem; }
  .pcard { background: #fff; margin: 0.5rem; padding: 0.5rem; display: grid; gap: 0.35rem; border: 1px solid #e6e2dd; }
  .pcard small { font-size: 0.65rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; }
  .btn { color: #fff; font-size: 0.75rem; font-weight: 600; text-align: center; padding: 0.3rem; }
  fieldset { border: 1px solid var(--line); border-radius: var(--radius); display: grid; gap: 0.55rem; padding: 0.6rem 0.8rem 0.8rem; margin: 0; }
  legend { padding: 0 0.3rem; }
  .seg { display: flex; gap: 0.3rem; }
  .colors { display: flex; gap: 1rem; flex-wrap: wrap; }
  .color { display: flex; align-items: center; gap: 0.5rem; cursor: pointer; }
  .color input { width: 2.4rem; height: 2rem; padding: 0.1rem; cursor: pointer; flex: none; }
  .row-color .ctxt { display: grid; }
  .row-color small { font-size: 0.75rem; }
  .field { display: grid; gap: 0.25rem; font-size: 0.9rem; }
  .field input[type='range'] { padding: 0; accent-color: var(--accent); }
  .actions { display: flex; gap: 0.5rem; flex-wrap: wrap; position: sticky; bottom: -1rem; background: var(--card); padding: 0.6rem 0 0.2rem; }
</style>
