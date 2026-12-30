<script lang="ts" module>
  // Alleen deze Tabler-iconen komen in de bundel. Nieuw icoon nodig? Zet de naam in de lijst.
  const files = import.meta.glob(
    '../node_modules/@tabler/icons/icons/outline/{device-mobile,adjustments-horizontal,edit,device-tv,chevron-right,sparkles,trash,player-play,player-pause,player-stop,player-skip-forward,plus,chevron-up,chevron-down,x,history,arrow-back-up,arrow-forward-up,music,alert-triangle,check,external-link,refresh,search,home,device-floppy,arrow-left,list-details,eye,copy,pencil,dots-vertical,users,trophy,clock,file-plus,brand-spotify,brand-youtube,eye-off,layout-dashboard,settings,help-circle,qrcode,arrow-right,bulb,wifi,message-question,ear,chevron-left,key,login,logout,user,shield,photo,movie,link,school,grip-vertical}.svg',
    { query: '?raw', import: 'default', eager: true },
  ) as Record<string, string>;
  const inner = Object.fromEntries(
    Object.entries(files).map(([path, svg]) => [path.split('/').pop()!.replace('.svg', ''), svg.replace(/^[\s\S]*?<svg[^>]*>|<\/svg>\s*$/g, '')]),
  );
</script>

<script lang="ts">
  let { name, size = 18, label }: { name: string; size?: number; label?: string } = $props();
</script>

<svg
  class="icon"
  width={size}
  height={size}
  viewBox="0 0 24 24"
  fill="none"
  stroke="currentColor"
  stroke-width="1.8"
  stroke-linecap="round"
  stroke-linejoin="round"
  role={label ? 'img' : undefined}
  aria-label={label}
  aria-hidden={label ? undefined : 'true'}
>{@html inner[name] ?? ''}</svg>

<style>
  .icon { flex: none; vertical-align: -0.2em; }
</style>
