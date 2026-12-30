<script lang="ts">
  import { savedHostKey, saveHostKey } from './key.ts';
  import { me, post, type Me } from './account.ts';
  import Icon from './Icon.svelte';

  // Hosten, editen en het tv-scherm hebben de host-sleutel nodig; die onthoudt dit apparaat na de eerste keer.
  let key = $state(savedHostKey());
  let asking = $state<'host' | 'edit' | 'new'>();
  let input = $state('');
  let error = $state('');
  // Meerdere kamers (MULTI_ROOM=1 op de server): iedereen kan een eigen kamer maken; bewerken blijft voor de eigen kamer.
  let multi = $state(false);
  fetch('/api/info').then((r) => r.json()).then((j) => (multi = !!j.multi)).catch(() => {});
  // Ingelogd: de sleutel van je eigen kamer komt van de server (hoeft niet ingetypt).
  let user = $state<Me | null>();
  me().then((u) => {
    user = u;
    if (u?.key) saveHostKey(u.key), (key = u.key);
  });
  /** Bewerken: ingelogd, of (zonder account) met de host-sleutel van de eigen kamer; gastkamers ("CODE-geheim") niet. */
  const owner = $derived(!!user || (!!key && !key.includes('-')));
  async function logout() {
    await post('uitloggen').catch(() => {});
    saveHostKey('');
    key = '';
    user = null;
  }

  async function newRoom() {
    error = '';
    try {
      const r = await fetch('/api/rooms', { method: 'POST' });
      const j = await r.json().catch(() => ({ error: 'Kamer maken mislukt' }));
      if (!r.ok) return void (error = j.error ?? 'Kamer maken mislukt');
      saveHostKey(j.key);
      key = j.key;
      location.hash = withKey('host', j.key);
    } catch {
      error = 'Geen verbinding met de server';
    }
  }

  const withKey = (route: string, k: string) => `#/${route}${k ? `?key=${encodeURIComponent(k)}` : ''}`;
  // 'new' = editor met meteen het formulier voor een nieuwe quiz
  const target = (route: 'host' | 'edit' | 'new', k: string) => (route === 'new' ? `${withKey('edit', k)}&new=1` : withKey(route, k));
  function go(route: 'host' | 'edit' | 'new') {
    if (!key) return void (asking = route);
    location.hash = target(route, key);
  }
  function submit(e: Event) {
    e.preventDefault();
    const k = (input.match(/key=([\w-]+)/)?.[1] ?? input).trim(); // hele link plakken mag ook
    if (!k) return;
    saveHostKey(k);
    key = k;
    location.hash = target(asking!, k);
  }
</script>

