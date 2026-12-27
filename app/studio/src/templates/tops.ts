// Knit tops without a hood: sweatshirt, T-shirt, long sleeve, tank. Own drawings, size M laid flat, mm, same frame as
// the hoodie (x = 0 centre front/back, y = 0 high point of shoulder; front view shows the wearer's left at x > 0).
// One parametric builder: body + neckline (crew / V) + optional sleeves (short / long, rib cuff or hemmed) + hem
// (rib band or stitched hem). Bands (collar, binding) are offset polygons of the seam line, so they stay true width.
import { add, cubicAt, mid, mirrorPath, mul, mx, path, sub, symmetric, type P, type Seg } from "./geom.ts";
import type { Built, BuildInput, Detail, PomDef, Preset, RegionDef, Shape, StyleOption, Template, ViewDef } from "./types.ts";

type Kind = "sweatshirt" | "tshirt" | "longsleeve" | "tank";

interface SleeveFit { deg: number; len: number; half: number }
interface Fit {
  /** half neck width at the high point of shoulder */
  neck: number;
  shoulder: P; underarm: P;
  /** armhole controls (shoulder -> underarm) and side controls (underarm -> hem) */
  arm: [P, P]; side: [P, P];
  hemX: number; hemY: number;
  rib?: { x: number; y: number };
  sleeve?: SleeveFit;
  frontDrop: number; backDrop: number;
}

const r = (id: string, label: string, color: string, fabric?: string, pair?: string, trim?: boolean): RegionDef =>
  ({ id, label, defaultColor: color, ...(fabric ? { defaultFabric: fabric } : {}), ...(pair ? { pair } : {}), ...(trim ? { trim } : {}) });
const sleeveRegions = (c: string, f: string, cuff?: string): RegionDef[] => [
  r("sleeveLeft", "Sol kol", c, f, "sleeveRight"), r("sleeveRight", "Sağ kol", c, f, "sleeveLeft"),
  ...(cuff ? [r("cuffLeft", "Sol manşet", c, cuff, "cuffRight"), r("cuffRight", "Sağ manşet", c, cuff, "cuffLeft")] : []),
];
const FLAG = r("flagLabel", "Sancak etiket", "#1d1d1f", undefined, undefined, true);

const fitOpt = (oversized = "Oversize"): StyleOption => ({ id: "fit", label: "Kalıp", default: "regular", choices: [{ id: "regular", label: "Regular" }, { id: "oversized", label: oversized }] });
const neckOpt: StyleOption = { id: "neck", label: "Yaka", default: "crew", choices: [{ id: "crew", label: "Bisiklet yaka" }, { id: "vneck", label: "V yaka" }] };
const flagOpt: StyleOption = { id: "flagLabel", label: "Sancak etiket", default: "none", choices: [{ id: "none", label: "Yok" }, { id: "hem", label: "Etekte (sol yan)" }] };

// ---- fits (size M laid flat) ----
const SWEAT_FITS: Record<string, Fit> = {
  regular: { neck: 100, shoulder: [290, 45], underarm: [295, 265], arm: [[286, 120], [288, 200]], side: [[291, 400], [289, 520]],
    hemX: 290, hemY: 640, rib: { x: 281, y: 705 }, sleeve: { deg: 28, len: 500, half: 62.5 }, frontDrop: 90, backDrop: 24 },
  oversized: { neck: 104, shoulder: [336, 82], underarm: [339, 300], arm: [[334, 150], [336, 230]], side: [[339, 420], [337, 545]],
    hemX: 337, hemY: 652, rib: { x: 327, y: 717 }, sleeve: { deg: 22, len: 440, half: 66 }, frontDrop: 92, backDrop: 24 },
};
const TEE_FITS: Record<string, Fit> = {
  regular: { neck: 92, shoulder: [228, 46], underarm: [262, 236], arm: [[224, 120], [236, 205]], side: [[264, 400], [264, 560]],
    hemX: 264, hemY: 720, sleeve: { deg: 62, len: 160, half: 82 }, frontDrop: 85, backDrop: 22 },
  oversized: { neck: 98, shoulder: [292, 92], underarm: [300, 280], arm: [[290, 160], [296, 240]], side: [[300, 440], [300, 580]],
    hemX: 300, hemY: 705, sleeve: { deg: 55, len: 175, half: 95 }, frontDrop: 88, backDrop: 22 },
};
const LONG_SLEEVE: Record<string, SleeveFit> = { regular: { deg: 32, len: 560, half: 50 }, oversized: { deg: 27, len: 500, half: 56 } };
const TANK_FITS: Record<string, Fit> = {
  classic: { neck: 78, shoulder: [150, 12], underarm: [258, 228], arm: [[150, 120], [205, 222]], side: [[262, 400], [262, 560]],
    hemX: 262, hemY: 700, frontDrop: 165, backDrop: 70 },
  muscle: { neck: 80, shoulder: [176, 12], underarm: [262, 300], arm: [[172, 170], [210, 292]], side: [[264, 450], [264, 580]],
    hemX: 264, hemY: 700, frontDrop: 140, backDrop: 60 },
};

