<script lang="ts">
  import type { Answer, Question, QuestionType } from '../shared/types.ts';
  import { BASE_POINTS } from '../shared/settings.ts';
  import { TYPE_NAMES } from '../shared/quiz.ts';
  import { roundInfo } from './format.ts';
  import TopBar from './TopBar.svelte';
  import Icon from './Icon.svelte';
  import Input from './questions/Input.svelte';
  import Puzzle from './questions/Puzzle.svelte';
  import Cards from './Cards.svelte';
  import { grade } from '../server/scoring.ts';

  /** Uitleg met voorbeelden: voor spelers, hosts en quizmakers. Gebruikt waar het kan de echte onderdelen van de quiz. */
  const PARTS = [
    { id: 'schermen', name: 'Hoe het werkt' },
    { id: 'spelers', name: 'Meedoen' },
    { id: 'host', name: 'Hosten' },
    { id: 'vragen', name: 'Vraagsoorten' },
    { id: 'maken', name: 'Quiz maken' },
    { id: 'tips', name: 'Tips' },
  ];
  const go = (id: string, behavior: ScrollBehavior = 'smooth') => document.getElementById(`u-${id}`)?.scrollIntoView({ behavior, block: 'start' });
  // #/uitleg?deel=spelers: meteen naar dat deel (bv. vanaf het meedoen-scherm)
  const deel = new URLSearchParams(location.hash.split('?')[1] ?? '').get('deel');
  $effect(() => void (deel && setTimeout(() => go(deel, 'instant'), 50)));

  // Probeer-het-zelf op de "telefoon": meedoen → antwoorden → uitslag, nagekeken zoals in het echte spel.
  const demoQ: Question = { type: 'title_artist', songs: [{ title: 'Dancing Queen', artists: ['ABBA'], year: 1976, startMs: 0, durationMs: 0 }] };
  let demoStep = $state<'join' | 'vraag' | 'uitslag'>('join');
  let demoName = $state('');
  let demoSent = $state<Answer>();
  const demoParts = $derived(demoStep === 'uitslag' ? grade(demoQ, demoSent) : []);
  const demoPoints = $derived(demoParts.reduce((n, p) => n + p.points, 0));
  const demoReset = () => ((demoStep = 'join'), (demoSent = undefined));

  const s = (title: string) => ({ title, artists: ['?'], year: 0, startMs: 0, durationMs: 0 });
  const SAMPLES: Partial<Record<QuestionType, Question>> = {
    rebus: { type: 'rebus', variant: 'emoji', puzzle: [{ emoji: '🐝' }, '+', { emoji: '🎸', minus: 'G' }], songs: [s('?')] },
    year_decade: { type: 'year_decade', options: [1970, 1980, 1990, 2000], songs: [s('?')] },
    year_order: { type: 'year_order', songs: [s('a'), s('b'), s('c')] },
    medley: { type: 'medley', songs: [s('1'), s('2'), s('3'), s('4')] },
    connection: { type: 'connection', songs: [s('a'), s('b'), s('c'), s('d')] },
  };
  const TYPES = Object.keys(TYPE_NAMES) as QuestionType[];
  const FLOW: [string, string, string][] = [
    ['Lobby', 'Spelers melden zich aan', 'Start quiz'],
    ['Ronde-intro', 'Uitleg van de ronde op de tv', 'Eerste vraag'],
    ['Vraag open', 'Muziek speelt, spelers antwoorden', 'Sluit vraag'],
    ['Gesloten', 'Jij kijkt na (✓/✗)', 'Onthul antwoord'],
    ['Onthulling', 'Antwoord en punten op de tv', 'Volgende'],
    ['Tussenstand', 'Na de laatste vraag van een ronde', 'Volgende ronde'],
    ['Eindstand', 'Na de laatste vraag van de quiz', 'Terug naar de lobby'],
  ];
</script>

<TopBar active="uitleg" />

