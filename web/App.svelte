<script lang="ts">
  import Tv from './Tv.svelte';
  import Host from './Host.svelte';
  import Play from './Play.svelte';

  let hash = $state(location.hash);
  window.addEventListener('hashchange', () => (hash = location.hash));
  const route = $derived(hash.startsWith('#/tv') ? 'tv' : hash.startsWith('#/host') ? 'host' : 'play');
</script>

{#if route === 'tv'}<Tv />{:else if route === 'host'}<Host />{:else}<Play />{/if}