// ---- geometry helpers ----
const rect = (x0: number, y0: number, x1: number, y1: number) => path([x0, y0], [["L", [x1, y0]], ["L", [x1, y1]], ["L", [x0, y1]]]);
const line = (a: P, b: P) => path(a, [["L", b]], false);
const stitch = (d: string, twin?: string, transform?: string): Detail => ({ d, style: "stitch", twin, transform });
const norm = (v: P): P => { const l = Math.hypot(v[0], v[1]) || 1; return [v[0] / l, v[1] / l]; };
const sampleCubic = (p0: P, p1: P, p2: P, p3: P, n: number): P[] => Array.from({ length: n + 1 }, (_, i) => cubicAt(p0, p1, p2, p3, i / n));
const poly = (pts: readonly P[]) => path(pts[0], pts.slice(1).map((p): Seg => ["L", p]));
const polyline = (pts: readonly P[]) => path(pts[0], pts.slice(1).map((p): Seg => ["L", p]), false);

/** Points offset by `w` to the left of the walking direction (side = 1) or right (-1), mitred at corners. */
function offset(pts: readonly P[], w: number, side: 1 | -1): P[] {
  const segN = (a: P, b: P): P => { const t = norm(sub(b, a)); return [t[1] * side, -t[0] * side]; };
  return pts.map((p, i) => {
    const n1 = i > 0 ? segN(pts[i - 1], p) : segN(p, pts[i + 1]);
    const n2 = i < pts.length - 1 ? segN(p, pts[i + 1]) : n1;
    const n = norm(add(n1, n2)), k = w / Math.max(0.35, n[0] * n1[0] + n[1] * n1[1]);
    return add(p, mul(n, k));
  });
}
/** Closed band between a seam line and its offset. */
const band = (seam: readonly P[], w: number, side: 1 | -1) => poly([...seam, ...offset(seam, w, side).reverse()]);

/** Neck seam, left HPS -> centre -> right HPS (y down). */
function neckSeam(nx: number, drop: number, shape: "crew" | "vneck"): P[] {
  if (shape === "vneck") return [[-nx, 2], [0, drop], [nx, 2]];
  const right = sampleCubic([0, drop], [nx * 0.52, drop], [nx * 0.95, drop * 0.63], [nx, 2], 16);
  return [...right.slice(1).reverse().map(mx), ...right];
}

