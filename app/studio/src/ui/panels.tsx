// Right-panel sections: fabric of the selected piece, style options, trims, wash & abrasion (S3); colorways, notes (S4).
import { useState } from "react";
import { usedColors, type Note, type RegionStyle, type StudioDocument } from "../model.ts";
import { FABRICS, fabricOf, type Fabric } from "../fabrics.ts";
import { TRIMS, type TrimField } from "../trims.ts";
import { WASHES, type Finish } from "../finish.ts";
import type { Template } from "../templates/index.ts";
import { HexField, NumField, Palette, Segmented, Slider, TextField } from "./fields.tsx";

export function FabricSwatch({ f, color, size = 40 }: { f: Fabric; color: string; size?: number }) {
  const id = `sw-${f.id}`;
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden className="swatch-svg">
      <defs><pattern id={id} width={f.tile[0]} height={f.tile[1]} patternUnits="userSpaceOnUse" dangerouslySetInnerHTML={{ __html: f.svg }} /></defs>
      <rect width="28" height="28" rx="4" fill={color} />
      <rect width="28" height="28" rx="4" fill={`url(#${id})`} />
    </svg>
  );
}

interface FabricProps {
  spec: RegionStyle;
  targets: string[];
  group: string[];
  regionLabel: (id: string) => string;
  onFabric: (ids: string[], fabric: string) => void;
  onCopy: (ids: string[]) => void;
  onSpec: (ids: string[], spec: { gsm?: number; composition?: string }) => void;
}
/** Fabric of the selected garment piece (and its mirror twin when symmetric is on). */
export function FabricSection({ spec, targets, group, regionLabel, onFabric, onCopy, onSpec }: FabricProps) {
  const cur = spec.fabric ? fabricOf(spec.fabric) : undefined;
  if (!cur) return null;
  const others = group.filter((g) => !targets.includes(g));
  return (
    <>
      <div className="eyebrow">Kumaş</div>
      {(["Örme", "Dokuma"] as const).map((grp) => (
        <div key={grp} className="fabrics" role="radiogroup" aria-label={`Kumaş · ${grp}`}>
          {FABRICS.filter((f) => f.group === grp).map((f) => (
            <button key={f.id} role="radio" aria-checked={f.id === cur.id} aria-label={`Kumaş: ${f.label}`} title={`${f.label} · ${f.gsm} g/m² · ${f.composition}`}
              className={f.id === cur.id ? "on" : ""} onClick={() => f.id !== cur.id && onFabric(targets, f.id)}>
              <FabricSwatch f={f} color={spec.color} />
              <span>{f.short}</span>
            </button>
          ))}
        </div>
      ))}
      <div className="grid2">
        <NumField label="Ağırlık" unit="g/m²" value={spec.gsm ?? cur.gsm} min={20} onCommit={(gsm) => onSpec(targets, { gsm })} />
        <TextField label="İçerik" value={spec.composition ?? cur.composition} max={80} onCommit={(composition) => onSpec(targets, { composition })} />
      </div>
      {others.length > 0 && (
        <button className="wide" onClick={() => onCopy(others)} title="Kumaş, ağırlık ve içerik kopyalanır">
          Bu kumaşı {others.map(regionLabel).join(", ")} için de kullan
        </button>
      )}
    </>
  );
}

export function StylePanel({ template, doc, hiddenGraphics, onPick }: { template: Template; doc: StudioDocument; hiddenGraphics: number; onPick: (option: string, choice: string) => void }) {
  return (
    <div className="inspector">
      <div className="eyebrow">Model</div>
      <h2 className="title">{template.name} stili</h2>
      {template.options.map((o) => (
        <Segmented key={o.id} label={o.label} value={doc.design.style[o.id]} choices={o.choices} onPick={(c) => onPick(o.id, c)} />
      ))}
      {hiddenGraphics > 0 && <p className="muted small" role="status">{hiddenGraphics} grafik bu stilde olmayan bir parçada; silinmedi, parça geri gelince görünür.</p>}
    </div>
  );
}

