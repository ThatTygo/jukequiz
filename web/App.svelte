<script lang="ts">
  import Tv from './Tv.svelte';
  import Host from './Host.svelte';
  import Play from './Play.svelte';
  import Edit from './Edit.svelte';
  import Home from './Home.svelte';
  import Uitleg from './Uitleg.svelte';
  import Privacy from './Privacy.svelte';
  import Account from './Account.svelte';
  import Beheer from './Beheer.svelte';

  let hash = $state(location.hash);
  window.addEventListener('hashchange', () => {
    // Het tv-scherm leest zijn sleutel bij het laden van de pagina: vanaf een ander scherm dus echt herladen.
    if (location.hash.startsWith('#/tv') && !hash.startsWith('#/tv')) return location.reload();
    hash = location.hash;
  });
  const route = $derived(hash.startsWith('#/tv') ? 'tv' : hash.startsWith('#/host') ? 'host' : hash.startsWith('#/edit') ? 'edit' : hash.startsWith('#/play') ? 'play' : hash.startsWith('#/uitleg') ? 'uitleg' : hash.startsWith('#/privacy') ? 'privacy' : hash.startsWith('#/account') ? 'account' : hash.startsWith('#/beheer') ? 'beheer' : 'home');
  // Startpagina en tv: rode strepen; werkschermen: licht en rustig.
  $effect(() => void (document.body.dataset.theme = route === 'tv' || route === 'home' || route === 'account' ? 'stripes' : 'app'));
</script>

{#if route === 'tv'}<Tv />{:else if route === 'host'}<Host />{:else if route === 'edit'}<Edit />{:else if route === 'play'}<Play />{:else if route === 'uitleg'}<Uitleg />{:else if route === 'privacy'}<Privacy />{:else if route === 'account'}<Account />{:else if route === 'beheer'}<Beheer />{:else}<Home />{/if}
