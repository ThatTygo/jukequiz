<script lang="ts">
  import TopBar from './TopBar.svelte';

  // Contactadres staat in .env op de server (CONTACT_EMAIL); zonder adres: via de host.
  let contact = $state<string>();
  fetch('/api/info').then((r) => r.json()).then((j) => (contact = j.contact)).catch(() => {});
</script>

<TopBar active="uitleg" />

<main class="card">
  <h1>Privacy</h1>
  <p>Deze muziekquiz werkt zonder account. Dit is wat er van je wordt bewaard, en hoe lang.</p>

  <h2>Spelers</h2>
  <ul>
    <li><b>Je naam, antwoorden en punten</b> staan op de server, bij de kamer waarin je speelt. De host en het tv-scherm van die kamer zien ze.</li>
    <li>Een kamer die <b>24 uur</b> niet gebruikt is, wordt met alles erin <b>verwijderd</b>.</li>
    <li>Op je eigen telefoon onthoudt de browser je naam, de kamercode en een willekeurig speler-ID, zodat je na het herladen verder kunt. Dit staat alleen op je telefoon.</li>
  </ul>

  <h2>Hosts</h2>
  <ul>
    <li>Wie een kamer maakt, krijgt een geheime host-sleutel. Die onthoudt de browser van de host. De server bewaart alleen een versleutelde vorm (hash) ervan.</li>
    <li>Log je in bij Spotify, dan bewaart de server de toegangscode van Spotify bij je kamer, zodat het tv-scherm muziek kan afspelen. Die wordt samen met de kamer verwijderd.</li>
  </ul>

  <h2>Verbindingen</h2>
  <ul>
    <li>Je IP-adres gebruikt de server alleen in het geheugen, om misbruik tegen te gaan (bijvoorbeeld het raden van kamercodes). Het wordt niet in de kamer opgeslagen.</li>
    <li>Het tv-scherm speelt muziek via <b>Spotify</b> en soms video via <b>YouTube</b>. Daarvoor gelden de privacyregels van die diensten.</li>
    <li>Er zijn geen advertenties, geen trackers en geen analysediensten.</li>
  </ul>

  <h2>Contact</h2>
  <p>
    {#if contact}Vragen, of iets laten verwijderen? Mail naar <a href="mailto:{contact}">{contact}</a>.
    {:else}Vragen, of iets laten verwijderen? Vraag het aan de host van je quiz.{/if}
  </p>
</main>

<style>
  main { max-width: 680px; margin: 1.5rem auto; padding: 1.5rem; }
  h1 { margin-top: 0; }
  h2 { font-size: 1.15rem; margin: 1.3rem 0 0.4rem; }
  ul { padding-left: 1.2rem; display: grid; gap: 0.35rem; }
</style>
