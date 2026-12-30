<script lang="ts">
  import { me, post, type Me } from './account.ts';
  import { saveHostKey } from './key.ts';
  import Icon from './Icon.svelte';

  const params = new URLSearchParams(location.hash.split('?')[1] ?? '');
  const reset = params.get('reset') ?? '';
  let tab = $state<'in' | 'aan'>(params.get('aanmelden') ? 'aan' : 'in');
  let user = $state<Me | null>();
  let email = $state('');
  let name = $state('');
  let password = $state('');
  let old = $state('');
  let error = $state('');
  let done = $state('');
  let busy = $state(false);
  me().then((u) => (user = u));

  async function run(fn: () => Promise<void>) {
    error = done = '';
    busy = true;
    try {
      await fn();
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      busy = false;
    }
  }
  const submit = (fn: () => Promise<void>) => (e: Event) => (e.preventDefault(), run(fn));

  const login = submit(async () => {
    await post('inloggen', { email, password });
    const u = await me();
    if (u?.key) saveHostKey(u.key);
    location.hash = '#/';
  });
  const signup = submit(async () => {
    await post('aanmelden', { email, name, password });
    password = '';
    done = 'Aanmelding ontvangen. Zodra een beheerder je account heeft goedgekeurd, kun je inloggen.';
  });
  const setNew = submit(async () => {
    await post('wachtwoord', { reset, password });
    password = '';
    done = 'Nieuw wachtwoord ingesteld. Je kunt nu inloggen.';
    history.replaceState(null, '', '#/account');
  });
  const change = submit(async () => {
    await post('wachtwoord', { old, password });
    old = password = '';
    done = 'Wachtwoord gewijzigd.';
  });
  const logout = () =>
    run(async () => {
      await post('uitloggen');
      saveHostKey(''); // gedeeld apparaat: de volgende gebruiker krijgt jouw kamer niet
      location.hash = '#/';
    });
</script>

<main>
  <a class="back" href="#/"><Icon name="chevron-left" size={18} /> JukeQuiz</a>

  {#if reset && !done}
    <form class="card" onsubmit={setNew}>
      <h1>Nieuw wachtwoord</h1>
      <label>Nieuw wachtwoord <input type="password" bind:value={password} minlength="8" autocomplete="new-password" required /></label>
      <button disabled={busy}>Opslaan</button>
    </form>
  {:else if user}
    <section class="card">
      <h1>Je account</h1>
      <p><b>{user.name}</b><br /><span class="muted">{user.email}{user.role === 'admin' ? ' · admin' : ''}</span></p>
      <div class="row">
        <button type="button" onclick={() => (location.hash = '#/')}>Naar de startpagina</button>
        {#if user.role === 'admin'}<button class="ghost" type="button" onclick={() => (location.hash = '#/beheer')}>Beheer</button>{/if}
        <button class="ghost" type="button" onclick={logout} disabled={busy}>Uitloggen</button>
      </div>
    </section>
    <form class="card" onsubmit={change}>
      <h2>Wachtwoord wijzigen</h2>
      <label>Huidig wachtwoord <input type="password" bind:value={old} autocomplete="current-password" required /></label>
      <label>Nieuw wachtwoord <input type="password" bind:value={password} minlength="8" autocomplete="new-password" required /></label>
      <button disabled={busy}>Wijzigen</button>
    </form>
  {:else if user === null}
    <div class="card tabs" role="tablist">
      <button role="tab" aria-selected={tab === 'in'} class={{ ghost: tab !== 'in' }} type="button" onclick={() => ((tab = 'in'), (error = done = ''))}>Inloggen</button>
      <button role="tab" aria-selected={tab === 'aan'} class={{ ghost: tab !== 'aan' }} type="button" onclick={() => ((tab = 'aan'), (error = done = ''))}>Aanmelden</button>
    </div>
    {#if tab === 'in'}
      <form class="card" onsubmit={login}>
        <h1>Inloggen</h1>
        <label>E-mailadres <input type="email" bind:value={email} autocomplete="username" required /></label>
        <label>Wachtwoord <input type="password" bind:value={password} autocomplete="current-password" required /></label>
        <button disabled={busy}>Inloggen</button>
        <small class="muted">Wachtwoord vergeten? Vraag de beheerder om een link voor een nieuw wachtwoord.</small>
      </form>
    {:else}
      <form class="card" onsubmit={signup}>
        <h1>Aanmelden <span class="badge">beta</span></h1>
        <p class="muted">JukeQuiz is nu in een besloten beta. Na je aanmelding keurt een beheerder je account goed; daarna kun je inloggen en je eigen quizzes maken en hosten.</p>
        <label>Naam <input bind:value={name} maxlength="60" autocomplete="name" required /></label>
        <label>E-mailadres <input type="email" bind:value={email} autocomplete="username" required /></label>
        <label>Wachtwoord <input type="password" bind:value={password} minlength="8" autocomplete="new-password" required /> <small class="muted">Minstens 8 tekens</small></label>
        <button disabled={busy}>Aanmelden</button>
        <small class="muted">Zie ook de <a href="#/privacy">privacy-uitleg</a>.</small>
      </form>
    {/if}
  {/if}

  {#if error}<p class="card wrong" role="alert">{error}</p>{/if}
  {#if done}<p class="card ok" role="status"><Icon name="check" size={16} /> {done}</p>{/if}
</main>

<style>
  main { max-width: 460px; margin: 0 auto; padding: 2rem 1rem; display: grid; gap: 1rem; }
  .back { display: inline-flex; align-items: center; gap: 0.2rem; color: inherit; text-decoration: none; font-weight: 600; }
  form, section { display: grid; gap: 0.75rem; }
  h1 { margin: 0; font-size: 1.5rem; display: flex; align-items: center; gap: 0.5rem; }
  h2 { margin: 0; font-size: 1.15rem; }
  p { margin: 0; }
  label { display: grid; gap: 0.3rem; }
  .row { display: flex; flex-wrap: wrap; gap: 0.5rem; }
  .tabs { display: flex; gap: 0.5rem; padding: 0.5rem; }
  .tabs button { flex: 1; }
  .ok { display: flex; gap: 0.4rem; align-items: center; }
</style>
