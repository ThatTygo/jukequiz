<script lang="ts">
  import TopBar from './TopBar.svelte';

  // Contactadres staat in .env op de server (CONTACT_EMAIL); zonder adres: via de host.
  let contact = $state<string>();
  fetch('/api/info').then((r) => r.json()).then((j) => (contact = j.contact)).catch(() => {});
</script>

<TopBar active="uitleg" />

<main class="card">
  <h1>Privacy</h1>
  <p>Spelen kan zonder account. Dit is wat er van je wordt bewaard, en hoe lang.</p>

  <h2>Spelers</h2>
  <ul>
    <li><b>Je naam, antwoorden en punten</b> staan op de server, bij de kamer waarin je speelt. De host en het tv-scherm van die kamer zien ze.</li>
    <li>Na <b>24 uur</b> zonder activiteit worden de spelers en antwoorden van een kamer <b>verwijderd</b>.</li>
    <li>Op je eigen telefoon onthoudt de browser je naam, de kamercode en een willekeurig speler-ID, zodat je na het herladen verder kunt. Dit staat alleen op je telefoon.</li>
  </ul>

  <h2>Hosts</h2>
  <ul>
    <li>Wie een kamer maakt, krijgt een geheime host-sleutel. Die onthoudt de browser van de host. Voor een kamer zonder account bewaart de server alleen een hash ervan; bij een account staat de sleutel ook bij het account, zodat je hem na het inloggen terugkrijgt.</li>
    <li>Log je in bij Spotify, dan bewaart de server de toegangscode van Spotify bij je kamer, zodat het tv-scherm muziek kan afspelen. Die wordt samen met de kamer verwijderd.</li>
  </ul>

  <h2>Accounts</h2>
  <ul>
    <li>Bij je aanmelding bewaren we je <b>naam en e-mailadres</b>. Een beheerder ziet die om je aanmelding goed te keuren.</li>
    <li>Je <b>wachtwoord</b> bewaren we niet zelf, alleen een hash (scrypt) waarmee we het kunnen controleren.</li>
    <li>Inloggen zet een cookie (<code>jq_sessie</code>, 30 dagen) dat alleen dient om ingelogd te blijven. In de database staat alleen een hash ervan.</li>
    <li>Je <b>quizzes</b> en hun laatste 30 versies staan bij je account. Alleen jij ziet ze (en wie je quiz speelt, tijdens het spel).</li>
    <li><b>Foto's</b> die je bij een vraag uploadt, worden in je browser eerst verkleind en zonder extra gegevens (zoals camera of locatie) opgeslagen. Ze hebben een lange, niet te raden naam en zijn alleen te zien voor wie die naam kent: jij in de editor en de spelers tijdens die vraag. Upload alleen foto's die je mag gebruiken.</li>
    <li>Elke nacht maakt de server een back-up; back-ups worden na 14 dagen verwijderd.</li>
    <li>Je account en je quizzes laten verwijderen? Vraag het via het contactadres hieronder.</li>
  </ul>

  <h2>Verbindingen</h2>
  <ul>
    <li>Je IP-adres gebruikt de server alleen in het geheugen, om misbruik tegen te gaan (bijvoorbeeld het raden van kamercodes). Het wordt niet in de kamer opgeslagen.</li>
    <li>Het tv-scherm speelt muziek via <b>Spotify</b> en soms video via <b>YouTube</b>. Daarvoor gelden de privacyregels van die diensten.</li>
    <li>Alle verbindingen zijn versleuteld (https), met een sleuteluitwisseling die ook tegen toekomstige quantumcomputers bestand is (ML-KEM) in browsers die dat ondersteunen.</li>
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
