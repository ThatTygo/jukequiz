<script lang="ts">
  import { get, me, post, type Me } from './account.ts';
  import Icon from './Icon.svelte';

  type User = { id: number; email: string; name: string; status: 'pending' | 'active' | 'blocked'; role: 'user' | 'admin'; room: string | null; created: number };
  let self = $state<Me | null>();
  let users = $state<User[]>([]);
  let error = $state('');
  let busy = $state(false);
  let resetLink = $state<{ email: string; url: string }>();

  async function refresh() {
    try {
      users = await get<User[]>('beheer/accounts');
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
  }
  me().then((u) => {
    self = u;
    if (u?.role === 'admin') refresh();
  });

  const pending = $derived(users.filter((u) => u.status === 'pending'));
  const others = $derived(users.filter((u) => u.status !== 'pending'));

  async function act(u: User, action: string, ask?: string) {
    if (ask && !confirm(ask)) return;
    error = '';
    busy = true;
    try {
      const r = await post<{ reset?: string }>(`beheer/accounts/${u.id}`, { action });
      if (r.reset) resetLink = { email: u.email, url: `${location.origin}/#/account?reset=${r.reset}` };
      await refresh();
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      busy = false;
    }
  }
  const date = (ms: number) => new Date(ms).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric' });
  const STATUS = { pending: 'wacht', active: 'actief', blocked: 'geblokkeerd' };
</script>

<main>
  <a class="back" href="#/"><Icon name="chevron-left" size={18} /> JukeQuiz</a>
  <h1>Beheer</h1>

  {#if self === null || (self && self.role !== 'admin')}
    <p class="card wrong">Alleen voor admins. <a href="#/account">Inloggen</a></p>
  {:else if self}
    {#if error}<p class="card wrong" role="alert">{error}</p>{/if}
    {#if resetLink}
      <div class="card reset">
        <b>Link voor een nieuw wachtwoord voor {resetLink.email}</b>
        <small class="muted">24 uur geldig en één keer te gebruiken. Stuur hem zelf door (bijvoorbeeld via WhatsApp); er is nog geen mail.</small>
        <input readonly value={resetLink.url} onfocus={(e) => e.currentTarget.select()} />
        <div class="row">
          <button type="button" onclick={() => navigator.clipboard.writeText(resetLink!.url)}><Icon name="copy" size={16} /> Kopiëren</button>
          <button class="ghost" type="button" onclick={() => (resetLink = undefined)}>Sluiten</button>
        </div>
      </div>
    {/if}

    <section class="card">
      <h2>Aanmeldingen {#if pending.length}<span class="badge live">{pending.length}</span>{/if}</h2>
      {#if !pending.length}<p class="muted">Geen wachtende aanmeldingen.</p>{/if}
      <ul>
        {#each pending as u (u.id)}
          <li>
            <span class="who"><b>{u.name}</b> <small class="muted">{u.email} · {date(u.created)}</small></span>
            <span class="row">
              <button class="small" type="button" disabled={busy} onclick={() => act(u, 'approve')}><Icon name="check" size={15} /> Goedkeuren</button>
              <button class="small ghost" type="button" disabled={busy} onclick={() => act(u, 'reject', `Aanmelding van ${u.email} afwijzen en verwijderen?`)}>Afwijzen</button>
            </span>
          </li>
        {/each}
      </ul>
    </section>

    <section class="card">
      <h2>Accounts</h2>
      <ul>
        {#each others as u (u.id)}
          <li>
            <span class="who">
              <b>{u.name}</b>
              {#if u.role === 'admin'}<span class="badge live">admin</span>{/if}
              {#if u.status === 'blocked'}<span class="badge warn">{STATUS[u.status]}</span>{/if}
              <small class="muted">{u.email}{u.room ? ` · kamer ${u.room === 'main' ? 'van de server' : u.room}` : ''}</small>
            </span>
            <span class="row">
              <button class="small ghost" type="button" disabled={busy} onclick={() => act(u, 'reset')} title="Link voor een nieuw wachtwoord"><Icon name="key" size={15} /> Wachtwoord-link</button>
              {#if u.email !== self.email}
                {#if u.status === 'blocked'}
                  <button class="small ghost" type="button" disabled={busy} onclick={() => act(u, 'unblock')}>Deblokkeren</button>
                {:else}
                  <button class="small ghost" type="button" disabled={busy} onclick={() => act(u, 'block', `${u.email} blokkeren? Inloggen en hosten werkt dan niet meer (de quizzes blijven bewaard).`)}>Blokkeren</button>
                {/if}
                {#if u.role === 'admin'}
                  <button class="small ghost" type="button" disabled={busy} onclick={() => act(u, 'user', `${u.email} geen admin meer maken?`)}>Geen admin</button>
                {:else}
                  <button class="small ghost" type="button" disabled={busy} onclick={() => act(u, 'admin', `${u.email} admin maken? Die kan dan accounts beheren en Claude en prep gebruiken (op de limiet van de server).`)}>Admin maken</button>
                {/if}
              {/if}
            </span>
          </li>
        {/each}
      </ul>
    </section>
  {/if}
</main>

<style>
  main { max-width: 760px; margin: 0 auto; padding: 2rem 1rem; display: grid; gap: 1rem; }
  .back { display: inline-flex; align-items: center; gap: 0.2rem; color: inherit; text-decoration: none; font-weight: 600; }
  h1 { margin: 0; }
  h2 { margin: 0 0 0.5rem; font-size: 1.15rem; display: flex; align-items: center; gap: 0.5rem; }
  ul { list-style: none; margin: 0; padding: 0; display: grid; }
  li { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.5rem; padding: 0.6rem 0; border-top: 1px solid var(--line-soft); }
  li:first-child { border-top: 0; }
  .who { display: flex; flex-wrap: wrap; align-items: center; gap: 0.4rem; }
  .who small { flex-basis: 100%; }
  .row { display: flex; flex-wrap: wrap; gap: 0.4rem; }
  .reset { display: grid; gap: 0.5rem; }
</style>
