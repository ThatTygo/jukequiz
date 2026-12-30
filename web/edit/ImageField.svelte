<script lang="ts">
  import Icon from '../Icon.svelte';

  // Foto bij een vraag: kiezen, plakken (Ctrl+V) of slepen. De foto wordt hier verkleind tot een JPEG (max 1600 px):
  // dat scheelt ruimte en haalt EXIF (camera, locatie) weg. Met `cover` kun je delen zwart afdekken (bandlid weglakken);
  // het origineel wordt dan de foto bij de onthulling.
  let {
    value = $bindable(),
    reveal = $bindable(),
    cover = false,
    label = 'Foto',
  }: { value?: string; reveal?: string; cover?: boolean; label?: string } = $props();

  const MAX = 1600;
  type Rect = { x: number; y: number; w: number; h: number }; // 0..1 van de foto
  let editing = $state<{ img: HTMLImageElement; rects: Rect[] }>();
  let drawing = $state<Rect>();
  let busy = $state(false);
  let error = $state('');
  let canvas = $state<HTMLCanvasElement>();
  let fileInput = $state<HTMLInputElement>();

  const key = new URLSearchParams(location.hash.split('?')[1] ?? '').get('key') ?? '';

  function load(src: string): Promise<HTMLImageElement> {
    return new Promise((ok, fail) => {
      const img = new Image();
      img.onload = () => ok(img);
      img.onerror = () => fail(new Error('Deze foto kan de browser niet openen'));
      img.src = src;
    });
  }

  /** Foto (met afgedekte delen) als JPEG van max 1600 px. */
  function render(img: HTMLImageElement, rects: Rect[]): Promise<Blob> {
    const scale = Math.min(1, MAX / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * scale);
    c.height = Math.round(img.naturalHeight * scale);
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#fff'; // doorzichtige PNG's niet zwart
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    ctx.fillStyle = '#000';
    for (const r of rects) ctx.fillRect(r.x * c.width, r.y * c.height, r.w * c.width, r.h * c.height);
    return new Promise((ok, fail) => c.toBlob((b) => (b ? ok(b) : fail(new Error('Foto omzetten mislukt'))), 'image/jpeg', 0.85));
  }

  async function upload(blob: Blob): Promise<string> {
    const res = await fetch('/api/img', { method: 'POST', headers: { 'content-type': 'image/jpeg', 'x-host-key': key }, body: blob });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j.error ?? (res.status === 413 ? 'Foto is te groot' : `Uploaden mislukt (${res.status})`));
    return j.url;
  }

  async function run(fn: () => Promise<void>) {
    busy = true;
    error = '';
    try {
      await fn();
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      busy = false;
    }
  }

  function useFile(file: File | undefined | null) {
    if (!file) return;
    if (!file.type.startsWith('image/')) return void (error = 'Dat is geen foto');
    const url = URL.createObjectURL(file);
    run(async () => {
      try {
        const img = await load(url);
        if (cover) editing = { img, rects: [] };
        else (value = await upload(await render(img, []))), (reveal = undefined);
      } finally {
        if (!cover) URL.revokeObjectURL(url);
      }
    });
  }

  /** Opnieuw afdekken: begin bij het origineel (als dat er is). */
  const startCover = () => run(async () => void (editing = { img: await load(reveal ?? value!), rects: [] }));

  function save() {
    const e = editing!;
    run(async () => {
      const covered = await upload(await render(e.img, e.rects));
      reveal = e.rects.length ? await upload(await render(e.img, [])) : undefined;
      value = covered;
      editing = undefined;
    });
  }

  function onpaste(e: ClipboardEvent) {
    const item = [...(e.clipboardData?.items ?? [])].find((i) => i.type.startsWith('image/'));
    if (item) (e.preventDefault(), useFile(item.getAsFile()));
  }

  // ---------- afdekken: rechthoeken tekenen ----------
  let start: { x: number; y: number } | undefined;
  const pos = (e: PointerEvent) => {
    const b = canvas!.getBoundingClientRect();
    return { x: Math.max(0, Math.min(1, (e.clientX - b.left) / b.width)), y: Math.max(0, Math.min(1, (e.clientY - b.top) / b.height)) };
  };
  const rectOf = (a: { x: number; y: number }, b: { x: number; y: number }): Rect => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) });
  function down(e: PointerEvent) {
    canvas!.setPointerCapture(e.pointerId);
    start = pos(e);
  }
  function moveTo(e: PointerEvent) {
    if (start) drawing = rectOf(start, pos(e));
  }
  function up() {
    if (drawing && drawing.w > 0.01 && drawing.h > 0.01) editing!.rects.push(drawing);
    start = drawing = undefined;
  }

  $effect(() => {
    if (!canvas || !editing) return;
    const { img, rects } = editing;
    const w = Math.min(img.naturalWidth, 900);
    canvas.width = w;
    canvas.height = Math.round((img.naturalHeight / img.naturalWidth) * w);
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    for (const r of [...rects, ...(drawing ? [drawing] : [])]) {
      ctx.fillStyle = r === drawing ? 'rgba(0,0,0,0.6)' : '#000';
      ctx.fillRect(r.x * canvas.width, r.y * canvas.height, r.w * canvas.width, r.h * canvas.height);
    }
  });
