// Tiny path toolkit for hand-drawn parametric flats. Units are millimetres of the size-M garment laid flat.
export type P = readonly [number, number];
export type Seg = readonly ["L", P] | readonly ["Q", P, P] | readonly ["C", P, P, P];

const f = (n: number) => (Math.round(n * 100) / 100).toString();
const pt = (p: P) => `${f(p[0])} ${f(p[1])}`;
const segStr = (s: Seg) => (s[0] === "L" ? `L${pt(s[1])}` : s[0] === "Q" ? `Q${pt(s[1])} ${pt(s[2])}` : `C${pt(s[1])} ${pt(s[2])} ${pt(s[3])}`);
const end = (s: Seg): P => s[s.length - 1] as P;

export const add = (a: P, b: P): P => [a[0] + b[0], a[1] + b[1]];
export const sub = (a: P, b: P): P => [a[0] - b[0], a[1] - b[1]];
export const mul = (a: P, k: number): P => [a[0] * k, a[1] * k];
export const mid = (a: P, b: P): P => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
export const mx = (p: P): P => [-p[0], p[1]];
const mirrorSeg = (s: Seg): Seg => (s[0] === "L" ? ["L", mx(s[1])] : s[0] === "Q" ? ["Q", mx(s[1]), mx(s[2])] : ["C", mx(s[1]), mx(s[2]), mx(s[3])]);

/** Open path string. */
export function path(start: P, segs: readonly Seg[], close = true): string {
  return `M${pt(start)}` + segs.map(segStr).join("") + (close ? "Z" : "");
}
export const mirrorPath = (start: P, segs: readonly Seg[], close = true) => path(mx(start), segs.map(mirrorSeg), close);

/** Reverse a segment chain that starts at `start`; returns [newStart, reversedSegs]. */
export function reverse(start: P, segs: readonly Seg[]): [P, Seg[]] {
  const pts: P[] = [start, ...segs.map(end)];
  const out: Seg[] = [];
  for (let i = segs.length - 1; i >= 0; i--) {
    const s = segs[i], to = pts[i];
    out.push(s[0] === "L" ? ["L", to] : s[0] === "Q" ? ["Q", s[1], to] : ["C", s[2], s[1], to]);
  }
  return [pts[pts.length - 1], out];
}

/**
 * Closed shape symmetric about x = 0. `segs` trace the right half (x >= 0) from `start` (on x = 0) to a point on x = 0;
 * the left half is the mirrored reverse.
 */
export function symmetric(start: P, segs: readonly Seg[]): string {
  const [, back] = reverse(start, segs);
  return path(start, [...segs, ...back.map(mirrorSeg)]);
}

export function cubicAt(p0: P, p1: P, p2: P, p3: P, t: number): P {
  const u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
  return [a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0], a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1]];
}