interface TrimsProps {
  doc: StudioDocument;
  regionLabel: (id: string) => string;
  trimRegions: string[];
  onSet: (trim: string, field: string, value: string) => void;
  onSelectRegion: (id: string) => void;
}
export function TrimsPanel({ doc, regionLabel, trimRegions, onSet, onSelectRegion }: TrimsProps) {
  const style = doc.design.style;
  const active = TRIMS.filter((t) => t.applies(style));
  return (
    <div className="inspector">
      <div className="eyebrow">Aksesuar</div>
      <h2 className="title">Aksesuar ve dikiş</h2>
      {trimRegions.length > 0 && (
        <div className="trim-colors">
          {trimRegions.map((r) => (
            <button key={r} onClick={() => onSelectRegion(r)} title="Rengini değiştir">
              <span className="chip" style={{ background: doc.design.regions[r].color }} /> {regionLabel(r)} rengi
            </button>
          ))}
        </div>
      )}
      {active.map((t) => (
        <section key={t.id} className="trim" aria-label={t.label}>
          <h3>{t.label}</h3>
          {t.fields.map((f) => <TrimFieldInput key={f.id} trim={t.label} f={f} value={doc.design.trims[t.id][f.id]} onSet={(v) => onSet(t.id, f.id, v)} />)}
        </section>
      ))}
    </div>
  );
}