</script>

<div class="field">
  <h4>{label}</h4>
  <input bind:this={fileInput} type="file" accept="image/*" hidden onchange={(e) => (useFile(e.currentTarget.files?.[0]), (e.currentTarget.value = ''))} />

  {#if editing}
    <p class="muted note">Sleep over de foto om een deel zwart af te dekken (bv. een bandlid). Bij de onthulling ziet iedereen de foto zonder afdekking.</p>
    <canvas bind:this={canvas} class="draw" onpointerdown={down} onpointermove={moveTo} onpointerup={up} onpointercancel={up}></canvas>
    <div class="row">
      <button class="small" type="button" disabled={busy} onclick={save}>{busy ? 'Opslaan…' : editing.rects.length ? 'Opslaan' : 'Opslaan zonder afdekken'}</button>
      <button class="small ghost" type="button" disabled={!editing.rects.length} onclick={() => editing!.rects.pop()}>Ongedaan maken</button>
      <button class="small ghost" type="button" onclick={() => (editing = undefined)}>Annuleren</button>
    </div>
  {:else if value}
    <div class="current">
      <img src={value} alt="" />
      {#if reveal}<img src={reveal} alt="" title="Bij de onthulling" />{/if}
    </div>
    {#if reveal}<p class="muted note">Eerste foto: tijdens de vraag. Tweede: bij de onthulling.</p>{/if}
    <div class="row">
      <button class="small ghost" type="button" disabled={busy} onclick={() => fileInput!.click()}>Andere foto</button>
      {#if cover}<button class="small ghost" type="button" disabled={busy} onclick={startCover}>Afdekken</button>{/if}
      <button class="small ghost" type="button" onclick={() => ((value = undefined), (reveal = undefined))}><Icon name="trash" size={15} /> Weghalen</button>
    </div>
  {:else}
    <div
      class="drop"
      role="button"
      tabindex="0"
      onclick={() => fileInput!.click()}
      onkeydown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), fileInput!.click())}
      {onpaste}
      ondragover={(e) => e.preventDefault()}
      ondrop={(e) => (e.preventDefault(), useFile(e.dataTransfer?.files[0]))}
    >
      <Icon name="photo" size={22} />
      <span>{busy ? 'Bezig…' : 'Kies een foto, sleep hem hierheen of klik en plak (Ctrl+V)'}</span>
    </div>
  {/if}
  {#if error}<p class="wrong note">{error}</p>{/if}
</div>

<style>
  .field { display: grid; gap: 0.4rem; }
  h4 { margin: 0.4rem 0 0; font-size: 0.72rem; font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; color: var(--muted); }
  .note { font-size: 0.8rem; margin: 0; }
  .row { display: flex; gap: 0.4rem; flex-wrap: wrap; align-items: center; }
  .current { display: flex; gap: 0.5rem; flex-wrap: wrap; }
  .current img { max-height: 180px; max-width: 100%; border-radius: var(--radius); border: 1px solid var(--line); }
  .drop { display: flex; gap: 0.6rem; align-items: center; justify-content: center; padding: 1.2rem; border: 2px dashed var(--line); border-radius: var(--radius); color: var(--muted); cursor: pointer; text-align: center; }
  .drop:hover, .drop:focus-visible { border-color: var(--accent); color: var(--accent); outline: none; }
  .draw { width: 100%; max-width: 900px; border-radius: var(--radius); cursor: crosshair; touch-action: none; border: 1px solid var(--line); }
</style>