function makeBuild(kind: Kind) {
  return function build({ style }: BuildInput): Built {
    const fitId = style.fit ?? "regular";
    const F: Fit = kind === "sweatshirt" ? SWEAT_FITS[fitId] ?? SWEAT_FITS.regular
      : kind === "tank" ? TANK_FITS[style.cut ?? "classic"] ?? TANK_FITS.classic
      : kind === "longsleeve" ? { ...(TEE_FITS[fitId] ?? TEE_FITS.regular), sleeve: LONG_SLEEVE[fitId] ?? LONG_SLEEVE.regular }
      : TEE_FITS[fitId] ?? TEE_FITS.regular;
    const neck: "crew" | "vneck" = style.neck === "vneck" ? "vneck" : "crew";
    const flag = style.flagLabel === "hem";
    const pocket = kind === "tshirt" && style.pocket === "chest";
    const cuffLen = kind === "sweatshirt" ? 70 : kind === "longsleeve" && style.cuff !== "hemmed" ? 65 : 0;
    const tank = kind === "tank";
    const W = tank ? 12 : kind === "sweatshirt" ? 24 : 20;            // collar / binding width
    const frontDrop = neck === "vneck" ? (kind === "sweatshirt" ? 175 : 190) : F.frontDrop;
    const bottom = F.rib ? F.rib.y : F.hemY;
    const nx = F.neck;

    // ---- body ----
    const SIDE: Seg[] = [["C", F.arm[0], F.arm[1], F.underarm], ["C", F.side[0], F.side[1], [F.hemX, F.hemY]]];
    const neckRight = (seam: P[]): Seg[] => seam.slice(seam.findIndex((p) => p[0] === 0 && p[1] > 2) + 1).map((p): Seg => ["L", p]);
    const fSeam = neckSeam(nx, frontDrop, neck), bSeam = neckSeam(nx, F.backDrop, "crew");
    const bodyFrom = (seam: P[]) => symmetric([0, seam.find((p) => p[0] === 0)![1]], [...neckRight(seam), ["L", F.shoulder], ...SIDE, ["L", [0, F.hemY]]]);
    const BODY_FRONT = bodyFrom(fSeam), BODY_BACK = bodyFrom(bSeam);
    const hemShapes: Shape[] = F.rib ? [{ kind: "fill", region: "hemRib", d: symmetric([0, F.hemY], [["L", [F.hemX, F.hemY]], ["L", [F.rib.x, F.rib.y]], ["L", [0, F.rib.y]]]) }] : [];
    const HEM_STITCH = F.rib
      ? stitch(line([-(F.hemX - 0.4), F.hemY - 8], [F.hemX - 0.4, F.hemY - 8]), "translate(0 -6)")
      : stitch(line([-(F.hemX - 0.5), F.hemY - 20], [F.hemX - 0.5, F.hemY - 20]), "translate(0 -6)");

    // ---- neckline: collar (or binding) band toward the opening; inside back seen through the front opening ----
    const collarRegion = tank ? "binding" : "collar";
    const inward = tank ? (-1 as const) : (1 as const);    // collar: into the opening; binding: onto the body
    const collarFront = band(fSeam, W, inward), collarBack = band(bSeam, W, inward);
    const openTop = tank ? bSeam : offset(bSeam, W, 1);  // top edge of what is seen of the back through the neck opening
    const lowest = frontDrop + 12;
    const insideBack = poly([...openTop, [openTop[openTop.length - 1][0], lowest], [openTop[0][0], lowest]]);
    const insideBand = tank ? band(bSeam, W, -1) : band(bSeam, W, 1);
    const vSeam: Detail[] = neck === "vneck" && !tank ? [{ d: line([0, frontDrop], offset(fSeam, W, 1)[1]), style: "seam" }] : [];
    const collarStitch = (seam: P[]) => stitch(polyline(offset(seam, tank ? W - 3 : 3, -1)));

    // ---- armhole binding (tank) ----
    const armSeam = sampleCubic(F.shoulder, F.arm[0], F.arm[1], F.underarm, 16);
    const armBands: Shape[] = tank ? [
      { kind: "fill", region: "binding", d: band(armSeam, W, -1) },
      { kind: "fill", region: "binding", d: band(armSeam.map(mx), W, 1) },
    ] : [];
    const strapStitch: Detail[] = tank ? [stitch(polyline(offset(armSeam, W - 3, -1))), stitch(polyline(offset(armSeam.map(mx), W - 3, 1)))] : [];

    // ---- sleeves along their axis ----
    const S = F.sleeve;
    let sleeveOut: { shapes: (pos: boolean) => Shape[]; details: Detail[]; probes: (pos: boolean) => Record<string, P>; end: P; print: P; deg: number; opening: [P, P]; D: P; N: P; cuffIn?: [P, P] } | null = null;
    if (S) {
      const ANG = (S.deg * Math.PI) / 180, D: P = [Math.sin(ANG), Math.cos(ANG)], N: P = [Math.cos(ANG), -Math.sin(ANG)];
      const TOP_MID = mid(F.shoulder, F.underarm), END_C = add(TOP_MID, mul(D, S.len));
      const OUT = add(END_C, mul(N, S.half)), IN = add(END_C, mul(N, -S.half));
      const OUT2 = add(add(OUT, mul(D, cuffLen)), mul(N, -4)), IN2 = add(add(IN, mul(D, cuffLen)), mul(N, 4));
      const ARM_UP: Seg = ["C", F.arm[1], F.arm[0], F.shoulder];
      const SLEEVE: [P, Seg[]] = [F.shoulder, [["Q", add(mid(F.shoulder, OUT), mul(N, S.len > 300 ? 14 : 6)), OUT], ["L", IN], ["Q", add(mid(IN, F.underarm), mul(N, S.len > 300 ? 8 : 4)), F.underarm], ARM_UP]];
      const CUFF: [P, Seg[]] = [OUT, [["L", OUT2], ["Q", add(mid(OUT2, IN2), mul(D, 3)), IN2], ["L", IN]]];
      const st: [P, Seg[]] = cuffLen ? [sub(OUT, mul(D, 7)), [["L", sub(IN, mul(D, 7))]]] : [add(sub(OUT, mul(D, 20)), mul(N, -1)), [["L", add(sub(IN, mul(D, 20)), mul(N, 1))]]];
      const tw = mul(D, -6), twinR = `translate(${tw[0].toFixed(2)} ${tw[1].toFixed(2)})`, twinL = `translate(${(-tw[0]).toFixed(2)} ${tw[1].toFixed(2)})`;
      const PROBE = add(TOP_MID, mul(D, S.len * 0.5)), CUFF_PROBE = add(END_C, mul(D, cuffLen / 2));
      sleeveOut = {
        shapes: (leftPos) => {
          const p = leftPos ? "Left" : "Right", n = leftPos ? "Right" : "Left";
          return [
            { kind: "fill", region: `sleeve${p}`, d: path(...SLEEVE), grain: -S.deg },
            { kind: "fill", region: `sleeve${n}`, d: mirrorPath(...SLEEVE), grain: S.deg },
            ...(cuffLen ? [{ kind: "fill", region: `cuff${p}`, d: path(...CUFF), grain: -S.deg } as Shape, { kind: "fill", region: `cuff${n}`, d: mirrorPath(...CUFF), grain: S.deg } as Shape] : []),
          ];
        },
        details: [stitch(path(...st, false), twinR), stitch(mirrorPath(...st, false), twinL)],
        probes: (leftPos) => {
          const p = leftPos ? "Left" : "Right", n = leftPos ? "Right" : "Left";
          return { [`sleeve${p}`]: PROBE, [`sleeve${n}`]: mx(PROBE), ...(cuffLen ? { [`cuff${p}`]: CUFF_PROBE, [`cuff${n}`]: mx(CUFF_PROBE) } : {}) };
        },
        end: cuffLen ? OUT2 : OUT, print: add(TOP_MID, mul(D, S.len * (S.len > 300 ? 0.58 : 0.5))),
        deg: Math.round((Math.atan2(D[1], D[0]) * 180) / Math.PI), opening: cuffLen ? [OUT2, IN2] : [OUT, IN], D, N,
        cuffIn: cuffLen ? [IN, IN2] : undefined,
      };
    }

    // ---- chest pocket (T-shirt), wearer's left ----
    const PK = { x0: 70, x1: 180, y0: 175, y1: 305 };
    const pocketShape: Shape[] = pocket ? [{ kind: "fill", region: "pocket", d: path([PK.x0, PK.y0], [["L", [PK.x1, PK.y0]], ["L", [PK.x1, PK.y1 - 18]], ["L", [(PK.x0 + PK.x1) / 2, PK.y1]], ["L", [PK.x0, PK.y1 - 18]]]) }] : [];
    const pocketStitch: Detail[] = pocket ? [stitch(line([PK.x0 + 2, PK.y0 + 18], [PK.x1 - 2, PK.y0 + 18])), stitch(path([PK.x0 + 5, PK.y0 + 18], [["L", [PK.x0 + 5, PK.y1 - 20]], ["L", [(PK.x0 + PK.x1) / 2, PK.y1 - 5]], ["L", [PK.x1 - 5, PK.y1 - 20]], ["L", [PK.x1 - 5, PK.y0 + 18]]], false))] : [];

    // ---- flag label on the wearer's left hem ----
    const FLAG_X = F.hemX - 40;
    const flagShape = (x: number): Shape => ({ kind: "fill", region: "flagLabel", d: rect(x - 12, bottom - 44, x + 12, bottom + 18) });

    const centerProbe = (seam: P[], side: 1 | -1): P => offset(seam, W / 2, side)[seam.findIndex((p) => p[0] === 0 && p[1] > 2)];
    const neckProbeFront: P = neck === "vneck" && !tank ? (() => { const o = offset(fSeam, W / 2, 1); return mid(mid(fSeam[2], fSeam[1]), mid(o[2], o[1])); })() : centerProbe(fSeam, inward);
    const viewBox = (S && S.len > 300) || kind === "sweatshirt" ? ([-700, -90, 1400, 900] as const) : ([-560, -90, 1120, 900] as const);
    const chestW = Math.round(nx * 0.9);

    const front: ViewDef = {
      viewBox,
      shapes: [
        ...(sleeveOut ? sleeveOut.shapes(true) : []),
        { kind: "fill", region: "body", d: insideBack, overlay: "shadow", inside: true },
        { kind: "fill", region: collarRegion, d: insideBand, overlay: "shadow", inside: true },
        { kind: "fill", region: "body", d: BODY_FRONT },
        ...hemShapes,
        ...(flag ? [flagShape(FLAG_X)] : []),
        ...pocketShape,
        ...armBands,
        { kind: "fill", region: collarRegion, d: collarFront },
      ],
      details: [...(sleeveOut?.details ?? []), HEM_STITCH, ...pocketStitch, ...strapStitch, collarStitch(fSeam), ...vSeam],
      probes: {
        ...(sleeveOut ? sleeveOut.probes(true) : {}),
        body: [-140, 420], [collarRegion]: neckProbeFront,
        ...(F.rib ? { hemRib: [-120, F.hemY + 30] as P } : {}),
        ...(pocket ? { pocket: [(PK.x0 + PK.x1) / 2, 250] as P } : {}),
        ...(flag ? { flagLabel: [FLAG_X, bottom + 10] as P } : {}),
      },
      presets: [
        { id: "leftChest", label: "Sol göğüs", region: pocket ? "pocket" : "body", x: pocket ? 125 : 110, y: pocket ? 245 : tank ? 230 : 180, width: pocket ? 60 : 80, rotation: 0 },
        { id: "centerChest", label: "Orta göğüs", region: "body", x: 0, y: Math.max(220, frontDrop + 70), width: kind === "sweatshirt" ? 260 : 240, rotation: 0 },
        { id: "fullFront", label: "Ön büyük baskı", region: "body", x: 0, y: Math.round((frontDrop + bottom) / 2), width: Math.min(300, chestW * 3), rotation: 0 },
        ...(sleeveOut && S!.len > 300 ? [{ id: "leftSleeve", label: "Sol kol", region: "sleeveLeft", x: Math.round(sleeveOut.print[0]), y: Math.round(sleeveOut.print[1]), width: 200, rotation: sleeveOut.deg }] : []),
        ...(sleeveOut && S!.len <= 300 ? [{ id: "leftSleeve", label: "Sol kol", region: "sleeveLeft", x: Math.round(sleeveOut.print[0]), y: Math.round(sleeveOut.print[1]), width: 70, rotation: 0 }] : []),
      ] satisfies Preset[],
    };
    const back: ViewDef = {
      viewBox,
      shapes: [
        ...(sleeveOut ? sleeveOut.shapes(false) : []),
        { kind: "fill", region: "body", d: BODY_BACK },
        ...hemShapes,
        ...(flag ? [flagShape(-FLAG_X)] : []),
        ...armBands,
        { kind: "fill", region: collarRegion, d: collarBack },
      ],
      details: [...(sleeveOut?.details ?? []), HEM_STITCH, ...strapStitch, collarStitch(bSeam)],
      probes: {
        ...(sleeveOut ? sleeveOut.probes(false) : {}),
        body: [0, 400], [collarRegion]: centerProbe(bSeam, inward),
        ...(F.rib ? { hemRib: [-120, F.hemY + 30] as P } : {}),
        ...(flag ? { flagLabel: [-FLAG_X, bottom + 10] as P } : {}),
      },
      presets: [
        { id: "nape", label: "Ense", region: "body", x: 0, y: F.backDrop + 60, width: 70, rotation: 0 },
        { id: "backUpper", label: "Sırt üst", region: "body", x: 0, y: F.backDrop + 140, width: 280, rotation: 0 },
        { id: "backCenter", label: "Sırt orta", region: "body", x: 0, y: Math.round((F.backDrop + bottom) / 2), width: 300, rotation: 0 },
      ],
    };

    // ---- points of measure (from the drawing) ----
    const dist = (a: P, b: P) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    const pom = (id: string, code: string, label: string, how: string, base: number, grade: number, tol: number, ln?: [P, P], at?: number): PomDef =>
      ({ id, code, label, how, base: Math.round(base), grade, tol, line: ln, ...(at ? { at } : {}) });
    const off = (a: P, b: P, v: P): [P, P] => [add(a, v), add(b, v)];
    const ux = F.underarm[0], uy = F.underarm[1], sx = F.shoulder[0], sy = F.shoulder[1];
    const poms: PomDef[] = [
      pom("chest", "A", "Göğüs genişliği (1/2)", "Kol altından 2,5 cm aşağıda, yandan yana düz", 2 * ux, 25, 10, [[-ux, uy + 25], [ux, uy + 25]]),
      pom("length", "B", "Boy (HPS'ten)", F.rib ? "Omuz-boyun noktasından etek ribanası altına" : "Omuz-boyun noktasından etek kenarına", bottom, 20, 10, [[-(nx + 20), 2], [-(nx + 20), bottom]]),
      pom("hem", "C", F.rib ? "Etek genişliği (1/2, rahat)" : "Etek genişliği (1/2)", F.rib ? "Ribana alt kenarı, yandan yana" : "Etek kenarı, yandan yana", 2 * (F.rib ? F.rib.x : F.hemX), 25, 10,
        [[-(F.rib ? F.rib.x : F.hemX), bottom + 16], [F.rib ? F.rib.x : F.hemX, bottom + 16]]),
      tank
        ? pom("strap", "D", "Askı genişliği", "Omuz dikişinde, boyundan kol oyuntusuna", sx - nx, 3, 3, [[nx, -20], [sx, -20]])
        : { ...pom("shoulder", "D", "Omuz genişliği", "Omuz noktasından omuz noktasına", 2 * sx, 15, 8, [[-sx, sy - 24], [sx, sy - 24]]), at: 0.82 },
      pom("armhole", "E", tank ? "Kol oyuntusu (düz)" : "Kol evi (düz)", "Omuz noktasından kol altına", dist(F.shoulder, F.underarm), 10, 6, off(F.shoulder, F.underarm, [tank ? 26 : -26, 0])),
      ...(sleeveOut ? [
        pom("sleeve", "F", "Kol boyu", cuffLen ? "Omuz noktasından manşet altına" : "Omuz noktasından kol ağzına", dist(F.shoulder, sleeveOut.end), S!.len > 300 ? 10 : 5, S!.len > 300 ? 10 : 6, off(F.shoulder, sleeveOut.end, mul(sleeveOut.N, 26))),
        pom("opening", "G", cuffLen ? "Manşet genişliği (1/2, rahat)" : "Kol ağzı (1/2)", cuffLen ? "Manşet alt kenarı" : "Kol ağzı kenarı", dist(...sleeveOut.opening), 5, 5, off(...sleeveOut.opening, mul(sleeveOut.D, 16))),
        ...(cuffLen ? [pom("cuffHeight", "H", "Manşet yüksekliği", "Dikişten alt kenara", cuffLen, 0, 3, off(...sleeveOut.cuffIn!, mul(sleeveOut.N, -18)))] : []),
      ] : []),
      ...(F.rib ? [pom("ribHeight", "I", "Etek ribanası yüksekliği", "Dikişten alt kenara", F.rib.y - F.hemY, 0, 3, [[-(F.hemX - 50), F.hemY], [-(F.hemX - 50), F.rib.y]])] : []),
      pom("neckWidth", "J", "Yaka genişliği", "Omuz-boyun noktaları arası (dikişten)", 2 * nx, 5, 5, [[-nx, -24], [nx, -24]]),
      pom("frontDrop", "K", "Ön yaka düşüklüğü", "HPS hattından ön orta yaka dikişine", frontDrop, 5, 5, [[-14, 0], [-14, frontDrop]]),
      pom("backDrop", "L", "Arka yaka düşüklüğü", "HPS hattından arka orta yaka dikişine", F.backDrop, 0, 3),
      pom("collar", "M", tank ? "Biye genişliği" : "Yaka ribanası yüksekliği", "Bitmiş genişlik", W, 0, 2),
      ...(pocket ? [pom("pocketWidth", "N", "Cep genişliği", "Cep üst kenarı", PK.x1 - PK.x0, 0, 3, [[PK.x0, PK.y0 - 14], [PK.x1, PK.y0 - 14]]), pom("pocketHeight", "O", "Cep yüksekliği", "Üst kenardan uca", PK.y1 - PK.y0, 0, 3)] : []),
    ];
    return { front, back, poms };
  };
}

