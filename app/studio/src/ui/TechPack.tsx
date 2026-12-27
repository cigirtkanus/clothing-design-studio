// Tech pack screen: header fields + measurement edits on the left, the exact print document on the right.
import { useEffect, useMemo, useRef, useState } from "react";
import { META_FIELDS, SIZES, BASE_SIZE, pomTable, type StudioDocument } from "../model.ts";
import { TECHPACK_PAGES, techpackHtml } from "../techpack.ts";
import { NumField } from "./fields.tsx";
import { download, svgToPng } from "./files.ts";
import { packageBase, packageFiles, printName, printPx } from "../package.ts";
import { artworkSvg } from "../scene.ts";
import { zip } from "../zip.ts";

/** Whole production package as one .zip (vector/text files + 300 dpi transparent PNG of every print). */
async function buildPackage(doc: StudioDocument): Promise<Uint8Array<ArrayBuffer>> {
  const files: Record<string, string | Uint8Array> = { ...packageFiles(doc, today()) };
  for (const [i, g] of doc.design.graphics.entries()) {
    const gap = g.repeat?.gap ?? 0, w = g.width + gap, h = g.width * g.aspect + gap;
    const [px] = printPx(w, h);
    const blob = await svgToPng(artworkSvg(doc, g), px, h / w, true);
    files[`baskilar/${printName(doc, i)}.png`] = new Uint8Array(await blob.arrayBuffer());
  }
  return zip(files, new Date());
}

interface Props {
  doc: StudioDocument;
  onMeta: (field: string, value: string) => void;
  onPom: (id: string, field: "base" | "grade", mm: number) => void;
  onPomReset: (id: string) => void;
  onClose: () => void;
  fileBase: string;
}

export const today = () => new Date().toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric" });

export function TechPackView({ doc, onMeta, onPom, onPomReset, onClose, fileBase }: Props) {
  const html = useMemo(() => techpackHtml(doc, { date: today() }), [doc]);
  const frame = useRef<HTMLIFrameElement>(null);
  const rows = pomTable(doc);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const exportZip = async () => {
    setBusy(true); setError("");
    try { download(`${packageBase(doc)}-uretim.zip`, new Blob([await buildPackage(doc)], { type: "application/zip" })); }
    catch (e) { setError(`Paket hazırlanamadı: ${(e as Error).message}`); }
    finally { setBusy(false); }
  };
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape" && !(e.target instanceof HTMLInputElement)) onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="techpack" role="dialog" aria-label="Tech pack">
      <div className="tp-bar">
        <div><b>Tech pack</b> <span className="muted">· {TECHPACK_PAGES.length} sayfa, A4 yatay</span>{error && <span className="tp-error" role="alert"> {error}</span>}</div>
        <div className="tools">
          <button className="primary" onClick={() => frame.current?.contentWindow?.print()} title="Yazdırma penceresinde “PDF olarak kaydet” seç">Yazdır / PDF</button>
          <button onClick={() => download(`${fileBase}-techpack.html`, html, "text/html")}>HTML indir</button>
          <button onClick={exportZip} disabled={busy} title="Tech pack, spec.json, AI istemi, renk seçeneği çizimleri, baskı dosyaları (SVG 1:1 + PNG 300 dpi), tasarım dosyası">{busy ? "Hazırlanıyor…" : "Üretim paketi (.zip)"}</button>
          <button onClick={onClose} title="Kapat (Esc)">Kapat</button>
        </div>
      </div>
      <div className="tp-body">
        <aside className="tp-form">
          <div className="eyebrow">Model bilgileri</div>
          {META_FIELDS.map((f) => (
            <TextFieldAllowEmpty key={f.id} label={f.label} value={doc.design.meta[f.id]} placeholder={f.placeholder} onCommit={(v) => onMeta(f.id, v)} />
          ))}
          <div className="eyebrow">Ölçü tablosu (cm)</div>
          <p className="muted small">{SIZES[BASE_SIZE]} değeri çizimden gelir; değiştirince * ile işaretlenir. “Fark” bir beden adımındaki değişimdir.</p>
          <table className="tp-pom">
            <thead><tr><th>Ölçü</th><th>{SIZES[BASE_SIZE]}</th><th>Fark</th><th /></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <th title={r.how}><b>{r.code}</b> {r.label}{r.edited ? " *" : ""}</th>
                  <td><NumField label={`${r.code} ${SIZES[BASE_SIZE]}`} unit="" value={r.base / 10} min={0} onCommit={(v) => onPom(r.id, "base", v * 10)} /></td>
                  <td><NumField label={`${r.code} fark`} unit="" value={r.grade / 10} onCommit={(v) => onPom(r.id, "grade", v * 10)} /></td>
                  <td>{r.edited && <button className="link" aria-label={`${r.code} çizime dön`} title="Çizimdeki değere dön" onClick={() => onPomReset(r.id)}>↺</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </aside>
        <iframe ref={frame} className="tp-preview" title="Tech pack önizleme" srcDoc={html} />
      </div>
    </div>
  );
}

/** Text field that may be emptied (header fields are optional). */
function TextFieldAllowEmpty({ label, value, placeholder, onCommit }: { label: string; value: string; placeholder: string; onCommit: (v: string) => void }) {
  return (
    <label className="field">
      <span>{label}</span>
      <input type="text" aria-label={label} defaultValue={value} key={value} placeholder={placeholder} maxLength={60}
        onBlur={(e) => { if (e.target.value.trim() !== value) onCommit(e.target.value); }}
        onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") { (e.target as HTMLInputElement).value = value; (e.target as HTMLInputElement).blur(); } }} />
    </label>
  );
}
