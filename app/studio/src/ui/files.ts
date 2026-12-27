import type { Asset } from "../graphics.ts";

export function download(name: string, data: Blob | string, type = "application/octet-stream") {
  const blob = typeof data === "string" ? new Blob([data], { type }) : data;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Rasterize a standalone SVG string (white background unless `transparent`). */
export async function svgToPng(svg: string, widthPx: number, aspect: number, transparent = false): Promise<Blob> {
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    const img = new Image();
    await new Promise<void>((ok, fail) => { img.onload = () => ok(); img.onerror = () => fail(new Error("SVG yüklenemedi")); img.src = url; });
    const c = document.createElement("canvas");
    c.width = widthPx; c.height = Math.round(widthPx * aspect);
    const g = c.getContext("2d")!;
    if (!transparent) { g.fillStyle = "#ffffff"; g.fillRect(0, 0, c.width, c.height); }
    g.drawImage(img, 0, 0, c.width, c.height);
    return await new Promise<Blob>((ok, fail) => c.toBlob((b) => (b ? ok(b) : fail(new Error("PNG üretilemedi"))), "image/png"));
  } finally { URL.revokeObjectURL(url); }
}


export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MIME_BY_EXT: Record<string, Asset["mime"]> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", svg: "image/svg+xml" };

const toDataUrl = (f: Blob) => new Promise<string>((ok, fail) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => fail(r.error); r.readAsDataURL(f); });

async function pixelSize(url: string, mime: Asset["mime"], text: string | null): Promise<[number, number]> {
  if (mime === "image/svg+xml" && text) {
    // SVGs often have no intrinsic pixel size: read width/height, else viewBox
    const el = new DOMParser().parseFromString(text, "image/svg+xml").documentElement;
    const vb = (el.getAttribute("viewBox") ?? "").split(/[\s,]+/).map(Number);
    const w = parseFloat(el.getAttribute("width") ?? ""), h = parseFloat(el.getAttribute("height") ?? "");
    if (w > 0 && h > 0) return [w, h];
    if (vb.length === 4 && vb[2] > 0 && vb[3] > 0) return [vb[2], vb[3]];
  }
  const img = new Image();
  await new Promise<void>((ok, fail) => { img.onload = () => ok(); img.onerror = () => fail(new Error("Görsel okunamadı")); img.src = url; });
  if (!img.naturalWidth || !img.naturalHeight) throw new Error("Görselin boyutu yok");
  return [img.naturalWidth, img.naturalHeight];
}

/** Read a PNG/JPG/SVG into a content-addressed asset (same bytes -> same id). Throws a user-facing message. */
export async function readImageFile(f: File): Promise<Asset> {
  const ext = f.name.split(".").pop()?.toLowerCase() ?? "";
  const mime = MIME_BY_EXT[ext] ?? (Object.values(MIME_BY_EXT).includes(f.type as Asset["mime"]) ? (f.type as Asset["mime"]) : null);
  if (!mime) throw new Error("Yalnız PNG, JPG ya da SVG eklenebilir.");
  if (f.size > MAX_IMAGE_BYTES) throw new Error("Görsel 10 MB'tan büyük.");
  const bytes = new Uint8Array(await f.arrayBuffer());
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)).slice(0, 8), (b) => b.toString(16).padStart(2, "0")).join("");
  const data = await toDataUrl(new Blob([bytes], { type: mime }));
  const px = await pixelSize(data, mime, mime === "image/svg+xml" ? new TextDecoder().decode(bytes) : null);
  return { id: `a-${hash}`, name: f.name.slice(0, 200), mime, data, px: [Math.round(px[0]), Math.round(px[1])] };
}

/** height/width of a text box so the text fills it at TEXT_EM (see scene.ts). */
export function textAspect(text: string, family: string, weight: number): number {
  const c = document.createElement("canvas").getContext("2d")!;
  c.font = `${weight} 100px ${family}`;
  const w = Math.max(1, c.measureText(text || " ").width);
  return Math.round((100 / 0.82 / w) * 10000) / 10000;
}
