<script lang="ts">
  import { savedHostKey, saveHostKey } from './key.ts';

  // Hosten, editen en het tv-scherm hebben de host-sleutel nodig; die onthoudt dit apparaat na de eerste keer.
  let key = $state(savedHostKey());
  let asking = $state<'host' | 'edit'>();
  let input = $state('');

  const withKey = (route: string, k: string) => `#/${route}${k ? `?key=${encodeURIComponent(k)}` : ''}`;
  function go(route: 'host' | 'edit') {
    if (!key) return void (asking = route);
    location.hash = withKey(route, key);
  }
  function submit(e: Event) {
    e.preventDefault();
    const k = (input.match(/key=([0-9a-f]+)/)?.[1] ?? input).trim(); // hele link plakken mag ook
    if (!k) return;
    saveHostKey(k);
    key = k;
    location.hash = withKey(asking!, k);
  }
</script>

<main>
  <h1 class="pop">🎵 Muziekquiz</h1>
  <nav class="choices">
    <a class="card choice play" href="#/play">
      <span class="icon">📱</span>
      <b>Spelen</b>
      <small>Meedoen met de kamercode</small>
    </a>
    <button class="card choice" type="button" onclick={() => go('host')}>
      <span class="icon">🎛️</span>
      <b>Hosten</b>
      <small>De quiz leiden</small>
    </button>
    <button class="card choice" type="button" onclick={() => go('edit')}>
      <span class="icon">✏️</span>
      <b>Bewerken</b>
      <small>Quizzes maken en aanpassen</small>
    </button>
    <a class="card choice" href={withKey('tv', key)}>
      <span class="icon">📺</span>
      <b>Tv-scherm</b>
      <small>{key ? 'Dit apparaat aan de tv' : 'Met koppelcode (Tv-scherm op Extern)'}</small>
    </a>
  </nav>

  {#if asking}
    <form class="card keyform" onsubmit={submit}>
      <label>
        Host-sleutel
        <input bind:value={input} placeholder="sleutel of hele host-link" autocomplete="off" required />
      </label>
      <small class="muted">Staat in de host-link (<code>…?key=…</code>), bijvoorbeeld via <code>muziekquiz links --vps</code>. Dit apparaat onthoudt hem.</small>
      <div class="row">
        <button>Verder</button>
        <button class="ghost" type="button" onclick={() => (asking = undefined)}>Annuleren</button>
      </div>
    </form>
  {/if}
</main>

<style>
  main { max-width: 720px; margin: 0 auto; padding: 2rem 1rem; display: grid; gap: 1.5rem; justify-items: center; }
  h1 { font-size: clamp(2.2rem, 8vw, 3.5rem); margin: 0; }
  .choices { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 1rem; width: 100%; }
  .choice { all: unset; box-sizing: border-box; cursor: pointer; display: grid; gap: 0.3rem; justify-items: center; text-align: center; padding: 1.4rem 1rem; background: var(--bg); color: var(--text); border-radius: var(--radius); transition: transform 0.15s; }
  .choice:hover, .choice:focus-visible { transform: translateY(-3px); outline: 3px solid #fff; }
  .choice b { font-size: 1.4rem; }
  .choice small { color: #666; }
  .icon { font-size: 2.4rem; }
  .play { grid-column: 1 / -1; background: var(--ink); color: #fff; }
  .play small { color: rgba(255, 255, 255, 0.75); }
  .keyform { width: 100%; display: grid; gap: 0.5rem; }
  .keyform label { display: grid; gap: 0.3rem; font-weight: 600; }
  .row { display: flex; gap: 0.5rem; }
  code { font-size: 0.85em; }
</style>
