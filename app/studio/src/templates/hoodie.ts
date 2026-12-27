// Hoodie flat (own drawing, size M laid flat, mm). Origin: x = 0 centre front/back, y = 0 high point of shoulder.
// Front view: the wearer's LEFT side is on the viewer's RIGHT (x > 0); back view: wearer's left is at x < 0.
// The drawing is a pure function of the style options (fit, closure, pocket, hood, cord, flag label) and the trims.
import { add, cubicAt, mid, mirrorPath, mul, mx, path, sub, symmetric, type P, type Seg } from "./geom.ts";
import type { Built, BuildInput, Detail, PomDef, Preset, RegionDef, Shape, StyleOption, Template, ViewDef } from "./types.ts";

const BASE = "#c9c7c1";   // heather grey
const MAIN = "frenchTerry", RIB = "rib", LINING = "jersey";
export const HOODIE_REGIONS: readonly RegionDef[] = [
  { id: "body", label: "Gövde", defaultColor: BASE, defaultFabric: MAIN },
  { id: "hood", label: "Kapüşon", defaultColor: BASE, defaultFabric: MAIN },
  { id: "hoodLining", label: "Kapüşon içi", defaultColor: BASE, defaultFabric: LINING },
  { id: "sleeveLeft", label: "Sol kol", defaultColor: BASE, pair: "sleeveRight", defaultFabric: MAIN },
  { id: "sleeveRight", label: "Sağ kol", defaultColor: BASE, pair: "sleeveLeft", defaultFabric: MAIN },
  { id: "cuffLeft", label: "Sol manşet", defaultColor: BASE, pair: "cuffRight", defaultFabric: RIB },
  { id: "cuffRight", label: "Sağ manşet", defaultColor: BASE, pair: "cuffLeft", defaultFabric: RIB },
  { id: "hemRib", label: "Bel ribanası", defaultColor: BASE, defaultFabric: RIB },
  { id: "pocket", label: "Kanguru cep", defaultColor: BASE, defaultFabric: MAIN },
  { id: "drawcord", label: "Kapüşon ipi", defaultColor: "#f3f1ec", trim: true },
  { id: "zipTape", label: "Fermuar şeridi", defaultColor: "#2b2b2d", trim: true },
  { id: "flagLabel", label: "Sancak etiket", defaultColor: "#1d1d1f", trim: true },
];

export const HOODIE_OPTIONS: readonly StyleOption[] = [
  { id: "fit", label: "Kalıp", default: "regular", choices: [{ id: "regular", label: "Regular" }, { id: "oversized", label: "Oversize" }] },
  { id: "closure", label: "Kapama", default: "pullover", choices: [{ id: "pullover", label: "Kapalı (kazak)" }, { id: "fullZip", label: "Tam fermuar" }] },
  { id: "pocket", label: "Cep", default: "kangaroo", choices: [{ id: "kangaroo", label: "Kanguru" }, { id: "none", label: "Yok" }] },
  { id: "hood", label: "Kapüşon", default: "lined", choices: [{ id: "lined", label: "Astarlı (çift kat)" }, { id: "single", label: "Tek kat" }] },
  { id: "drawcord", label: "Kapüşon ipi", default: "yes", choices: [{ id: "yes", label: "Var" }, { id: "no", label: "Yok" }] },
  { id: "flagLabel", label: "Sancak etiket", default: "none", choices: [{ id: "none", label: "Yok" }, { id: "hem", label: "Etekte (sol yan)" }] },
];

interface Fit {
  neck: P; shoulder: P; underarm: P; sideUp: [P, P]; sideDown: [P, P];
  hemX: number; hemY: number; ribY: number; ribX: number; sleeveDeg: number; sleeveLen: number; cuffHalf: number;
}
const FITS: Record<string, Fit> = {
  regular: { neck: [105, 2], shoulder: [290, 45], underarm: [295, 265], sideUp: [[286, 120], [288, 200]], sideDown: [[291, 400], [289, 520]],
    hemX: 290, hemY: 640, ribY: 722, ribX: 281, sleeveDeg: 28, sleeveLen: 500, cuffHalf: 62.5 },
  oversized: { neck: [108, 2], shoulder: [336, 82], underarm: [339, 300], sideUp: [[334, 150], [336, 230]], sideDown: [[339, 420], [337, 545]],
    hemX: 337, hemY: 652, ribY: 734, ribX: 327, sleeveDeg: 22, sleeveLen: 440, cuffHalf: 66 },
};

