<script lang="ts">
  import type { Snippet } from 'svelte';
  import Icon from './Icon.svelte';

  let { active, hostKey, editFile, canEdit = true, children }: { active: 'host' | 'edit' | 'play' | 'uitleg'; hostKey?: string; editFile?: string; canEdit?: boolean; children?: Snippet } = $props();
  const k = $derived(hostKey ? `?key=${encodeURIComponent(hostKey)}` : '');
</script>

<header class="topbar">
  <a class="brand" href="#/" aria-label="Muziekquiz (startpagina)"><Icon name="music" size={20} /><span class="bname">Muziekquiz</span></a>
  {#if hostKey}
    <nav>
      <a class={{ active: active === 'host' }} href="#/host{k}">Hosten</a>
      {#if canEdit}<a class={{ active: active === 'edit' }} href="#/edit{k}{editFile ? `&file=${encodeURIComponent(editFile)}` : ''}">Bewerken</a>{/if}
      <a href="#/tv{k}" target="_blank" rel="noopener">Tv-scherm <Icon name="external-link" size={14} /></a>
      <a class={{ active: active === 'uitleg' }} href="#/uitleg">Uitleg</a>
    </nav>
  {/if}
  <div class="right">{@render children?.()}</div>
</header>

<style>
  .topbar { position: sticky; top: 0; z-index: 15; display: flex; align-items: center; gap: 1.25rem; padding: 0 1rem; height: 52px; background: var(--brand); color: #fff; }
  .brand { display: inline-flex; align-items: center; gap: 0.45rem; color: #fff; text-decoration: none; font-weight: 700; font-size: 1.1rem; letter-spacing: 0.01em; }
  nav { display: flex; gap: 0.25rem; height: 100%; }
  nav a { display: inline-flex; align-items: center; gap: 0.3rem; padding: 0 0.6rem; color: rgba(255, 255, 255, 0.8); text-decoration: none; font-weight: 500; border-bottom: 2px solid transparent; }
  nav a:hover { color: #fff; }
  nav a.active { color: #fff; border-bottom-color: #fff; }
  .right { margin-left: auto; display: flex; align-items: center; gap: 0.75rem; font-size: 0.9rem; min-width: 0; }
  @media (max-width: 600px) {
    .topbar { gap: 0.6rem; padding: 0 0.6rem; }
    nav a { padding: 0 0.35rem; font-size: 0.9rem; }
    nav a:last-child { display: none; }
    .right { gap: 0.4rem; }
  }
  @media (max-width: 480px) {
    .bname { display: none; } /* alleen het nootje: ruimte voor knoppen */
    .topbar { gap: 0.4rem; }
  }
</style>
