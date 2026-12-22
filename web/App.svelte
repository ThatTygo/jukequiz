<script lang="ts">
  import Tv from './Tv.svelte';
  import Host from './Host.svelte';
  import Play from './Play.svelte';
  import Edit from './Edit.svelte';

  let hash = $state(location.hash);
  window.addEventListener('hashchange', () => (hash = location.hash));
  const route = $derived(hash.startsWith('#/tv') ? 'tv' : hash.startsWith('#/host') ? 'host' : hash.startsWith('#/edit') ? 'edit' : 'play');
</script>

{#if route === 'tv'}<Tv />{:else if route === 'host'}<Host />{:else if route === 'edit'}<Edit />{:else}<Play />{/if}