// ---- hood (same for both fits) ----
const HOOD_SIDE: Seg[] = [["C", [100, -345], [182, -268], [182, -165]], ["C", [182, -85], [168, -12], [142, 24]]];
const HOOD_FRONT = symmetric([0, -345], [...HOOD_SIDE, ["C", [118, 72], [62, 110], [0, 114]]]);
const HOOD_BACK = symmetric([0, -345], [...HOOD_SIDE, ["C", [112, 36], [58, 42], [0, 42]]]);
const OPENING: [P, Seg[]] = [[0, -296], [["C", [64, -296], [106, -240], [106, -158]], ["C", [106, -80], [62, 20], [0, 84]]]];
const LINING_D = symmetric(...OPENING);

// ---- drawcords (centre-lines, stroked) ----
const CORD_R: [P, P, P, P] = [[40, 62], [44, 140], [36, 220], [42, 300]];
const CORD_L: [P, P, P, P] = [[-40, 62], [-36, 150], [-46, 230], [-38, 308]];
const cordD = (c: [P, P, P, P]) => path(c[0], [["C", c[1], c[2], c[3]]], false);
const rect = (x0: number, y0: number, x1: number, y1: number) => path([x0, y0], [["L", [x1, y0]], ["L", [x1, y1]], ["L", [x0, y1]]]);
const circle = (c: P, r: number) => `M${c[0] - r} ${c[1]}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
const aglet = (tip: P, w: number, len: number) => rect(tip[0] - w / 2, tip[1] - 2, tip[0] + w / 2, tip[1] + len);

const line = (a: P, b: P) => path(a, [["L", b]], false);
const stitch = (d: string, twin?: string, transform?: string): Detail => ({ d, style: "stitch", twin, transform });

function build({ style, trims }: BuildInput): Built {
  const F = FITS[style.fit] ?? FITS.regular;
  const zip = style.closure === "fullZip", pocket = style.pocket !== "none", lined = style.hood !== "single";
  const cord = style.drawcord !== "no", flag = style.flagLabel === "hem";
  const cordW = trims.drawcord?.shape === "flat" ? 11 : 7, tip = trims.drawcord?.tip ?? "metal";
  const k = F.hemX / 290, dy = F.hemY - 640;

  // ---- body ----
  const SIDE: Seg[] = [["C", F.sideUp[0], F.sideUp[1], F.underarm], ["C", F.sideDown[0], F.sideDown[1], [F.hemX, F.hemY]]];
  const ARMHOLE_UP: Seg = ["C", F.sideUp[1], F.sideUp[0], F.shoulder];
  const bodyPath = (cfNeck: P, neckIn: [P, P]) => symmetric(cfNeck, [["C", neckIn[0], neckIn[1], F.neck], ["L", F.shoulder], ...SIDE, ["L", [0, F.hemY]]]);
  const BODY_FRONT = bodyPath([0, 95], [[55, 95], [100, 60]]);
  const BODY_BACK = bodyPath([0, 28], [[55, 28], [100, 18]]);
  const HEM = symmetric([0, F.hemY], [["L", [F.hemX, F.hemY]], ["L", [F.ribX, F.ribY]], ["L", [0, F.ribY]]]);
  const HEM_STITCH = stitch(line([-(F.hemX - 0.4), F.hemY - 8], [F.hemX - 0.4, F.hemY - 8]), "translate(0 -6)");

  // ---- sleeve, computed along its axis ----
  const ANG = (F.sleeveDeg * Math.PI) / 180;
  const D: P = [Math.sin(ANG), Math.cos(ANG)];   // down the sleeve
  const N: P = [Math.cos(ANG), -Math.sin(ANG)];  // across, towards the outer (top) edge
  const TOP_MID = mid(F.shoulder, F.underarm);
  const CUFF_C = add(TOP_MID, mul(D, F.sleeveLen));
  const COUT = add(CUFF_C, mul(N, F.cuffHalf)), CIN = add(CUFF_C, mul(N, -F.cuffHalf));
  const COUT2 = add(add(COUT, mul(D, 75)), mul(N, -5)), CIN2 = add(add(CIN, mul(D, 75)), mul(N, 5));
  const SLEEVE: [P, Seg[]] = [F.shoulder, [
    ["Q", add(mid(F.shoulder, COUT), mul(N, 14)), COUT],
    ["L", CIN],
    ["Q", add(mid(CIN, F.underarm), mul(N, 8)), F.underarm],
    ARMHOLE_UP,
  ]];
  const CUFF: [P, Seg[]] = [COUT, [["L", COUT2], ["Q", add(mid(COUT2, CIN2), mul(D, 4)), CIN2], ["L", CIN]]];
  const CUFF_STITCH: [P, Seg[]] = [sub(COUT, mul(D, 7)), [["L", sub(CIN, mul(D, 7))]]];
  const tw = mul(D, -6), twinR = `translate(${tw[0].toFixed(2)} ${tw[1].toFixed(2)})`, twinL = `translate(${(-tw[0]).toFixed(2)} ${tw[1].toFixed(2)})`;
  const SLEEVE_PROBE = add(TOP_MID, mul(D, F.sleeveLen / 2));
  const SLEEVE_PRINT = add(TOP_MID, mul(D, F.sleeveLen * 0.58));
  const SLEEVE_DEG = Math.round((Math.atan2(D[1], D[0]) * 180) / Math.PI);   // sleeve axis
  const CUFF_PROBE = add(CUFF_C, mul(D, 37));

  function sleeves(wearerLeftAtPositiveX: boolean) {
    const pos = wearerLeftAtPositiveX ? "Left" : "Right", neg = wearerLeftAtPositiveX ? "Right" : "Left";
    const shapes: Shape[] = [
      { kind: "fill", region: `sleeve${pos}`, d: path(...SLEEVE), grain: -F.sleeveDeg },
      { kind: "fill", region: `sleeve${neg}`, d: mirrorPath(...SLEEVE), grain: F.sleeveDeg },
      { kind: "fill", region: `cuff${pos}`, d: path(...CUFF), grain: -F.sleeveDeg },
      { kind: "fill", region: `cuff${neg}`, d: mirrorPath(...CUFF), grain: F.sleeveDeg },
    ];
    return {
      shapes,
      details: [stitch(path(...CUFF_STITCH, false), twinR), stitch(mirrorPath(...CUFF_STITCH, false), twinL)],
      probes: { [`sleeve${pos}`]: SLEEVE_PROBE, [`sleeve${neg}`]: mx(SLEEVE_PROBE), [`cuff${pos}`]: CUFF_PROBE, [`cuff${neg}`]: mx(CUFF_PROBE) } as Record<string, P>,
    };
  }

  // ---- pocket (scaled with the body width) ----
  const pk = (x: number, y: number): P => [x * k, y + dy];
  const POCKET = symmetric(pk(0, 410), [["L", pk(140, 410)], ["C", pk(160, 450), pk(185, 495), pk(215, 522)], ["L", pk(215, 612)], ["L", pk(0, 612)]]);
  const half = (x0: number, x1: number, y: number) => (zip ? [line([-x1, y], [-x0, y]), line([x0, y], [x1, y])] : [line([-x1, y], [x1, y])]);
  const pocketDetails: Detail[] = !pocket ? [] : [
    ...half(zip ? 12 : 0, 136 * k, 418 + dy).map((d) => stitch(d, "translate(0 6)")),
    stitch(zip
      ? path(pk(-14, 604), [["L", pk(-207, 604)], ["L", pk(-207, 528)]], false) + path(pk(14, 604), [["L", pk(207, 604)], ["L", pk(207, 528)]], false)
      : path(pk(-207, 528), [["L", pk(-207, 604)], ["L", pk(207, 604)], ["L", pk(207, 528)]], false), "translate(0 -5) scale(0.975 1)"),
  ];

  // ---- full zip ----
  const ZIP_TOP = 58, zipHalf = trims.zipper?.size === "8" ? 9 : trims.zipper?.size === "3" ? 6 : 7.5;
  const zipShapes: Shape[] = zip ? [{ kind: "fill", region: "zipTape", d: rect(-zipHalf, ZIP_TOP, zipHalf, F.ribY) }] : [];
  const zipDetails: Detail[] = zip ? [
    { d: line([0, ZIP_TOP + 4], [0, F.ribY - 3]), style: "teeth" },
    { d: path([-6, 116], [["L", [6, 116]], ["L", [5, 150]], ["Q", [0, 156], [-5, 150]]]) + circle([0, 120], 2.4), style: "metal" },
    { d: rect(-zipHalf + 1, F.ribY - 12, zipHalf - 1, F.ribY - 4), style: "metal" },
  ] : [];

  // ---- flag label: sticks out of the hem seam on the wearer's left side ----
  const FLAG_X = F.hemX - 40;
  const flagShape = (x: number): Shape => ({ kind: "fill", region: "flagLabel", d: rect(x - 12, F.ribY - 44, x + 12, F.ribY + 18) });

  // ---- cords, eyelets, tips ----
  const cordShapes: Shape[] = !cord ? [] : [
    { kind: "cord", region: "drawcord", d: cordD(CORD_R), width: cordW },
    { kind: "cord", region: "drawcord", d: cordD(CORD_L), width: cordW },
    ...(tip === "knot" ? [CORD_R[3], CORD_L[3]].map((t): Shape => ({ kind: "fill", region: "drawcord", d: circle([t[0], t[1] + 4], cordW * 0.95) })) : []),
  ];
  const cordDetails: Detail[] = !cord ? [] : [
    trims.eyelet?.type === "stitched"
      ? { d: circle(CORD_R[0], 6.5) + circle(CORD_L[0], 6.5), style: "thread" }
      : { d: circle(CORD_R[0], 6) + circle(CORD_L[0], 6), style: "metal" },
    ...(tip === "metal" ? [{ d: aglet(CORD_R[3], cordW + 1, 24) + aglet(CORD_L[3], cordW + 1, 24), style: "metal" } as Detail] : []),
    ...(tip === "plastic" ? [{ d: aglet(CORD_R[3], cordW, 18) + aglet(CORD_L[3], cordW, 18), style: "tip" } as Detail] : []),
  ];

  const hoodInside: Shape = lined
    ? { kind: "fill", region: "hoodLining", d: LINING_D, overlay: "shadow" }
    : { kind: "fill", region: "hood", d: LINING_D, overlay: "shadow" };

  const front: ViewDef = (() => {
    const s = sleeves(true);
    const presets: Preset[] = [
      { id: "leftChest", label: "Sol göğüs", region: "body", x: 110, y: 190, width: 90, rotation: 0 },
      { id: "centerChest", label: "Orta göğüs", region: "body", x: 0, y: 240, width: 260, rotation: 0 },
      ...(pocket ? [{ id: "pocket", label: "Cep", region: "pocket", x: zip ? Math.round(105 * k) : 0, y: 515 + dy, width: zip ? 110 : 160, rotation: 0 }] : []),
      { id: "leftSleeve", label: "Sol kol", region: "sleeveLeft", x: Math.round(SLEEVE_PRINT[0]), y: Math.round(SLEEVE_PRINT[1]), width: 200, rotation: SLEEVE_DEG },
    ];
    return {
      viewBox: VIEWBOX,
      shapes: [
        ...s.shapes,
        { kind: "fill", region: "body", d: BODY_FRONT },
        { kind: "fill", region: "hemRib", d: HEM },
        ...(flag ? [flagShape(FLAG_X)] : []),
        ...(pocket ? [{ kind: "fill", region: "pocket", d: POCKET } as Shape] : []),
        ...zipShapes,
        { kind: "fill", region: "hood", d: HOOD_FRONT },
        hoodInside,
        ...cordShapes,
      ],
      details: [
        ...s.details,
        HEM_STITCH,
        ...pocketDetails,
        stitch(symmetric(...OPENING), "translate(0 -110) scale(1.035) translate(0 110)", "translate(0 -110) scale(1.09) translate(0 110)"),
        ...zipDetails,
        ...cordDetails,
      ],
      probes: {
        ...s.probes,
        body: [200, 300], hood: [142, -150], hemRib: [-120, F.hemY + 40],
        ...(lined ? { hoodLining: [0, -150] as P } : {}),
        ...(pocket ? { pocket: pk(100, 540) } : {}),
        ...(zip ? { zipTape: [0, 380] as P } : {}),
        ...(flag ? { flagLabel: [FLAG_X, F.ribY + 10] as P } : {}),
        ...(cord ? { drawcord: cubicAt(...CORD_R, 0.5) } : {}),
      },
      presets,
    };
  })();

  const back: ViewDef = (() => {
    const s = sleeves(false);
    return {
      viewBox: VIEWBOX,
      shapes: [
        ...s.shapes,
        { kind: "fill", region: "body", d: BODY_BACK },
        { kind: "fill", region: "hemRib", d: HEM },
        ...(flag ? [flagShape(-FLAG_X)] : []),
        { kind: "fill", region: "hood", d: HOOD_BACK },
      ],
      details: [...s.details, HEM_STITCH, { d: line([0, -345], [0, 42]), style: "seam" }],
      probes: { ...s.probes, body: [0, 300], hood: [90, -150], hemRib: [-120, F.hemY + 40], ...(flag ? { flagLabel: [-FLAG_X, F.ribY + 10] as P } : {}) },
      presets: [
        { id: "nape", label: "Ense", region: "body", x: 0, y: 80, width: 70, rotation: 0 },
        { id: "backUpper", label: "Sırt üst", region: "body", x: 0, y: 160, width: 300, rotation: 0 },
        { id: "backCenter", label: "Sırt orta", region: "body", x: 0, y: 340, width: 320, rotation: 0 },
        { id: "rightSleeveBack", label: "Sağ kol", region: "sleeveRight", x: Math.round(SLEEVE_PRINT[0]), y: Math.round(SLEEVE_PRINT[1]), width: 200, rotation: SLEEVE_DEG },
      ],
    };
  })();
  // ---- points of measure, read from the same geometry the flat is drawn with (size M laid flat) ----
  const r1 = (n: number) => Math.round(n);
  const dist = (a: P, b: P) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const pom = (id: string, code: string, label: string, how: string, base: number, grade: number, tol: number, line?: [P, P]): PomDef => ({ id, code, label, how, base: r1(base), grade, tol, line });
  const off = (a: P, b: P, v: P): [P, P] => [add(a, v), add(b, v)];
  const ux = F.underarm[0], uy = F.underarm[1], sx = F.shoulder[0], sy = F.shoulder[1];
  const poms: PomDef[] = [
    pom("chest", "A", "Göğüs genişliği (1/2)", "Kol altından 2,5 cm aşağıda, yandan yana düz", 2 * F.underarm[0], 25, 10, [[-ux, uy + 25], [ux, uy + 25]]),
    pom("length", "B", "Boy (HPS'ten)", "Omuz-boyun noktasından etek ribanası altına", F.ribY, 20, 10, [[F.neck[0] + 20, 2], [F.neck[0] + 20, F.ribY]]),
    pom("hem", "C", "Etek genişliği (1/2, rahat)", "Ribana alt kenarı, yandan yana", 2 * F.ribX, 25, 10, [[-F.ribX, F.ribY + 16], [F.ribX, F.ribY + 16]]),
    { ...pom("shoulder", "D", "Omuz genişliği", "Omuz noktasından omuz noktasına", 2 * F.shoulder[0], 15, 8, [[-sx, sy - 24], [sx, sy - 24]]), at: 0.82 },
    pom("armhole", "E", "Kol evi (düz)", "Omuz noktasından kol altına", dist(F.shoulder, F.underarm), 10, 6, off(F.shoulder, F.underarm, [-26, 0])),
    pom("sleeve", "F", "Kol boyu", "Omuz noktasından manşet altına", dist(F.shoulder, COUT2), 10, 10, off(F.shoulder, COUT2, mul(N, 26))),
    pom("cuff", "G", "Manşet genişliği (1/2, rahat)", "Manşet alt kenarı", dist(COUT2, CIN2), 5, 5, off(COUT2, CIN2, mul(D, 16))),
    pom("cuffHeight", "H", "Manşet yüksekliği", "Dikişten alt kenara", 75, 0, 3, off(CIN, CIN2, mul(N, -18))),
    pom("ribHeight", "I", "Etek ribanası yüksekliği", "Dikişten alt kenara", F.ribY - F.hemY, 0, 3, [[-(F.hemX - 50), F.hemY], [-(F.hemX - 50), F.ribY]]),
    pom("neckDrop", "J", "Ön ortası yaka düşüklüğü", "HPS hattından ön orta yaka dikişine", 95, 5, 5, [[-14, 0], [-14, 95]]),
    pom("hoodHeight", "K", "Kapüşon yüksekliği", "HPS'ten kapüşon tepesine", 345, 10, 10, [[-205, 0], [-205, -345]]),
    pom("hoodWidth", "L", "Kapüşon genişliği (önden)", "Önden en geniş yer", 2 * 182, 10, 10, [[-182, -200], [182, -200]]),
    ...(pocket ? [pom("pocketWidth", "M", "Cep genişliği (alt)", "Cep alt kenarı", 2 * 215 * k, 10, 5, [pk(-215, 628), pk(215, 628)]), pom("pocketHeight", "N", "Cep yüksekliği", "Cep üst kenarından alta", 202, 5, 5, [pk(-238, 410), pk(-238, 612)])] : []),
    ...(zip ? [pom("zip", "P", "Fermuar boyu", "Görünür fermuar dişi", F.ribY - ZIP_TOP - 7, 20, 5, [[22, ZIP_TOP + 4], [22, F.ribY - 3]])] : []),
  ];
  return { front, back, poms };
}

const VIEWBOX = [-700, -390, 1400, 1150] as const;

export const HOODIE: Template = { id: "hoodie", name: "Hoodie", regions: HOODIE_REGIONS, options: HOODIE_OPTIONS, build };
