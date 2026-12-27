// Snapshot undo/redo, same contract as app/core Session: history holds immutable documents, so undo returns
// the exact earlier object; a change whose saved bytes equal the present is a no-op (no step).
export interface History<T> { readonly past: readonly T[]; readonly present: T; readonly future: readonly T[] }

export const LIMIT = 200;

export const start = <T>(present: T): History<T> => ({ past: [], present, future: [] });

export function push<T>(h: History<T>, next: T, key: (t: T) => string): History<T> {
  if (key(next) === key(h.present)) return h;
  const past = [...h.past, h.present];
  if (past.length > LIMIT) past.shift();
  return { past, present: next, future: [] };
}
export function undo<T>(h: History<T>): History<T> {
  if (!h.past.length) return h;
  return { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] };
}
export function redo<T>(h: History<T>): History<T> {
  if (!h.future.length) return h;
  return { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) };
}
