<script lang="ts">
  import type { Question, Song } from '../../shared/types.ts';
  import { artists, letter } from '../format.ts';
  import { sortByYear } from '../../server/scoring.ts';

  let { q, big = false }: { q: Question; big?: boolean } = $props();
  const list: Song[] = $derived(q.type === 'year_order' ? sortByYear(q.songs) : q.songs);
  const MANUAL_ANSWER = ['artist_photo', 'connection', 'trivia', 'soundtrack'];
</script>

<div class={['reveal', { big }]}>
  {#if q.type === 'lyrics_finish'}
    <p class="line pop">“{q.answer}”</p>
  {/if}
  {#if q.revealImage || q.image}<img class="photo pop" src={q.revealImage ?? q.image} alt="" />{/if}
  {#if MANUAL_ANSWER.includes(q.type) && q.answer}
    {#if q.type === 'trivia' && q.ask}<p class="ask">{q.ask}</p>{/if}
    <p class="answer pop">{q.answer}</p>
  {/if}
  {#if q.type === 'parody' && q.play}
    <p class="muted">Parodie: {q.play.title} – {artists(q.play)} · origineel:</p>
  {/if}
  <div class="songs">
    {#each list as s, i (i)}
      <div class="song pop" style="animation-delay:{i * 0.2}s">
        {#if s.cover}<img class="cover" src={s.cover} alt="" width={big ? 140 : 56} height={big ? 140 : 56} />{/if}
        <div>
          {#if q.type === 'year_order' || q.type === 'connection'}<span class="tag">{letter(q.songs.indexOf(s))}</span>{/if}
          {#if q.type === 'medley'}<span class="tag">{i + 1}</span>{/if}
          <div class="title">{s.title}</div>
          <div class="muted">{artists(s)}</div>
          <div class="year">{s.year}</div>
        </div>
      </div>
    {/each}
  </div>
</div>

<style>
  .songs { display: flex; flex-wrap: wrap; gap: 1rem; justify-content: center; }
  .song { color: var(--text); --muted: #666; display: flex; gap: 0.8rem; align-items: center; background: var(--card); border: 1px solid var(--line); border-radius: var(--radius); padding: 0.6rem 1rem 0.6rem 0.6rem; text-align: left; }
  .title { font-weight: 600; }
  .year { color: var(--accent); font-weight: 600; }
  .tag { background: var(--accent); color: #fff; border-radius: 3px; padding: 0 0.4em; font-weight: 600; margin-right: 0.3em; float: left; }
  .line { font-size: 1.4em; font-style: italic; color: inherit; }
  .reveal { display: grid; gap: 0.8rem; justify-items: center; }
  .answer { margin: 0; font-size: 1.6em; font-weight: 700; color: var(--accent); background: var(--card); border-radius: var(--radius); padding: 0.2em 0.8em; box-shadow: 0 0 0 1px var(--page-card-border); }
  .ask { margin: 0; font-size: 0.9em; }
  .photo { max-width: 100%; max-height: 40vh; border-radius: var(--radius); }
  .big .photo { max-height: 38vh; }
  .big { font-size: 2rem; }
  .big .song { padding: 1rem 1.6rem 1rem 1rem; gap: 1.4rem; }
</style>
