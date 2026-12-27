import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  addColorway, addGraphic, addNote, applyPalette, copyFabric, fabricGroup, nextNoteId, noteNumber, removeColorway, removeNote, renameColorway,
  replaceColor, setMeta, setPom, switchColorway, switchTemplate, updateNote, linkedRegions, newDocument, removeGraphic, reorderGraphic, setFinish, setRegionColor, setRegionFabric, setRegionSpec,
  setStyle, setTrim, updateGraphic, type StudioDocument,
} from "../model.ts";
import * as H from "../history.ts";
import { designKey, loadStudio, saveStudio } from "../io.ts";
import { buildScene, sceneToSvg, viewOf } from "../scene.ts";
import { FONTS, TECHNIQUES, fontOf, nextGraphicId, type Asset, type Graphic, type GraphicPatch, type ImageGraphic, type TextGraphic } from "../graphics.ts";
import { PRODUCTS, VIEW_LABEL, getTemplate, visibleRegions, type Preset, type TemplateId, type ViewId } from "../templates/index.ts";
import { Canvas, type CanvasApi, type DragMode, type Selection } from "./Canvas.tsx";
import { download, readImageFile, svgToPng, textAspect } from "./files.ts";
import { Eye, EyeOff, Lock, Unlock } from "./icons.tsx";
import { HexField, NumField, Palette, TextField } from "./fields.tsx";
import { TechPackView } from "./TechPack.tsx";
import { ColorwaysPanel, FabricSection, FinishPanel, NoteInspector, StylePanel, TrimsPanel } from "./panels.tsx";

const AUTOSAVE_KEY = "fds.studio.autosave";
const VIEWS: ViewId[] = ["front", "back"];
const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
const MOD = isMac ? "⌘" : "Ctrl+";
const isTyping = (t: EventTarget | null) => t instanceof HTMLInputElement && t.type !== "checkbox" || t instanceof HTMLSelectElement || t instanceof HTMLTextAreaElement;

function initialDocument(): { doc: StudioDocument; restored: boolean } {
  try {
    const s = localStorage.getItem(AUTOSAVE_KEY);
    if (s) { const r = loadStudio(s); if (r.ok) return { doc: r.document, restored: true }; }
  } catch { /* storage unavailable: start fresh */ }
  return { doc: newDocument(), restored: false };
}

type Notice = { kind: "info" | "error"; text: string } | null;
type Panel = "selection" | "colors" | "style" | "trims" | "finish";
const PANELS: { id: Panel; label: string }[] = [
  { id: "selection", label: "Seçim" }, { id: "colors", label: "Renkler" }, { id: "style", label: "Model" }, { id: "trims", label: "Aksesuar" }, { id: "finish", label: "Yıkama" },
];