<main>
  <header class="head">
    <h1 class="pop"><Icon name="music" size={44} /> JukeQuiz</h1>
    <p class="muted">Kies wat je op dit apparaat doet</p>
  </header>

  <nav class="card list" aria-label="Kies een scherm">
    <a class="item play" href="#/play">
      <span class="ic"><Icon name="device-mobile" size={24} /></span>
      <span class="txt"><b>Spelen</b><small>Meedoen met de kamercode</small></span>
      <Icon name="chevron-right" />
    </a>
    {#if user === null}
      <a class="item" href="#/account">
        <span class="ic"><Icon name="login" size={24} /></span>
        <span class="txt"><b>Inloggen</b><small>Je eigen quizzes maken en hosten</small></span>
        <Icon name="chevron-right" />
      </a>
    {/if}
    {#if multi}
      <button class="item" type="button" onclick={newRoom}>
        <span class="ic"><Icon name="plus" size={24} /></span>
        <span class="txt"><b>Nieuwe kamer</b><small>Zelf een quiz hosten, met je eigen kamercode</small></span>
        <Icon name="chevron-right" />
      </button>
    {/if}
    <button class="item" type="button" onclick={() => go('host')}>
      <span class="ic"><Icon name="adjustments-horizontal" size={24} /></span>
      <span class="txt"><b>Hosten</b><small>{user ? 'De quiz leiden in je eigen kamer' : multi ? 'Verder in je kamer (met je host-sleutel)' : 'De quiz leiden (met je host-sleutel)'}</small></span>
      <Icon name="chevron-right" />
    </button>
    {#if owner}
    <button class="item" type="button" onclick={() => go('new')}>
      <span class="ic"><Icon name="plus" size={24} /></span>
      <span class="txt"><b>Nieuwe quiz</b><small>{user && user.role !== 'admin' ? 'Een lege quiz die je zelf vult' : 'Van een Spotify-playlist of leeg'}</small></span>
      <Icon name="chevron-right" />
    </button>
    <button class="item" type="button" onclick={() => go('edit')}>
      <span class="ic"><Icon name="edit" size={24} /></span>
      <span class="txt"><b>Bewerken</b><small>Quizzes maken en aanpassen</small></span>
      <Icon name="chevron-right" />
    </button>
    {/if}
    <a class="item" href={withKey('tv', key)}>
      <span class="ic"><Icon name="device-tv" size={24} /></span>
      <span class="txt"><b>Tv-scherm</b><small>{key ? 'Dit apparaat aan de tv' : 'Met koppelcode (Tv-scherm op Extern)'}</small></span>
      <Icon name="chevron-right" />
    </a>
    {#if user?.role === 'admin'}
      <a class="item" href="#/beheer">
        <span class="ic"><Icon name="shield" size={24} /></span>
        <span class="txt"><b>Beheer</b><small>Aanmeldingen goedkeuren en accounts beheren</small></span>
        <Icon name="chevron-right" />
      </a>
    {/if}
    <a class="item" href="#/uitleg">
      <span class="ic"><Icon name="help-circle" size={24} /></span>
      <span class="txt"><b>Uitleg</b><small>Hoe werkt het? Voor spelers, hosts en quizmakers</small></span>
      <Icon name="chevron-right" />
    </a>
  </nav>

  {#if error}<p class="card wrong">{error}</p>{/if}

  {#if asking}
    <form class="card keyform" onsubmit={submit}>
      <label>
        <span class="eyebrow">Host-sleutel</span>
        <input bind:value={input} placeholder="Sleutel of hele host-link" autocomplete="off" required />
      </label>
      <small class="muted">Eén keer per apparaat: daarna onthoudt dit apparaat hem voor hosten, bewerken en het tv-scherm. De sleutel staat in de host-link (<code>…?key=…</code>), bijvoorbeeld via <code>jukequiz links --vps</code>. Heb je een account? <a href="#/account">Log in</a>, dan hoeft dit niet.</small>
      <div class="row">
        <button>Verder</button>
        <button class="ghost" type="button" onclick={() => (asking = undefined)}>Annuleren</button>
      </div>
    </form>
  {/if}
  <p class="foot">
    {#if user}<a href="#/account"><Icon name="user" size={15} /> {user.name}</a> · <button class="linkish" type="button" onclick={logout}>Uitloggen</button>&nbsp;· {:else if user === null}<a href="#/account?aanmelden=1">Aanmelden voor de beta</a> · {/if}<a href="#/privacy">Privacy</a>
  </p>
</main>

<style>
  main { max-width: 520px; margin: 0 auto; padding: 3rem 1rem; display: grid; gap: 1.25rem; }
  .head { text-align: center; }
  h1 { display: inline-flex; align-items: center; gap: 0.6rem; font-size: clamp(2.2rem, 8vw, 3.2rem); margin: 0 0 0.3rem; }
  .head p { margin: 0; }
  .list { padding: 0; overflow: hidden; display: grid; }
  .item { all: unset; box-sizing: border-box; cursor: pointer; display: flex; align-items: center; gap: 0.9rem; padding: 0.9rem 1.1rem; color: var(--text); border-top: 1px solid var(--line-soft); }
  .item:first-child { border-top: 0; }
  .item:hover { background: var(--hover); }
  .item:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
  .item > :global(.icon:last-child) { color: #b5afa8; }
  .ic { width: 40px; height: 40px; display: grid; place-items: center; border-radius: 8px; background: var(--accent-soft); color: var(--accent); flex: none; }
  .txt { flex: 1; display: grid; }
  .txt b { font-size: 1.1rem; }
  .txt small { color: var(--muted); }
  .play { background: var(--ink); color: #fff; border-top: 0; }
  .play:hover { background: #2e353c; }
  .play .ic { background: rgba(255, 255, 255, 0.12); color: #fff; }
  .play small { color: rgba(255, 255, 255, 0.72); }
  .keyform { display: grid; gap: 0.6rem; }
  .keyform label { display: grid; gap: 0.35rem; }
  .row { display: flex; gap: 0.5rem; }
  code { font-size: 0.85em; }
  .foot { text-align: center; margin: 0; }
  .foot a, .linkish { color: var(--muted); }
  .linkish { all: unset; cursor: pointer; text-decoration: underline; }
  .foot a { display: inline-flex; align-items: center; gap: 0.2rem; }
</style>