<main>
  <header class="hero">
    <span class="eyebrow">Uitleg</span>
    <h1>Zo werkt JukeQuiz</h1>
    <p class="muted">In een paar minuten klaar om mee te spelen, te hosten of zelf een quiz te maken.</p>
  </header>

  <nav class="toc" aria-label="Onderdelen">
    {#each PARTS as p (p.id)}<button class="small ghost" type="button" onclick={() => go(p.id)}>{p.name}</button>{/each}
  </nav>

  <!-- ===================== 1. drie schermen ===================== -->
  <section id="u-schermen" class="card">
    <h2><Icon name="sparkles" /> Hoe het werkt: drie schermen</h2>
    <div class="trio" aria-hidden="true">
      <figure>
        <div class="laptop"><div class="lscreen"><span class="bar"></span><span class="btn">Sluit vraag</span><span class="row"></span><span class="row"></span></div><div class="lbase"></div></div>
        <figcaption><b>Host-paneel</b><small>Laptop of tablet van de quizmaster: starten, sluiten, onthullen, nakijken.</small></figcaption>
      </figure>
      <span class="arrow"><Icon name="arrow-right" size={28} /></span>
      <figure>
        <div class="tv"><div class="tscreen"><small>Ronde 1 · vraag 2</small><b>Wie en wat?</b><span class="eq"><i></i><i></i><i></i><i></i></span></div><div class="stand"></div></div>
        <figcaption><b>Tv-scherm</b><small>Speelt de muziek en toont vragen, timer, antwoorden en de stand.</small></figcaption>
      </figure>
      <span class="arrow back"><Icon name="arrow-right" size={28} /></span>
      <figure>
        <div class="phones"><div class="phone mini"><span class="pbar"></span><span class="field"></span><span class="field"></span><span class="pbtn"></span></div><div class="phone mini"><span class="pbar"></span><span class="field"></span><span class="field"></span><span class="pbtn"></span></div></div>
        <figcaption><b>Telefoons</b><small>Elke speler antwoordt op zijn eigen telefoon. Niets installeren.</small></figcaption>
      </figure>
    </div>
    <p class="note"><Icon name="wifi" size={18} /> Alles gaat via de browser. Spelers kunnen op wifi of 4G/5G zitten; getest met 150 spelers tegelijk.</p>
  </section>

  <!-- ===================== 2. spelers ===================== -->
  <section id="u-spelers" class="card">
    <h2><Icon name="device-mobile" /> Meedoen als speler</h2>
    <ol class="steps">
      <li>
        <div class="vis">
          <div class="tv small"><div class="tscreen qr"><span class="qrbox"><Icon name="qrcode" size={44} /></span><span><small>Kamercode</small><b class="code">ABCD</b></span></div><div class="stand"></div></div>
        </div>
        <div class="txt"><b>1. Scan de QR-code op de tv</b><p>Richt je camera op de QR-code in de lobby. Geen camera? Ga naar het adres op de tv en typ de <b>kamercode</b> (4 of 6 letters).</p></div>
      </li>
      <li>
        <div class="vis">
          <div class="phone"><span class="pbar">JukeQuiz</span><div class="pbody"><small class="lbl">Kamercode</small><span class="input">ABCD</span><small class="lbl">Naam</small><span class="input">Anna</span><span class="pbtn">Meedoen</span></div></div>
        </div>
        <div class="txt"><b>2. Vul je naam in</b><p>Tik op <b>Meedoen</b>. Je ziet je naam meteen op de tv verschijnen.</p></div>
      </li>
      <li>
        <div class="vis">
          <div class="phone tall demo">
            <span class="pbar">JukeQuiz {#if demoStep === 'uitslag'}<span class="pts">{demoPoints} pt</span>{:else}<span class="pts">probeer!</span>{/if}</span>
            <div class="pbody">
              {#if demoStep === 'join'}
                <form onsubmit={(e) => (e.preventDefault(), demoName.trim() && (demoStep = 'vraag'))}>
                  <small class="lbl">Kamercode</small>
                  <span class="input">ABCD</span>
                  <small class="lbl">Naam</small>
                  <input placeholder="Jouw naam" bind:value={demoName} maxlength="24" autocomplete="off" />
                  <button disabled={!demoName.trim()}>Meedoen</button>
                </form>
              {:else if demoStep === 'vraag'}
                <small class="lbl">Vraag 1 van 5 · {demoName}</small>
                <b class="ask">Wat is de titel en wie is de artiest?</b>
                <small class="muted hear"><Icon name="ear" size={14} /><span>Stel je voor: je hoort <i>Dancing Queen</i> van ABBA. Probeer ook eens een tikfout.</span></small>
                <Input q={demoQ} sent={demoSent} onsubmit={(a) => (demoSent = a)} />
                {#if demoSent}<button class="ghost" type="button" onclick={() => (demoStep = 'uitslag')}>Host onthult <Icon name="arrow-right" size={14} /></button>{/if}
              {:else}
                <b class={demoPoints ? 'plus' : 'no'}>{demoPoints ? `+${demoPoints} punt${demoPoints > 1 ? 'en' : ''}` : 'Geen punten'}</b>
                <small class="muted">Dancing Queen – ABBA</small>
                <ul class="parts">{#each demoParts as p (p.label)}<li><span>{p.label}</span><b class={p.points ? 'ok' : 'no'}>{p.points ? '✓' : '✗'} {p.points}</b></li>{/each}</ul>
                <small class="lbl">Je staat op plek</small><b class="rank">#1</b>
              {/if}
            </div>
          </div>
          {#if demoStep !== 'join'}<button class="small ghost reset" type="button" onclick={demoReset}><Icon name="refresh" size={14} /> Opnieuw proberen</button>{/if}
        </div>
        <div class="txt">
          <b>3. Luister en antwoord</b>
          <p>Typ je antwoord en tik op <b>Insturen</b>. Tot de host de vraag sluit kun je het nog wijzigen met <b>Wijzig antwoord</b>.</p>
          <p><b>Vergeten in te sturen?</b> Wat je hebt ingevuld telt automatisch mee als de vraag sluit. Weet je het niet, tik dan op <b>Pas</b>.</p>
          <p class="try"><Icon name="arrow-right" size={16} /><span>Probeer het op de telefoon: doe mee, stuur een antwoord in en zie hoe het wordt nagekeken.</span></p>
        </div>
      </li>
      <li>
        <div class="vis">
          <div class="phone"><span class="pbar">JukeQuiz <span class="pts">7 pt</span></span><div class="pbody"><b class="plus">+1 punt</b><ul class="parts"><li><span>Titel</span><b class="ok">✓ 1</b></li><li><span>Artiest</span><b class="no">✗ 0</b></li></ul><small class="lbl">Je staat op plek</small><b class="rank">#3</b></div></div>
        </div>
        <div class="txt"><b>4. Punten bij het onthullen</b><p>Na het onthullen zie je per onderdeel of het goed was, je punten en je plek. Kleine tikfouten, hoofdletters en "The" tellen niet mee.</p></div>
      </li>
      <li>
        <div class="vis cards"><span class="name">Bram <Cards count={1} /></span><span class="name">Cas <Cards count={2} /></span></div>
        <div class="txt"><b>Gele en rode kaarten</b><p>Spieken of voorzeggen? De host kan een gele kaart geven, met een reden. De tweede gele kaart wordt rood en kost punten (standaard 3).</p></div>
      </li>
    </ol>
    <p class="note"><Icon name="bulb" size={18} /> Telefoon op slot, wifi weg of pagina dicht? Open dezelfde pagina opnieuw: je plek en punten blijven bewaard.</p>
  </section>

  <!-- ===================== 3. host ===================== -->
  <section id="u-host" class="card">
    <h2><Icon name="adjustments-horizontal" /> Hosten</h2>
    <h3>Voorbereiden</h3>
    <ol class="plain">
      <li><b>Inloggen</b> en dan <b>Hosten</b> op de startpagina: je komt in je eigen kamer. (Zonder account: de eerste keer vul je de host-sleutel in; daarna onthoudt het apparaat hem.)</li>
      <li><b>Quiz kiezen:</b> kies een quiz en laad hem. Solo of teams kies je ook hier.</li>
      <li><b>Tv-scherm:</b> open op de computer aan de tv <b>Tv-scherm</b> en klik <b>Start tv-scherm</b> (nodig voor geluid). Andere tv zonder sleutel? Zet <i>Tv-scherm</i> op <i>Extern</i> en typ de koppelcode over.</li>
      <li><b>Spotify:</b> log één keer in via het host-paneel (Spotify Premium). De muziek klinkt alleen op de tv.</li>
    </ol>

    <h3>Tijdens het spel: steeds de grote knop</h3>
    <div class="flow" role="list">
      {#each FLOW as [phase, desc, btn], i (phase)}
        <div class="fstep" role="listitem"><b>{phase}</b><small>{desc}</small><span class="fbtn">{btn}</span></div>
        {#if i < FLOW.length - 1}<span class="farrow" aria-hidden="true"><Icon name="chevron-right" /></span>{/if}
      {/each}
    </div>
    <p class="muted small">Na de laatste ronde komt de eindstand. Met <b>Terug</b> ga je een stap terug, met <b>Overslaan</b> sla je een vraag over.</p>

    <h3>Nakijken</h3>
    <div class="mockrow" aria-hidden="true">
      <span class="who"><i class="dot"></i>Anna</span>
      <span class="ans">Take on me – Aha</span>
      <span class="chk">Titel <span class="yes">✓</span><span class="g">✗</span></span>
      <span class="chk">Artiest <span class="g">✓</span><span class="noo">✗</span></span>
      <span class="sc">12</span>
      <span class="adj">+1 −1</span>
      <span class="yc"></span>
    </div>
    <p>Elk ingestuurd antwoord wordt meteen automatisch nagekeken, dus je kunt al nakijken terwijl de vraag nog open staat. Stuurt iemand daarna een ander antwoord in, dan zie je <b>gewijzigd: opnieuw nakijken</b>. Jij hebt het laatste woord: tik op ✓ of ✗ om een onderdeel goed of fout te rekenen. Met <b>+1/−1</b> geef je extra punten, met het gele kaartje een waarschuwing.</p>

    <h3>Handig om te weten</h3>
    <div class="grid2">
      <div><b>Afspeelbalk</b><small>Klik op de balk om vanaf daar te spelen, ook verder dan het fragment.</small></div>
      <div><b>Timer</b><small>Seconden per vraag, eventueel daarna automatisch sluiten. +15 sec kan altijd.</small></div>
      <div><b>Instellingen</b><small>Per quiz opslaan: rondes aan/uit, punten × 2, strafpunten, stijl, fragmentlengte.</small></div>
      <div><b>Indeling</b><small>Zelf kiezen welke blokken je ziet in het host-paneel, en waar.</small></div>
      <div><b>Overzicht</b><small>Hele quiz in één lijst, met antwoorden, tijdsschatting en hoeveel spelers het goed hadden.</small></div>
      <div><b>Opnieuw beginnen</b><small>Terug naar de lobby: scores weg, spelers blijven met dezelfde code.</small></div>
    </div>
  </section>

  <!-- ===================== 4. vraagsoorten ===================== -->
  <section id="u-vragen" class="card">
    <h2><Icon name="message-question" /> Vraagsoorten</h2>
    <div class="types">
      {#each TYPES as t (t)}
        <article class="type">
          <div class="tvis" aria-hidden="true">
            {#if SAMPLES[t]}<div class={['zoom', { wide: t === 'year_decade' }]}><Puzzle q={SAMPLES[t]!} label="" /></div>
            {:else if t === 'title_artist' || t === 'intro' || t === 'outro'}<span class="eq big"><i></i><i></i><i></i><i></i><i></i></span>{#if t === 'intro'}<small class="stop">stopt voor de zang</small>{:else if t === 'outro'}<small class="stop">laatste 20 sec</small>{/if}
            {:else if t === 'year_exact'}<b class="huge">19??</b>
            {:else if t === 'timeline'}<span class="tl"><span>1979</span><span class="q">?</span><span>1995</span><span>2008</span></span>
            {:else if t === 'lyrics_finish'}<span class="lyr">♪ …en dan zing ik <u>&nbsp;?&nbsp;?&nbsp;?&nbsp;</u></span>
            {:else if t === 'translated'}<span class="lyr it">“Mijn hart zal doorgaan…”</span>
            {:else if t === 'parody'}<span class="lyr"><Icon name="ear" size={30} /> parodie → origineel?</span>
            {:else if t === 'artist_photo'}<span class="lyr"><Icon name="photo" size={30} /> wie is dit?</span>
            {:else if t === 'video_still'}<span class="lyr"><Icon name="movie" size={30} /> stilstaand beeld</span>
            {:else if t === 'trivia'}<span class="lyr"><Icon name="school" size={30} /> A · B · C · D</span>
            {:else if t === 'soundtrack'}<span class="lyr"><Icon name="movie" size={30} /> ♪ welke film?</span>{/if}
          </div>
          <b>{TYPE_NAMES[t]}</b>
          <small>{roundInfo[t]}</small>
          <small class="pt">Punten: {BASE_POINTS[t]}</small>
        </article>
      {/each}
    </div>
  </section>

  <!-- ===================== 5. quiz maken ===================== -->
  <section id="u-maken" class="card">
    <h2><Icon name="file-plus" /> Zelf een quiz maken</h2>
    <ol class="steps compact">
      <li>
        <div class="vis"><div class="form-mock"><small class="lbl">Spotify-playlist</small><span class="input">open.spotify.com/playlist/…</span><span class="chips"><i>Wie en wat</i><i>Jaartal</i><i>Rebus</i><i>Medley</i></span><span class="pbtn">Quiz maken</span></div></div>
        <div class="txt"><b>1. Nieuwe quiz</b><p>Op de startpagina: <b>Nieuwe quiz</b>. Plak de link van een Spotify-playlist, kies de rondes en hoeveel vragen. De quiz zoekt jaartallen, songteksten en fragmenten erbij; Claude maakt rebussen, vertalingen en parodieën. Je ziet de voortgang live.</p></div>
      </li>
      <li>
        <div class="vis"><div class="form-mock"><span class="qrow"><i class="warn"></i>Take on me – a-ha <small>▶</small></span><span class="qrow">Africa – Toto <small>▶</small></span><span class="qrow">Vogue – Madonna <small>▶</small></span><span class="pbtn ghosty">Claude: pas aan</span></div></div>
        <div class="txt"><b>2. Nakijken en bijwerken</b><p>In <b>Bewerken</b> zie je elke vraag, met waarschuwingen als er iets mist. Luister met ▶, pas teksten of fragmenten aan, voeg nummers toe of laat Claude een vraag aanpassen. <b>Opslaan</b> bewaart een versie, zodat je altijd terug kunt.</p></div>
      </li>
      <li>
        <div class="vis"><div class="form-mock"><span class="qrow">📷 Wie is dit? <small>foto</small></span><span class="qrow">❓ Kennisvraag <small>A B C D</small></span><span class="qrow">🎬 Film, serie of game</span></div></div>
        <div class="txt"><b>Zelf vragen maken, zonder AI</b><p>Vink ze aan bij <b>Nieuwe quiz van playlist</b> (de quiz zet ze klaar), of kies in de editor onderaan <b>Ronde toevoegen</b>. Daarna vul je de vragen zelf in: <b>Artiest herkennen</b> (upload een jeugdfoto, of dek een bandlid af met een zwart vlak), <b>Videoclip</b> (plak een screenshot), <b>De rode draad</b> (kies 3–6 nummers en typ het verband), <b>Muziekkennis</b> (eigen vraag, open of meerkeuze) en <b>Film, serie of game</b> (kies de tune en typ waar hij bij hoort).</p></div>
      </li>
      <li>
        <div class="vis"><div class="form-mock"><span class="qrow">Timer <small>30 sec</small></span><span class="qrow">Medley <small>× 2</small></span><span class="qrow">Rode kaart <small>−3</small></span></div></div>
        <div class="txt"><b>3. Instellingen</b><p>Via <b>Instellingen</b> in het host-paneel sla je per quiz de timer, punten, rondes en stijl op. Bij het laden staat alles meteen goed.</p></div>
      </li>
    </ol>
  </section>

  <!-- ===================== 6. tips ===================== -->
  <section id="u-tips" class="card">
    <h2><Icon name="help-circle" /> Tips en problemen</h2>
    <details><summary>Er komt geen geluid uit de tv</summary><p>Klik op de tv op <b>Start tv-scherm</b> (een browser speelt pas geluid na een klik). Controleer in het host-paneel of Spotify ingelogd is, en of het volume van de tv en de browser-tab aan staat.</p></details>
    <details><summary>Een speler is eruit gevallen</summary><p>Dezelfde pagina opnieuw openen (of de QR-code opnieuw scannen) is genoeg: de telefoon meldt zich vanzelf weer aan met dezelfde naam, plek en punten.</p></details>
    <details><summary>"Die naam is al bezet"</summary><p>Iemand gebruikt die naam al. Kies een andere, bijvoorbeeld met je achternaam erbij.</p></details>
    <details><summary>Hoeveel spelers kunnen meedoen?</summary><p>Getest met 150 spelers tegelijk zonder vertraging; het maximum is 200. Een goede wifi helpt, maar 4G/5G werkt ook.</p></details>
    <details><summary>Iemand stuurde per ongeluk niets in</summary><p>Wat er was ingevuld telt automatisch mee bij het sluiten. In het host-paneel staat dan <i>(automatisch)</i> achter het antwoord. Je kunt altijd zelf ✓/✗ of +1 geven.</p></details>
    <details><summary>De verkeerde vraag gesloten of onthuld</summary><p>Tik op <b>Terug</b>: een gesloten vraag gaat weer open (de punten van die vraag vervallen tot je opnieuw sluit).</p></details>
  </section>
</main>

<style>
  main { max-width: 980px; margin: 0 auto; padding: 1.5rem 1rem 4rem; display: grid; gap: 1.25rem; }
  .hero h1 { margin: 0.2rem 0 0.3rem; font-size: clamp(1.8rem, 5vw, 2.6rem); }
  .hero p { margin: 0; }
  .toc { position: sticky; top: 52px; z-index: 5; display: flex; flex-wrap: wrap; gap: 0.4rem; padding: 0.5rem 0; background: var(--app); }
  section { display: grid; gap: 0.9rem; scroll-margin-top: 110px; }
  h2 { display: flex; align-items: center; gap: 0.5rem; margin: 0; font-size: 1.45rem; }
  h3 { margin: 0.4rem 0 0; font-size: 1.1rem; }
  p { margin: 0; }
  .note { display: flex; gap: 0.5rem; align-items: flex-start; background: var(--accent-soft); border-radius: var(--radius); padding: 0.6rem 0.8rem; font-size: 0.92rem; }
  .small { font-size: 0.88rem; }

  /* apparaten */
  .trio { display: grid; grid-template-columns: 1fr auto 1fr auto 1fr; align-items: center; gap: 0.6rem; }
  figure { margin: 0; display: grid; justify-items: center; gap: 0.6rem; text-align: center; }
  figcaption { display: grid; gap: 0.15rem; }
  figcaption small { color: var(--muted); font-size: 0.82rem; }
  .arrow { color: var(--accent); }
  .arrow.back { transform: scaleX(-1); }
  .laptop { width: 150px; }
  .lscreen { height: 90px; background: var(--app); border: 6px solid #2a2f35; border-radius: 6px 6px 0 0; display: grid; align-content: start; gap: 5px; padding: 0 0 6px; overflow: hidden; }
  .lscreen .bar { height: 12px; background: var(--brand); }
  .lscreen .btn { justify-self: start; margin-left: 8px; background: var(--accent); color: #fff; font-size: 0.55rem; font-weight: 700; padding: 3px 6px; border-radius: 3px; }
  .lscreen .row { height: 8px; margin: 0 8px; background: var(--line); border-radius: 2px; }
  .lbase { height: 8px; background: #3a4048; border-radius: 0 0 8px 8px; margin: 0 -12px; }
  .tv { width: 170px; }
  .tv.small { width: 190px; }
  .tscreen { aspect-ratio: 16 / 9; background: var(--page-bg); color: var(--on-page); border: 6px solid #1b1f23; border-radius: 6px; display: grid; place-items: center; align-content: center; gap: 2px; font-family: var(--font); }
  .tscreen small { font-size: 0.55rem; opacity: 0.8; }
  .tscreen b { font-size: 0.95rem; }
  .tscreen.qr { grid-auto-flow: column; gap: 10px; }
  .tscreen.qr > span:last-child { display: grid; text-align: left; }
  .qrbox { background: #fff; color: #111; border-radius: 4px; display: grid; place-items: center; padding: 2px; }
  .code { background: #fff; color: var(--accent); padding: 0 0.3em; border-radius: 3px; letter-spacing: 0.12em; }
  .stand { width: 40px; height: 10px; margin: 0 auto; background: #1b1f23; border-radius: 0 0 4px 4px; }
  .eq { display: inline-flex; gap: 3px; align-items: flex-end; height: 18px; }
  .eq i { width: 4px; background: currentColor; border-radius: 2px; animation: eqb 0.9s ease-in-out infinite alternate; }
  .eq i:nth-child(2) { animation-delay: 0.2s; } .eq i:nth-child(3) { animation-delay: 0.4s; } .eq i:nth-child(4) { animation-delay: 0.1s; } .eq i:nth-child(5) { animation-delay: 0.3s; }
  .eq.big { height: 40px; color: var(--on-page); } .eq.big i { width: 8px; }
  @keyframes eqb { from { height: 20%; } to { height: 100%; } }
  .phones { display: flex; gap: 8px; }
  .phone { width: 190px; background: var(--app); border: 6px solid #1b1f23; border-radius: 18px; overflow: hidden; display: grid; align-content: start; font-family: var(--font); text-align: left; }
  .phone.tall { width: 250px; }
  .phone.mini { width: 56px; height: 100px; border-width: 4px; border-radius: 10px; gap: 5px; padding-bottom: 6px; }
  .phone.mini .pbar { height: 10px; padding: 0; }
  .phone.mini .field { height: 9px; margin: 0 5px; background: #fff; border: 1px solid var(--line); border-radius: 2px; }
  .phone.mini .pbtn { height: 10px; margin: 0 5px; padding: 0; }
  .pbar { background: var(--brand); color: #fff; font-weight: 700; font-size: 0.75rem; padding: 0.4rem 0.6rem; display: flex; justify-content: space-between; }
  .pts { background: rgba(255, 255, 255, 0.2); padding: 0 0.4em; border-radius: 99px; }
  .pbody { display: grid; gap: 0.35rem; padding: 0.6rem; font-size: 0.85rem; }
  .pbody :global(form) { gap: 0.45rem; }
  .pbody :global(input) { padding: 0.4em 0.6em; font-size: 16px; } /* kleiner dan 16px: iPhone zoomt in bij tikken */
  .pbody :global(button) { font-size: 0.85rem; padding: 0.45em 0.7em; }
  .pbody :global(p) { font-size: 0.75rem; }
  .lbl { font-size: 0.65rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: var(--muted); }
  .input { background: #fff; border: 1px solid var(--line); border-radius: var(--radius); padding: 0.35em 0.5em; color: var(--text); }
  .pbtn { background: var(--accent); color: #fff; font-weight: 600; text-align: center; padding: 0.4em; border-radius: var(--radius); font-size: 0.8rem; }
  .pbtn.ghosty { background: var(--bg); color: var(--text); border: 1px solid var(--line); }
  .ask { font-size: 0.95rem; line-height: 1.2; }
  .plus { color: var(--green); font-size: 1.1rem; }
  .parts { list-style: none; margin: 0; padding: 0; border: 1px solid var(--line); border-radius: var(--radius); }
  .parts li { display: flex; justify-content: space-between; padding: 0.3rem 0.5rem; border-top: 1px solid var(--line-soft); }
  .parts li:first-child { border-top: 0; }
  .ok { color: var(--green); } .no { color: var(--accent); }
  .rank { font-size: 2rem; line-height: 1; }

  /* stappen */
  .steps { list-style: none; margin: 0; padding: 0; display: grid; gap: 1.1rem; }
  .steps > li { display: grid; grid-template-columns: 270px 1fr; gap: 1.2rem; align-items: center; padding-top: 1.1rem; border-top: 1px solid var(--line-soft); }
  .steps > li:first-child { border-top: 0; padding-top: 0; }
  .steps.compact > li { grid-template-columns: 240px 1fr; }
  .vis { display: grid; justify-items: center; gap: 0.4rem; }
  .vis.cards { grid-auto-flow: column; gap: 1rem; font-weight: 700; font-size: 1.1rem; }
  .name { display: inline-flex; align-items: center; gap: 0.3rem; }
  .txt { display: grid; gap: 0.45rem; }
  .txt > b { font-size: 1.1rem; }
  .try { color: var(--accent); font-weight: 600; display: flex; align-items: center; gap: 0.3rem; font-size: 0.9rem; }
  .reset { font-size: 0.8rem; }
  .demo { box-shadow: 0 0 0 3px var(--accent-soft), 0 8px 24px rgba(0, 0, 0, 0.15); }
  .demo form { display: grid; gap: 0.35rem; }
  .hear { display: flex; gap: 0.3rem; align-items: flex-start; font-size: 0.75rem; }
  .plain { margin: 0; padding-left: 1.3rem; display: grid; gap: 0.45rem; }

  /* spelverloop */
  .flow { display: flex; flex-wrap: wrap; align-items: stretch; gap: 0.35rem; }
  .fstep { flex: 1 1 120px; display: grid; gap: 0.25rem; align-content: start; background: var(--bg); border: 1px solid var(--line); border-radius: var(--radius); padding: 0.5rem 0.6rem; }
  .fstep small { color: var(--muted); font-size: 0.78rem; }
  .fbtn { justify-self: start; background: var(--accent); color: #fff; font-size: 0.72rem; font-weight: 700; padding: 0.15rem 0.45rem; border-radius: var(--radius); margin-top: 0.15rem; }
  .farrow { display: grid; place-items: center; color: var(--muted); }

  .mockrow { display: flex; flex-wrap: wrap; align-items: center; gap: 0.6rem 1rem; border: 1px solid var(--line); border-radius: var(--radius); padding: 0.6rem 0.8rem; font-size: 0.9rem; background: var(--bg); }
  .who { font-weight: 700; display: inline-flex; align-items: center; gap: 0.35rem; }
  .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--green); }
  .ans { color: var(--muted); }
  .chk { display: inline-flex; align-items: center; gap: 0.25rem; }
  .chk span { width: 1.6em; height: 1.6em; display: inline-grid; place-items: center; border-radius: 4px; border: 1px solid var(--line); }
  .chk .yes { background: var(--green); color: #fff; border-color: transparent; }
  .chk .noo { background: var(--accent); color: #fff; border-color: transparent; }
  .chk .g { color: var(--muted); }
  .sc { font-weight: 700; }
  .adj { color: var(--muted); }
  .yc { width: 12px; height: 16px; background: #f5c400; border-radius: 2px; }
  .grid2 { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 0.6rem; }
  .grid2 > div { display: grid; gap: 0.15rem; border: 1px solid var(--line); border-radius: var(--radius); padding: 0.55rem 0.7rem; }
  .grid2 small { color: var(--muted); }

  /* vraagsoorten */
  .types { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 0.7rem; }
  .type { display: grid; gap: 0.3rem; align-content: start; border: 1px solid var(--line); border-radius: var(--radius-card, 10px); padding: 0.7rem; }
  .type small { color: var(--muted); font-size: 0.82rem; }
  .type .pt { color: var(--text); font-weight: 600; }
  .tvis { height: 92px; display: grid; place-items: center; align-content: center; gap: 0.2rem; background: var(--page-bg); color: var(--on-page); border-radius: var(--radius); overflow: hidden; font-family: var(--font); }
  .zoom { zoom: 0.4; }
  .zoom.wide { zoom: 0.24; }
  .huge { font-size: 2.6rem; letter-spacing: 0.05em; }
  .stop { font-size: 0.72rem; opacity: 0.85; }
  .tl { display: flex; gap: 4px; }
  .tl span { background: var(--card); color: var(--text); font-weight: 700; font-size: 0.8rem; padding: 0.5rem 0.4rem; border-radius: 4px; }
  .tl .q { background: var(--accent); color: #fff; }
  .lyr { font-size: 0.95rem; font-weight: 600; text-align: center; padding: 0 0.6rem; display: inline-flex; align-items: center; gap: 0.4rem; }
  .lyr.it { font-style: italic; font-size: 1.05rem; }

  /* formulier-voorbeelden */
  .form-mock { width: 230px; display: grid; gap: 0.35rem; background: var(--bg); border: 1px solid var(--line); border-radius: var(--radius-card, 10px); padding: 0.6rem; font-size: 0.8rem; box-shadow: 0 2px 8px rgba(0, 0, 0, 0.06); }
  .chips { display: flex; flex-wrap: wrap; gap: 0.25rem; }
  .chips i { font-style: normal; background: var(--accent-soft); color: var(--accent); border-radius: 99px; padding: 0.1rem 0.45rem; font-size: 0.7rem; font-weight: 600; }
  .qrow { display: flex; align-items: center; gap: 0.35rem; justify-content: space-between; border: 1px solid var(--line-soft); border-radius: 4px; padding: 0.3rem 0.45rem; }
  .qrow small { color: var(--muted); }
  .qrow .warn { width: 8px; height: 8px; border-radius: 50%; background: #f5a400; }

  details { border: 1px solid var(--line); border-radius: var(--radius); padding: 0.55rem 0.8rem; }
  summary { cursor: pointer; font-weight: 600; }
  details p { margin-top: 0.45rem; color: var(--muted); }

  @media (max-width: 760px) {
    .trio { grid-template-columns: 1fr; }
    .arrow { transform: rotate(90deg); }
    .arrow.back { transform: rotate(-90deg); }
    .steps > li, .steps.compact > li { grid-template-columns: 1fr; }
    .farrow { display: none; }
  }
</style>