export function App() {
  const init = useMemo(initialDocument, []);
  const [hist, setHist] = useState(() => H.start(init.doc));
  const [view, setView] = useState<ViewId>("front");
  const [selection, setSelection] = useState<Selection>(null);
  const [symmetric, setSymmetric] = useState(true);
  const [draft, setDraft] = useState<StudioDocument | null>(null);
  const [notice, setNotice] = useState<Notice>(init.restored ? { kind: "info", text: "Son çalışman geri yüklendi." } : null);
  const [saveState, setSaveState] = useState<string>("");
  const [panel, setPanel] = useState<Panel>("selection");
  const [placing, setPlacing] = useState(false);
  const [techpack, setTechpack] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const canvas = useRef<CanvasApi>(null);

  const doc = hist.present;
  const shown = draft ?? doc;
  const template = getTemplate(doc.design.template);
  const regionLabel = useCallback((id: string) => template.regions.find((r) => r.id === id)?.label ?? id, [template]);
  const scene = useMemo(() => buildScene(shown, view), [shown, view]);
  const viewDef = viewOf(shown, view);
  const visible = useMemo(() => new Set(viewDef.shapes.map((s) => s.region)), [viewDef]);
  const inStyle = useMemo(() => visibleRegions(shown.design.template, shown.design), [shown.design]);
  const trimIds = useMemo(() => new Set(template.regions.filter((r) => r.trim).map((r) => r.id)), [template]);
  const hostable = useMemo(() => new Set(viewDef.shapes.filter((s) => s.kind === "fill" && !trimIds.has(s.region)).map((s) => s.region)), [viewDef, trimIds]);
  const hiddenGraphics = doc.design.graphics.filter((g) => !inStyle.has(g.region)).length;
  const viewGraphics = useMemo(() => shown.design.graphics.filter((g) => g.view === view), [shown, view]);
  const viewNotes = useMemo(() => shown.design.notes.filter((n) => n.view === view), [shown, view]);

  const commit = useCallback((next: StudioDocument) => { setDraft(null); setHist((h) => H.push(h, next, designKey)); }, []);
  const doUndo = useCallback(() => { setDraft(null); setHist(H.undo); }, []);
  const doRedo = useCallback(() => { setDraft(null); setHist(H.redo); }, []);

  // a selected graphic that no longer exists (undo, open, other view), or a piece the style removed, is deselected
  useEffect(() => {
    if (selection?.kind === "graphic" && !doc.design.graphics.some((g) => g.id === selection.id && g.view === view)) setSelection(null);
    if (selection?.kind === "region" && !inStyle.has(selection.id)) setSelection(null);
    if (selection?.kind === "note" && !doc.design.notes.some((n) => n.id === selection.id && n.view === view)) setSelection(null);
  }, [doc, view, selection, inStyle]);

  // info notices fade on their own; errors stay until closed
  useEffect(() => {
    if (notice?.kind !== "info") return;
    const t = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(t);
  }, [notice]);

  // autosave every change
  useEffect(() => {
    try {
      localStorage.setItem(AUTOSAVE_KEY, saveStudio(doc));
      setSaveState(`Otomatik kaydedildi · ${new Date().toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" })}`);
    } catch {
      setSaveState("Otomatik kayıt yapılamadı (tasarım tarayıcı belleğine sığmıyor) · Kaydet ile dosyaya al");
    }
  }, [doc]);

  // ---- regions ----
  const region = selection?.kind === "region" ? template.regions.find((r) => r.id === selection.id) : undefined;
  const targets = region ? linkedRegions(doc.design.template, region.id, symmetric) : [];
  const applyColor = (hex: string) => { if (targets.length) commit(setRegionColor(doc, targets, hex)); };

  // ---- graphics ----
  const graphic = selection?.kind === "graphic" ? shown.design.graphics.find((g) => g.id === selection.id) : undefined;
  const patchGraphic = (id: string, patch: GraphicPatch) => commit(updateGraphic(doc, id, patch));
  const defaultPreset = (): Preset => {
    const forRegion = region && viewDef.presets.find((p) => p.region === region.id);
    return forRegion ?? viewDef.presets[Math.min(1, viewDef.presets.length - 1)];
  };
  type Placed = "id" | "view" | "region" | "x" | "y" | "width" | "rotation" | "hidden" | "locked" | "technique" | "repeat";
  const place = (base: Omit<ImageGraphic, Placed> | Omit<TextGraphic, Placed>, assetArg?: Asset) => {
    const p = defaultPreset();
    const id = nextGraphicId(doc.design.graphics);
    const g = { ...base, id, view, region: p.region, x: p.x, y: p.y, width: p.width, rotation: p.rotation, hidden: false, locked: false, technique: "screen", repeat: null } as Graphic;
    commit(addGraphic(doc, g, assetArg));
    setSelection({ kind: "graphic", id });
  };
  const addImage = async (f: File | undefined) => {
    if (!f) return;
    try {
      const a = await readImageFile(f);
      place({ kind: "image", name: f.name.replace(/\.[^.]+$/, "").slice(0, 60) || "Görsel", aspect: a.px[1] / a.px[0], asset: a.id }, a);
    } catch (e) { setNotice({ kind: "error", text: `Eklenemedi (${f.name}): ${(e as Error).message}` }); }
  };
  const addText = () => {
    const f = FONTS[0];
    place({ kind: "text", name: "Metin", text: "MARKA", font: f.id, color: "#141414", aspect: textAspect("MARKA", f.family, f.weight) });
  };
  const applyPreset = (g: Graphic, p: Preset) => patchGraphic(g.id, { region: p.region, x: p.x, y: p.y, width: p.width, rotation: p.rotation });
  const onDrag = useCallback((id: string, patch: GraphicPatch) => setDraft(updateGraphic(doc, id, patch)), [doc]);
  const onDragEnd = (id: string, mode: DragMode) => {
    if (!draft) return;
    let next = draft;
    if (mode === "move") {
      // re-host on the garment piece under the graphic's centre (e.g. dragged from body onto a sleeve)
      const g = next.design.graphics.find((x) => x.id === id)!;
      const host = canvas.current?.regionAt(g.x, g.y);
      if (host && host !== g.region && hostable.has(host)) next = updateGraphic(next, id, { region: host });
    }
    commit(next);
  };

  // ---- notes ----
  const note = selection?.kind === "note" ? shown.design.notes.find((n) => n.id === selection.id) : undefined;
  const placeNote = (x: number, y: number) => {
    const id = nextNoteId(doc);
    commit(addNote(doc, { id, view, x, y, text: "" }));
    setPlacing(false);
    setSelection({ kind: "note", id });
    setPanel("selection");
  };
  const onNoteDrag = useCallback((id: string, x: number, y: number) => setDraft(updateNote(doc, id, { x, y })), [doc]);
  const onNoteDragEnd = () => { if (draft) commit(draft); };

  // ---- colorways: thumbnails of the front view in each colour set ----
  const thumbCache = useRef(new Map<string, string>());
  const thumb = (colors: Readonly<Record<string, string>> | null) => {
    const d = colors ? applyPalette(doc, colors) : doc;
    const key = designKey(d);
    let url = thumbCache.current.get(key);
    if (!url) {
      url = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(sceneToSvg(buildScene(d, "front", { notes: false }), template.name));
      if (thumbCache.current.size > 40) thumbCache.current.clear();
      thumbCache.current.set(key, url);
    }
    return url;
  };

  // ---- file actions ----
  const save = useCallback(() => {
    download("tasarim.studio.json", saveStudio(hist.present), "application/json");
    setNotice({ kind: "info", text: "Tasarım dosyası indirildi." });
  }, [hist.present]);
  const open = useCallback(() => fileInput.current?.click(), []);
  const onFile = async (f: File | undefined) => {
    if (!f) return;
    const r = loadStudio(await f.text());
    if (!r.ok) { setNotice({ kind: "error", text: `Açılamadı (${f.name}): ${r.error} Tasarım değişmedi.` }); return; }
    commit(r.document);
    setSelection(null);
    setNotice({ kind: "info", text: `Açıldı: ${f.name}${r.migratedFrom ? ` (eski sürüm ${r.migratedFrom} güncellendi)` : ""}. Geri almak için ${MOD}Z.` });
  };
  const fileBase = `tasarim-${view === "front" ? "on" : "arka"}`;
  const exportSvg = () => download(`${fileBase}.svg`, sceneToSvg(buildScene(doc, view), `${template.name} · ${VIEW_LABEL[view]}`), "image/svg+xml");
  const exportPng = async () => {
    const s = buildScene(doc, view);
    const [, , w, h] = s.viewBox.split(" ").map(Number);
    try { download(`${fileBase}.png`, await svgToPng(sceneToSvg(s, template.name), 2400, h / w)); }
    catch (e) { setNotice({ kind: "error", text: String((e as Error).message) }); }
  };
  const changeProduct = (id: TemplateId) => {
    if (id === doc.design.template) return;
    const next = switchTemplate(doc, id), lost = doc.design.graphics.length - next.design.graphics.length;
    commit(next);
    setSelection(null);
    setNotice({ kind: "info", text: `Ürün: ${getTemplate(id).name}. Renkler, kumaşlar ve baskılar taşındı${lost > 0 ? `; bu üründe olmayan parçadaki ${lost} baskı çıkarıldı` : ""}. Geri almak için ${MOD}Z.` });
  };
  const reset = () => { commit(newDocument(doc.design.template)); setSelection(null); setNotice({ kind: "info", text: `Yeni tasarım. Geri almak için ${MOD}Z.` }); };

  // ---- keyboard ----
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = isTyping(e.target);
      const mod = e.metaKey || e.ctrlKey;
      const k = e.key.toLowerCase();
      if (mod && k === "z" && !typing) { e.preventDefault(); if (e.shiftKey) doRedo(); else doUndo(); }
      else if (mod && k === "y" && !typing) { e.preventDefault(); doRedo(); }
      else if (mod && k === "s") { e.preventDefault(); save(); }
      else if (mod && k === "o") { e.preventDefault(); open(); }
      else if (k === "escape") { setSelection(null); setDraft(null); setPlacing(false); }
      else if (!typing && !mod && note && (k === "delete" || k === "backspace")) { e.preventDefault(); commit(removeNote(doc, note.id)); }
      else if (!typing && !mod && graphic && !graphic.locked && (k === "delete" || k === "backspace")) { e.preventDefault(); commit(removeGraphic(doc, graphic.id)); }
      else if (!typing && !mod && graphic && !graphic.locked && k.startsWith("arrow")) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const dx = k === "arrowleft" ? -step : k === "arrowright" ? step : 0, dy = k === "arrowup" ? -step : k === "arrowdown" ? step : 0;
        commit(updateGraphic(doc, graphic.id, { x: graphic.x + dx, y: graphic.y + dy }));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [doUndo, doRedo, save, open, graphic, note, doc, commit]);

  // ---- test hooks (E2E only, ?e2e=1): read-only probes ----
  useEffect(() => {
    if (!new URLSearchParams(location.search).has("e2e")) return;
    (window as unknown as { __studio: object }).__studio = {
      saved: () => saveStudio(hist.present),
      past: () => hist.past.length,
      view: () => view,
      pxPerMm: () => canvas.current?.pxPerMm(),
      toClient: (x: number, y: number) => canvas.current?.toClient(x, y),
      graphic: (id: string) => hist.present.design.graphics.find((g) => g.id === id) ?? null,
      clientPoint: (region: string) => {
        const p = viewDef.probes[region];
        const c = p && canvas.current?.toClient(p[0], p[1]);
        return c ? { x: c[0], y: c[1] } : null;
      },
    };
  }, [hist.present, hist.past.length, view, viewDef]);

  const selColor = region ? shown.design.regions[region.id].color : "";
  const select = (s: Selection) => { setDraft(null); setSelection(s); if (s) setPanel("selection"); };
  const switchView = (v: ViewId) => { setDraft(null); if (selection?.kind === "graphic") setSelection(null); setView(v); };

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand"><span className="mark" aria-hidden>◐</span> Studio</div>
        <div className="tools">
          <button onClick={doUndo} disabled={!hist.past.length} title={`Geri al (${MOD}Z)`}>↶ Geri al</button>
          <button onClick={doRedo} disabled={!hist.future.length} title={`Yinele (${MOD}⇧Z)`}>↷ Yinele</button>
          <span className="sep" />
          <button onClick={reset} title="Boş tasarıma dön (geri alınabilir)">Yeni</button>
          <button onClick={open} title={`Aç (${MOD}O)`}>Aç</button>
          <button className="primary" onClick={save} title={`Kaydet (${MOD}S)`}>Kaydet</button>
          <span className="sep" />
          <button onClick={() => { setDraft(null); setTechpack(true); }} title="Üretim dosyası: çizim, malzeme, renkler, baskılar, ölçü tablosu">Tech pack</button>
          <input ref={fileInput} type="file" accept=".json,application/json" hidden data-testid="file-input"
            onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ""; }} />
          <input ref={imageInput} type="file" accept=".png,.jpg,.jpeg,.svg,image/png,image/jpeg,image/svg+xml" hidden data-testid="image-input"
            onChange={(e) => { void addImage(e.target.files?.[0]); e.target.value = ""; }} />
        </div>
      </header>

      <aside className="left">
        <section>
          <h2>Ürün</h2>
          <ul className="products">
            {PRODUCTS.map((p) => (
              <li key={p.id}>
                <button className={p.id === template.id ? "on" : ""} aria-pressed={p.id === template.id} onClick={() => changeProduct(p.id)}>
                  {p.name}
                </button>
              </li>
            ))}
          </ul>
        </section>
        <section>
          <h2>Grafikler · {VIEW_LABEL[view]}</h2>
          <div className="adds">
            <button onClick={() => imageInput.current?.click()} title="PNG, JPG ya da SVG ekle">+ Görsel</button>
            <button onClick={addText}>+ Metin</button>
          </div>
          {viewGraphics.length === 0 ? (
            <p className="muted small">Logo ya da metin ekle; tuvalde sürükle, köşeden büyüt, üstteki tutamaçla döndür.</p>
          ) : (
            <ul className="layers" aria-label="Grafik katmanları">
              {[...viewGraphics].reverse().map((g) => (
                <li key={g.id} className={selection?.kind === "graphic" && selection.id === g.id ? "on" : ""}>
                  <button className="layer-name" data-layer={g.id} aria-pressed={selection?.kind === "graphic" && selection.id === g.id} onClick={() => select({ kind: "graphic", id: g.id })}>
                    <span className="kind" aria-hidden>{g.kind === "text" ? "T" : "▣"}</span>
                    <span className={`name${g.hidden || !inStyle.has(g.region) ? " dim" : ""}`} title={inStyle.has(g.region) ? undefined : "Parçası bu stilde yok"}>{g.name}</span>
                  </button>
                  <button className="icon" aria-label={`${g.hidden ? "Göster" : "Gizle"}: ${g.name}`} title={g.hidden ? "Göster" : "Gizle"} aria-pressed={g.hidden}
                    onClick={() => patchGraphic(g.id, { hidden: !g.hidden })}>{g.hidden ? <EyeOff /> : <Eye />}</button>
                  <button className="icon" aria-label={`${g.locked ? "Kilidi aç" : "Kilitle"}: ${g.name}`} title={g.locked ? "Kilidi aç" : "Kilitle"} aria-pressed={g.locked}
                    onClick={() => patchGraphic(g.id, { locked: !g.locked })}>{g.locked ? <Lock /> : <Unlock />}</button>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section>
          <h2>Notlar · {VIEW_LABEL[view]}</h2>
          <div className="adds one">
            <button className={placing ? "on" : ""} aria-pressed={placing} onClick={() => setPlacing((p) => !p)} title="Sonra çizimde notun yerine tıkla (Esc vazgeçer)">
              {placing ? "Çizimde bir yere tıkla…" : "+ Not"}
            </button>
          </div>
          {viewNotes.length > 0 && (
            <ul className="notes" aria-label="Notlar">
              {viewNotes.map((n, i) => (
                <li key={n.id}>
                  <button data-note-button={n.id} className={selection?.kind === "note" && selection.id === n.id ? "on" : ""} aria-pressed={selection?.kind === "note" && selection.id === n.id}
                    onClick={() => select({ kind: "note", id: n.id })}>
                    <span className="num">{i + 1}</span><span className="name">{n.text || <em className="muted">boş not</em>}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section>
          <h2>Bölgeler</h2>
          <ul className="regions">
            {template.regions.filter((r) => inStyle.has(r.id)).map((r) => (
              <li key={r.id}>
                <button className={selection?.kind === "region" && r.id === selection.id ? "on" : ""} aria-pressed={selection?.kind === "region" && r.id === selection.id}
                  data-region-button={r.id} onClick={() => select({ kind: "region", id: r.id })}>
                  <span className="chip" style={{ background: shown.design.regions[r.id].color }} />
                  <span className="name">{r.label}</span>
                  {!visible.has(r.id) && <span className="hint">{VIEW_LABEL[view === "front" ? "back" : "front"]}</span>}
                </button>
              </li>
            ))}
          </ul>
        </section>
      </aside>

      <main className="stage">
        <div className="viewtabs" role="tablist" aria-label="Görünüm">
          {VIEWS.map((v) => (
            <button key={v} role="tab" aria-selected={v === view} className={v === view ? "on" : ""} onClick={() => switchView(v)}>{VIEW_LABEL[v]}</button>
          ))}
        </div>
        {doc.design.colorways.length > 1 && (
          <div className="cwstrip" role="radiogroup" aria-label="Renk seçeneği (hızlı geçiş)">
            {doc.design.colorways.map((c) => {
              const on = c.id === doc.design.activeColorway;
              const body = on ? doc.design.regions.body?.color : c.colors["region:body"];
              return (
                <button key={c.id} role="radio" aria-checked={on} className={on ? "on" : ""} onClick={() => !on && commit(switchColorway(doc, c.id))}>
                  <span className="chip" style={{ background: body }} />{c.name}
                </button>
              );
            })}
          </div>
        )}
        {notice && (
          <div className={`notice ${notice.kind}`} role={notice.kind === "error" ? "alert" : "status"}>
            <span>{notice.text}</span>
            <button className="x" aria-label="Kapat" onClick={() => setNotice(null)}>×</button>
          </div>
        )}
        <div className="paper">
          <Canvas ref={canvas} scene={scene} selection={selection} graphics={viewGraphics} label={regionLabel}
            onSelect={select} onDrag={onDrag} onDragEnd={onDragEnd}
            notes={viewNotes} noteText={(id) => shown.design.notes.find((n) => n.id === id)?.text || "Not"} onNoteDrag={onNoteDrag} onNoteDragEnd={onNoteDragEnd}
            placing={placing} onPlace={placeNote} />
        </div>
      </main>

      <aside className="right">
        <div className="panelhead"><div className="paneltabs" role="tablist" aria-label="Panel">
          {PANELS.map((p) => (
            <button key={p.id} role="tab" aria-selected={p.id === panel} className={p.id === panel ? "on" : ""} onClick={() => { setDraft(null); setPanel(p.id); }}>{p.label}</button>
          ))}
        </div></div>
        {panel === "colors" ? (
          <ColorwaysPanel doc={doc} thumb={thumb} onSwitch={(id) => commit(switchColorway(doc, id))} onAdd={() => commit(addColorway(doc))}
            onRename={(id, n) => commit(renameColorway(doc, id, n))} onRemove={(id) => commit(removeColorway(doc, id))}
            onReplace={(a, b) => commit(replaceColor(doc, a, b))} />
        ) : panel === "style" ? (
          <StylePanel template={template} doc={doc} hiddenGraphics={hiddenGraphics} onPick={(o, c) => commit(setStyle(doc, o, c))} />
        ) : panel === "trims" ? (
          <TrimsPanel doc={doc} regionLabel={regionLabel} trimRegions={template.regions.filter((r) => r.trim && inStyle.has(r.id)).map((r) => r.id)}
            onSet={(t, f, v) => commit(setTrim(doc, t, f, v))} onSelectRegion={(id) => select({ kind: "region", id })} />
        ) : panel === "finish" ? (
          <FinishPanel finish={shown.design.finish} onPreview={(p) => setDraft(setFinish(doc, p))} onCommit={(p) => commit(setFinish(doc, p))} />
        ) : note ? (
          <NoteInspector key={note.id} note={note} number={noteNumber(shown, note.id)} onText={(text) => commit(updateNote(doc, note.id, { text }))} onDelete={() => commit(removeNote(doc, note.id))} />
        ) : graphic ? (
          <GraphicInspector key={graphic.id} g={graphic} presets={viewDef.presets} regionLabel={regionLabel} hostable={[...hostable]}
            onPatch={(p) => patchGraphic(graphic.id, p)} onPreset={(p) => applyPreset(graphic, p)}
            onOrder={(d) => commit(reorderGraphic(doc, graphic.id, d))} onDelete={() => commit(removeGraphic(doc, graphic.id))} />
        ) : region ? (
          <div className="inspector" key={region.id}>
            <div className="eyebrow">Seçili bölge</div>
            <h2 className="title">{region.label}</h2>
            <label className="swatch" style={{ background: selColor }} title="Renk seçici">
              <input type="color" aria-label="Renk seçici" value={selColor}
                onInput={(e) => setDraft(setRegionColor(doc, targets, (e.target as HTMLInputElement).value))}
                onBlur={() => setDraft(null)}
                ref={(el) => { if (el) el.onchange = () => applyColor(el.value); }} />
            </label>
            <HexField value={selColor} onCommit={applyColor} />
            {region.pair && (
              <label className="check">
                <input type="checkbox" checked={symmetric} onChange={(e) => setSymmetric(e.target.checked)} />
                Simetrik: {regionLabel(region.pair)} de değişsin
              </label>
            )}
            <div className="eyebrow">Hazır renkler</div>
            <Palette value={selColor} onPick={applyColor} />
            <button className="wide" onClick={() => commit(setRegionColor(doc, template.regions.filter((r) => !r.trim).map((r) => r.id), selColor))}>
              Bu rengi tüm giysiye uygula
            </button>
            <FabricSection spec={shown.design.regions[region.id]} targets={targets} group={fabricGroup(doc.design.template, region.id).filter((id) => inStyle.has(id))}
              regionLabel={regionLabel} onFabric={(ids, f) => commit(setRegionFabric(doc, ids, f))} onCopy={(ids) => commit(copyFabric(doc, region.id, ids))} onSpec={(ids, sp) => commit(setRegionSpec(doc, ids, sp))} />
          </div>
        ) : (
          <div className="inspector empty">
            <div className="eyebrow">Başla</div>
            <h2 className="title">Bir bölge ya da grafik seç</h2>
            <p>Renk ve kumaş için çizimde gövde, kol, yaka, cep ya da ribanaya tıkla. Logo ya da yazı için soldan “+ Görsel” / “+ Metin”. Kalıp, yaka, cep, fermuar: <b>Model</b>; dikiş, etiket, ip: <b>Aksesuar</b>; yıkama: <b>Yıkama</b>. Ürünü soldan değiştir; tasarım korunur. Üretim dosyası: <b>Tech pack</b>.</p>
            <dl className="keys" aria-label="Klavye kısayolları">
              {([
                [[`${MOD}Z`], "geri al"], [[`${MOD}⇧Z`], "yinele"], [[`${MOD}S`], "kaydet"], [[`${MOD}O`], "aç"],
                [["←↑→↓"], "grafiği 1 mm kaydır"], [["⇧", "←↑→↓"], "10 mm kaydır"], [["⇧"], "döndürürken 15° adım"],
                [["⌥"], "sürüklerken orta hatta yapışma kapalı"], [["Sil"], "grafiği / notu sil"], [["Esc"], "seçimi bırak"],
              ] as [string[], string][]).map(([ks, what]) => (
                <div key={ks.join("+") + what}><dt>{ks.map((k) => <kbd key={k}>{k}</kbd>)}</dt><dd>{what}</dd></div>
              ))}
            </dl>
          </div>
        )}
      </aside>

      {techpack && (
        <TechPackView doc={doc} fileBase={(doc.design.meta.styleNo || doc.design.meta.name || "tasarim").replace(/[^\p{L}\p{N}_-]+/gu, "-")}
          onMeta={(f, v) => commit(setMeta(doc, { [f]: v }))}
          onPom={(id, f, mm) => commit(setPom(doc, id, f, mm))}
          onPomReset={(id) => commit(setPom(setPom(doc, id, "base", null), id, "grade", null))}
          onClose={() => setTechpack(false)} />
      )}
      <footer className="bottombar">
        <span className="status">{saveState}</span>
        <span className="export">
          Dışa aktar ({VIEW_LABEL[view]}):
          <button onClick={exportSvg}>SVG</button>
          <button onClick={() => void exportPng()}>PNG</button>
        </span>
      </footer>
    </div>
  );
}

interface GIProps {
  g: Graphic;
  presets: readonly Preset[];
  hostable: string[];
  regionLabel: (id: string) => string;
  onPatch: (p: GraphicPatch) => void;
  onPreset: (p: Preset) => void;
  onOrder: (dir: 1 | -1) => void;
  onDelete: () => void;
}

function GraphicInspector({ g, presets, hostable, regionLabel, onPatch, onPreset, onOrder, onDelete }: GIProps) {
  const height = Math.round(g.width * g.aspect * 10) / 10;
  const dis = g.locked;
  const setText = (patch: Partial<Pick<TextGraphic, "text" | "font">>) => {
    if (g.kind !== "text") return;
    const text = patch.text ?? g.text, f = fontOf(patch.font ?? g.font);
    onPatch({ ...patch, aspect: textAspect(text, f.family, f.weight) });
  };
  return (
    <div className="inspector">
      <div className="eyebrow">{g.kind === "text" ? "Metin" : "Görsel"} · {regionLabel(g.region)}</div>
      <TextField label="Ad" value={g.name} max={60} onCommit={(name) => onPatch({ name })} className="title-field" />
      {dis && <p className="muted small">Kilitli: düzenlemek için kilidi aç.</p>}

      <div className="eyebrow">Hazır konum</div>
      <div className="chips">
        {presets.map((p) => {
          const on = p.region === g.region && p.x === g.x && p.y === g.y && p.width === g.width && p.rotation === g.rotation;
          return <button key={p.id} className={on ? "on" : ""} disabled={dis} onClick={() => onPreset(p)}>{p.label}</button>;
        })}
      </div>

      <div className="eyebrow">Ölçü (mm)</div>
      <div className="grid2">
        <NumField label="Orta hattan X" unit="mm" value={g.x} disabled={dis} onCommit={(x) => onPatch({ x })} />
        <NumField label="Omuzdan Y" unit="mm" value={g.y} disabled={dis} onCommit={(y) => onPatch({ y })} />
        <NumField label="Genişlik" unit="mm" value={g.width} min={5} disabled={dis} onCommit={(width) => onPatch({ width })} />
        <NumField label="Yükseklik" unit="mm" value={height} min={1} disabled={dis} onCommit={(h) => onPatch({ width: h / g.aspect })} />
        <NumField label="Açı" unit="°" value={g.rotation} disabled={dis} onCommit={(rotation) => onPatch({ rotation })} />
        <label className="field">
          <span>Bölge</span>
          <select value={g.region} disabled={dis} onChange={(e) => onPatch({ region: e.target.value })}>
            {hostable.map((r) => <option key={r} value={r}>{regionLabel(r)}</option>)}
          </select>
        </label>
      </div>

      {g.kind === "text" && (
        <>
          <div className="eyebrow">Metin</div>
          <TextField label="Yazı" value={g.text} max={120} disabled={dis} onCommit={(text) => setText({ text })} />
          <label className="field">
            <span>Yazı tipi</span>
            <select value={g.font} disabled={dis} onChange={(e) => setText({ font: e.target.value as TextGraphic["font"] })}>
              {FONTS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
            </select>
          </label>
          <HexField value={g.color} onCommit={(color) => onPatch({ color })} />
          <Palette value={g.color} onPick={(color) => !dis && onPatch({ color })} />
        </>
      )}

      <div className="eyebrow">Üretim</div>
      <label className="field">
        <span>Baskı tekniği</span>
        <select value={g.technique} disabled={dis} onChange={(e) => onPatch({ technique: e.target.value as Graphic["technique"] })}>
          {TECHNIQUES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
        </select>
      </label>
      <label className="check">
        <input type="checkbox" checked={!!g.repeat} disabled={dis} onChange={(e) => onPatch({ repeat: e.target.checked ? { gap: 20 } : null })} />
        Tekrarlı desen (bölgeyi döşe)
      </label>
      {g.repeat && <NumField label="Desen aralığı" unit="mm" value={g.repeat.gap} min={0} disabled={dis} onCommit={(gap) => onPatch({ repeat: { gap } })} />}

      <div className="row">
        <button className="wide" disabled={dis} onClick={() => onOrder(1)} title="Bir üste çıkar">Öne getir</button>
        <button className="wide" disabled={dis} onClick={() => onOrder(-1)} title="Bir alta indir">Arkaya gönder</button>
      </div>
      <button className="wide danger" disabled={dis} onClick={onDelete}>Grafiği sil</button>
    </div>
  );
}

