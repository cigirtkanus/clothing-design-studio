// Fabric library. Textures are our own stylised SVG tiles (mm), drawn over the region colour as light/shade marks,
// so a fabric never changes the colour value itself. Tiles are a little larger than life so they read at flat scale.
export interface Fabric {
  readonly id: string;
  readonly label: string;
  /** swatch caption */
  readonly short: string;
  readonly group: "Örme" | "Dokuma";
  /** default weight, g/m² */
  readonly gsm: number;
  /** default fibre content */
  readonly composition: string;
  readonly tile: readonly [number, number];
  /** tile content (SVG markup, mm) */
  readonly svg: string;
}

const D = (o: number) => `stroke="#000" stroke-opacity="${o}"`;
const L = (o: number) => `stroke="#fff" stroke-opacity="${o}"`;

/** deterministic speckles for brushed / heather surfaces */
function speckles(n: number, size: number, seed: number): string {
  let s = seed, out = "";
  const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let i = 0; i < n; i++) {
    const x = (rnd() * size).toFixed(2), y = (rnd() * size).toFixed(2), r = (0.6 + rnd() * 0.9).toFixed(2);
    out += i % 3 === 0 ? `<circle cx="${x}" cy="${y}" r="${r}" fill="#000" fill-opacity="0.07"/>` : `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff" fill-opacity="0.16"/>`;
  }
  return out;
}

export const FABRICS: readonly Fabric[] = [
  { id: "frenchTerry", short: "French terry", label: "French terry (3 iplik)", group: "Örme", gsm: 330, composition: "%100 pamuk", tile: [10, 10],
    svg: `<circle cx="2.5" cy="2.5" r="0.9" fill="#000" fill-opacity="0.1"/><circle cx="7.5" cy="7.5" r="0.9" fill="#000" fill-opacity="0.1"/><circle cx="7.5" cy="2.5" r="0.7" fill="#fff" fill-opacity="0.14"/><circle cx="2.5" cy="7.5" r="0.7" fill="#fff" fill-opacity="0.14"/>` },
  { id: "fleece", short: "Polar", label: "Şardonlu polar (3 iplik)", group: "Örme", gsm: 320, composition: "%80 pamuk %20 polyester", tile: [16, 16], svg: speckles(14, 16, 7) },
  { id: "jersey", short: "Süprem", label: "Süprem (single jersey)", group: "Örme", gsm: 180, composition: "%100 pamuk", tile: [6, 8],
    svg: `<path d="M0.6 0L3 3.4L5.4 0M0.6 4L3 7.4L5.4 4" fill="none" ${D(0.09)} stroke-width="0.7"/>` },
  { id: "pique", short: "Pike", label: "Pike", group: "Örme", gsm: 220, composition: "%100 pamuk", tile: [9, 9],
    svg: `<path d="M4.5 0.8L8.2 4.5L4.5 8.2L0.8 4.5Z" fill="none" ${D(0.12)} stroke-width="0.8"/><circle cx="4.5" cy="4.5" r="1" fill="#fff" fill-opacity="0.12"/>` },
  { id: "waffle", short: "Waffle", label: "Waffle", group: "Örme", gsm: 260, composition: "%100 pamuk", tile: [12, 12],
    svg: `<rect x="1.4" y="1.4" width="9.2" height="9.2" rx="1.2" fill="#fff" fill-opacity="0.12" ${D(0.16)} stroke-width="1.2"/>` },
  { id: "rib", short: "Ribana", label: "Ribana 2x1", group: "Örme", gsm: 300, composition: "%95 pamuk %5 elastan", tile: [7, 7],
    svg: `<path d="M3.5 0V7" ${D(0.16)} stroke-width="1.4"/><path d="M6.2 0V7" ${L(0.12)} stroke-width="0.9"/>` },
  { id: "twill", short: "Gabardin", label: "Gabardin (twill)", group: "Dokuma", gsm: 280, composition: "%100 pamuk", tile: [8, 8],
    svg: `<path d="M-2 10L10 -2M-2 2L2 -2M6 10L10 6" ${D(0.12)} stroke-width="1.1"/><path d="M2 10L10 2" ${L(0.1)} stroke-width="0.8"/>` },
  { id: "canvas", short: "Kanvas", label: "Kanvas", group: "Dokuma", gsm: 340, composition: "%100 pamuk", tile: [6, 6],
    svg: `<path d="M0 1.5H6M0 4.5H6" ${D(0.09)} stroke-width="1"/><path d="M1.5 0V6M4.5 0V6" ${L(0.12)} stroke-width="0.9"/>` },
  { id: "denim", short: "Denim", label: "Denim (12 oz)", group: "Dokuma", gsm: 400, composition: "%100 pamuk", tile: [7, 7],
    svg: `<path d="M-1.75 8.75L8.75 -1.75M-1.75 1.75L1.75 -1.75M5.25 8.75L8.75 5.25" ${D(0.2)} stroke-width="1.3"/><path d="M1.75 8.75L8.75 1.75" ${L(0.16)} stroke-width="0.7"/>` },
  { id: "ripstop", short: "Ripstop", label: "Naylon ripstop", group: "Dokuma", gsm: 70, composition: "%100 poliamid", tile: [16, 16],
    svg: `<path d="M0 0.5H16M0.5 0V16" ${D(0.13)} stroke-width="0.9"/><path d="M0 8.5H16M8.5 0V16" ${L(0.1)} stroke-width="0.6"/>` },
  { id: "corduroy", short: "Kadife", label: "Fitilli kadife", group: "Dokuma", gsm: 300, composition: "%98 pamuk %2 elastan", tile: [8, 8],
    svg: `<rect x="0.6" y="0" width="5" height="8" fill="#fff" fill-opacity="0.13"/><path d="M7 0V8" ${D(0.2)} stroke-width="1.4"/>` },
];
export type FabricId = string;
export const fabricOf = (id: FabricId): Fabric | undefined => FABRICS.find((f) => f.id === id);
export const MIN_GSM = 20, MAX_GSM = 1000, MAX_COMPOSITION = 80;

/** Pattern definition for a fabric at a grain angle (deg). The id is stable so screen and file share it. */
export const textureId = (fabric: FabricId, grain: number) => `tex-${fabric}-${grain < 0 ? "m" + -grain : grain}`;
export function texturePattern(f: Fabric, grain: number): string {
  const [w, h] = f.tile;
  const rot = grain ? ` patternTransform="rotate(${grain})"` : "";
  return `<pattern id="${textureId(f.id, grain)}" width="${w}" height="${h}" patternUnits="userSpaceOnUse"${rot}>${f.svg}</pattern>`;
}
