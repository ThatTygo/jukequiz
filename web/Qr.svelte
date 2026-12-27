<script lang="ts">
  import qrcode from 'qrcode-generator';

  /** QR-code als SVG (scherp op elke grootte). */
  let { text, label }: { text: string; label: string } = $props();

  const path = $derived.by(() => {
    const qr = qrcode(0, 'M'); // 0 = kleinste versie die past, M = 15% foutcorrectie
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount();
    let d = '';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c},${r}h1v1h-1z`;
    return { d, n };
  });
</script>

<svg class="qr" viewBox="-2 -2 {path.n + 4} {path.n + 4}" role="img" aria-label={label} shape-rendering="crispEdges">
  <rect x="-2" y="-2" width={path.n + 4} height={path.n + 4} fill="#fff" />
  <path d={path.d} fill="#111" />
</svg>

<style>
  .qr { display: block; width: 100%; height: auto; }
</style>