// ---- the four templates ----
const GREY = "#c9c7c1", WHITE = "#f3f1ec", BLACK = "#141414";

export const SWEATSHIRT: Template = {
  id: "sweatshirt", name: "Sweatshirt",
  regions: [r("body", "Gövde", GREY, "frenchTerry"), r("collar", "Yaka ribanası", GREY, "rib"), ...sleeveRegions(GREY, "frenchTerry", "rib"), r("hemRib", "Bel ribanası", GREY, "rib"), FLAG],
  options: [fitOpt(), neckOpt, flagOpt],
  build: makeBuild("sweatshirt"),
};
export const TSHIRT: Template = {
  id: "tshirt", name: "Tişört",
  regions: [r("body", "Gövde", WHITE, "jersey"), r("collar", "Yaka ribanası", WHITE, "rib"), ...sleeveRegions(WHITE, "jersey"), r("pocket", "Göğüs cebi", WHITE, "jersey"), FLAG],
  options: [fitOpt("Oversize (düşük omuz)"), neckOpt, { id: "pocket", label: "Cep", default: "none", choices: [{ id: "none", label: "Yok" }, { id: "chest", label: "Göğüs cebi" }] }, flagOpt],
  build: makeBuild("tshirt"),
};
export const LONGSLEEVE: Template = {
  id: "longsleeve", name: "Longsleeve",
  regions: [r("body", "Gövde", BLACK, "jersey"), r("collar", "Yaka ribanası", BLACK, "rib"), ...sleeveRegions(BLACK, "jersey", "rib"), FLAG],
  options: [fitOpt(), neckOpt, { id: "cuff", label: "Kol ucu", default: "rib", choices: [{ id: "rib", label: "Ribanalı manşet" }, { id: "hemmed", label: "Kıvırma dikiş" }] }, flagOpt],
  build: makeBuild("longsleeve"),
};
export const TANK: Template = {
  id: "tank", name: "Atlet",
  regions: [r("body", "Gövde", WHITE, "rib"), r("binding", "Biye", WHITE, "jersey"), FLAG],
  options: [{ id: "cut", label: "Kesim", default: "classic", choices: [{ id: "classic", label: "Klasik" }, { id: "muscle", label: "Geniş kol oyuntusu" }] }, flagOpt],
  build: makeBuild("tank"),
};