function TrimFieldInput({ trim, f, value, onSet }: { trim: string; f: TrimField; value: string; onSet: (v: string) => void }) {
  if (f.kind === "choice") {
    return (
      <label className="field">
        <span>{f.label}</span>
        <select aria-label={`${trim} · ${f.label}`} value={value} onChange={(e) => onSet(e.target.value)}>
          {f.choices!.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>
      </label>
    );
  }
  const tonal = value === "tonal";
  return (
    <div className="field">
      <span>{f.label}</span>
      <div className="seg" role="radiogroup" aria-label={`${trim} · ${f.label}`}>
        <button role="radio" aria-checked={tonal} className={tonal ? "on" : ""} onClick={() => !tonal && onSet("tonal")}>Ton sür ton</button>
        <button role="radio" aria-checked={!tonal} className={!tonal ? "on" : ""} onClick={() => tonal && onSet("#f3f1ec")}>Kontrast</button>
      </div>
      {!tonal && <>
        <HexField label={`${f.label} HEX`} value={value} onCommit={onSet} />
        <Palette value={value} onPick={onSet} />
      </>}
    </div>
  );
}

interface FinishProps {
  finish: Finish;
  onPreview: (p: Partial<Finish>) => void;
  onCommit: (p: Partial<Finish>) => void;
}
export function FinishPanel({ finish, onPreview, onCommit }: FinishProps) {
  return (
    <div className="inspector">
      <div className="eyebrow">Yıkama</div>
      <h2 className="title">Yıkama ve aşınma</h2>
      <div className="washes" role="radiogroup" aria-label="Yıkama türü">
        {WASHES.map((w) => (
          <button key={w.id} role="radio" aria-checked={w.id === finish.wash} className={w.id === finish.wash ? "on" : ""} onClick={() => w.id !== finish.wash && onCommit({ wash: w.id })}>{w.label}</button>
        ))}
      </div>
      {finish.wash !== "none" && <Slider label="Yıkama yoğunluğu" value={finish.intensity} onPreview={(intensity) => onPreview({ intensity })} onCommit={(intensity) => onCommit({ intensity })} />}
      <Slider label="Kenar aşınması" value={finish.abrasion} onPreview={(abrasion) => onPreview({ abrasion })} onCommit={(abrasion) => onCommit({ abrasion })} />
      {(finish.wash !== "none" || finish.abrasion > 0) && (
        <button className="wide" onClick={() => onCommit({ seed: (finish.seed % 9999) + 1 })} title={`Desen tohumu ${finish.seed}`}>↻ Başka bir desen dene</button>
      )}
      <p className="muted small">Yıkama tüm giysiye ve baskılara uygulanır; metal aksesuar ve dikiş etkilenmez. Desen aynı tohumla her zaman aynıdır.</p>
    </div>
  );
}

// ---- S4: colorways ----
interface ColorwaysProps {
  doc: StudioDocument;
  thumb: (colors: Readonly<Record<string, string>> | null) => string;
  onSwitch: (id: string) => void;
  onAdd: () => void;
  onRename: (id: string, name: string) => void;
  onRemove: (id: string) => void;
  onReplace: (from: string, to: string) => void;
}
export function ColorwaysPanel({ doc, thumb, onSwitch, onAdd, onRename, onRemove, onReplace }: ColorwaysProps) {
  const d = doc.design, active = d.colorways.find((c) => c.id === d.activeColorway)!;
  const [from, setFrom] = useState<string | null>(null);
  const used = usedColors(doc);
  const pick = from && used.some((u) => u.hex === from) ? from : null;
  const replace = (to: string) => { if (pick && to !== pick) { onReplace(pick, to); setFrom(to); } };
  return (
    <div className="inspector">
      <div className="eyebrow">Renk seçenekleri</div>
      <h2 className="title">Renkler</h2>
      <div className="colorways" role="radiogroup" aria-label="Renk seçenekleri">
        {d.colorways.map((c) => {
          const on = c.id === d.activeColorway;
          return (
            <button key={c.id} role="radio" aria-checked={on} aria-label={`Renk seçeneği: ${c.name}`} className={on ? "on" : ""} onClick={() => !on && onSwitch(c.id)}>
              <img src={thumb(on ? null : c.colors)} alt="" />
              <span>{c.name}</span>
            </button>
          );
        })}
      </div>
      <button className="wide" onClick={onAdd} title="Mevcut renklerin kopyası olarak başlar">+ Yeni renk seçeneği</button>
      <TextField key={active.id} label="Seçenek adı" value={active.name} max={40} onCommit={(n) => onRename(active.id, n)} />
      {d.colorways.length > 1 && <button className="wide danger" onClick={() => onRemove(active.id)}>“{active.name}” seçeneğini sil</button>}

      <div className="eyebrow">Toplu renk değiştir</div>
      <p className="muted small">Bir renge tıkla, yenisini seç: o rengin kullanıldığı her parça (iplik ve yazılar dahil) birlikte değişir.</p>
      <div className="used" role="radiogroup" aria-label="Kullanılan renkler">
        {used.map((u) => (
          <button key={u.hex} role="radio" aria-checked={u.hex === pick} aria-label={`Kullanılan renk ${u.hex}`} className={u.hex === pick ? "on" : ""} onClick={() => setFrom(u.hex)}>
            <span className="chip" style={{ background: u.hex }} /> {u.hex} <em>×{u.count}</em>
          </button>
        ))}
      </div>
      {pick && <>
        <HexField key={pick} label="Yeni renk HEX" value={pick} onCommit={replace} />
        <Palette value={pick} onPick={replace} />
      </>}
    </div>
  );
}

// ---- S4: notes ----
export function NoteInspector({ note, number, onText, onDelete }: { note: Note; number: number; onText: (t: string) => void; onDelete: () => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => { if (draft !== null && draft !== note.text) onText(draft); setDraft(null); };
  return (
    <div className="inspector">
      <div className="eyebrow">Not {number}</div>
      <h2 className="title">Tuval notu</h2>
      <label className="field">
        <span>Not metni (üretim/dikiş talimatı)</span>
        <textarea aria-label="Not metni" rows={5} maxLength={300} value={draft ?? note.text} placeholder="Ör. Kapüşon kenarı çift iğne, 6 mm"
          onChange={(e) => setDraft(e.target.value)} onBlur={commit}
          onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); commit(); } if (e.key === "Escape") setDraft(null); }} />
      </label>
      <p className="muted small">İşareti tuvalde sürükleyerek taşı. Kaydetmek için alandan çık ya da ⌘/Ctrl+Enter.</p>
      <button className="wide danger" onClick={onDelete}>Notu sil</button>
    </div>
  );
}
