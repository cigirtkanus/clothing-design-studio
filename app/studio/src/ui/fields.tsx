import { useState } from "react";
import { normalizeHex } from "../model.ts";
import { PALETTE } from "../palette.ts";

export function Palette({ value, onPick }: { value: string; onPick: (hex: string) => void }) {
  return (
    <div className="palette">
      {PALETTE.map((c) => (
        <button key={c.hex} className={c.hex === value ? "on" : ""} style={{ background: c.hex }} title={`${c.name} ${c.hex}`} aria-label={`Renk: ${c.name}`} onClick={() => onPick(c.hex)} />
      ))}
    </div>
  );
}

/** Text input that only holds a draft while typing; Enter/blur commits, Escape cancels. */
export function useDraft<T>(value: T, parse: (s: string) => T | null, onCommit: (v: T) => void) {
  const [draft, setDraft] = useState<string | null>(null);
  const [bad, setBad] = useState(false);
  const commit = () => {
    if (draft === null) return;
    const v = parse(draft);
    if (v === null) { setBad(true); return; }
    setBad(false); setDraft(null);
    if (v !== value) onCommit(v);
  };
  const cancel = () => { setDraft(null); setBad(false); };
  return {
    bad,
    input: {
      value: draft ?? String(value),
      onChange: (e: React.ChangeEvent<HTMLInputElement>) => setDraft(e.target.value),
      onKeyDown: (e: React.KeyboardEvent) => { if (e.key === "Enter") commit(); if (e.key === "Escape") cancel(); },
      onBlur: () => { if (draft !== null && parse(draft) === null) cancel(); else commit(); },
    },
  };
}

export function NumField({ label, unit, value, min, disabled, onCommit }: { label: string; unit: string; value: number; min?: number; disabled?: boolean; onCommit: (v: number) => void }) {
  const d = useDraft(Math.round(value * 10) / 10, (s) => {
    const n = Number(s.replace(",", ".").trim());
    return s.trim() !== "" && Number.isFinite(n) && (min === undefined || n >= min) ? n : null;
  }, onCommit);
  return (
    <label className={`field${d.bad ? " bad" : ""}`}>
      <span>{label}</span>
      <span className="num"><input type="text" inputMode="decimal" aria-label={label} disabled={disabled} {...d.input} /><em>{unit}</em></span>
    </label>
  );
}

export function TextField({ label, value, max, disabled, className, onCommit }: { label: string; value: string; max: number; disabled?: boolean; className?: string; onCommit: (v: string) => void }) {
  const d = useDraft(value, (s) => (s.trim() ? s.trim().slice(0, max) : null), onCommit);
  return (
    <label className={`field ${className ?? ""}${d.bad ? " bad" : ""}`}>
      <span>{label}</span>
      <input type="text" aria-label={label} maxLength={max} disabled={disabled} {...d.input} />
    </label>
  );
}

export function HexField({ value, onCommit, label = "HEX renk kodu" }: { value: string; onCommit: (hex: string) => void; label?: string }) {
  const d = useDraft(value, normalizeHex, onCommit);
  return (
    <div className={`hex ${d.bad ? "bad" : ""}`}>
      <span>HEX</span>
      <input type="text" aria-label={label} spellCheck={false} maxLength={7} {...d.input} />
      {d.bad && <em role="alert">Geçerli bir HEX değil (ör. #1c2541)</em>}
    </div>
  );
}

/** 0..1 slider: previews while dragging, commits once on release (one undo step). */
export function Slider({ label, value, onPreview, onCommit }: { label: string; value: number; onPreview: (v: number) => void; onCommit: (v: number) => void }) {
  const pct = Math.round(value * 100);
  const done = (e: React.SyntheticEvent<HTMLInputElement>) => onCommit(Number(e.currentTarget.value) / 100);
  return (
    <label className="field slider">
      <span>{label} <b>%{pct}</b></span>
      <input type="range" min={0} max={100} step={1} value={pct} aria-label={label}
        onChange={(e) => onPreview(Number(e.target.value) / 100)} onPointerUp={done} onKeyUp={done} />
    </label>
  );
}

/** One-of-n choice as a row of toggle buttons. */
export function Segmented({ label, value, choices, onPick }: { label: string; value: string; choices: readonly { id: string; label: string }[]; onPick: (id: string) => void }) {
  return (
    <div className="seg-field">
      <span>{label}</span>
      <div className="seg" role="radiogroup" aria-label={label}>
        {choices.map((c) => (
          <button key={c.id} role="radio" aria-checked={c.id === value} className={c.id === value ? "on" : ""} onClick={() => c.id !== value && onPick(c.id)}>{c.label}</button>
        ))}
      </div>
    </div>
  );
}
