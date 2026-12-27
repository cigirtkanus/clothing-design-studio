import { HOODIE } from "./hoodie.ts";
import { LONGSLEEVE, SWEATSHIRT, TANK, TSHIRT } from "./tops.ts";
import type { Built, BuildInput, Template } from "./types.ts";

export type TemplateId = "hoodie" | "sweatshirt" | "tshirt" | "longsleeve" | "tank";
export const TEMPLATE_IDS: readonly TemplateId[] = ["hoodie", "sweatshirt", "tshirt", "longsleeve", "tank"];
const REGISTRY: Record<TemplateId, Template> = { hoodie: HOODIE, sweatshirt: SWEATSHIRT, tshirt: TSHIRT, longsleeve: LONGSLEEVE, tank: TANK };
export const getTemplate = (id: TemplateId): Template => REGISTRY[id];

export function defaultStyle(t: Template): Record<string, string> {
  const out: Record<string, string> = {};
  for (const o of t.options) out[o.id] = o.default;
  return out;
}

const memo = new Map<string, Built>();
/** Views of a template for a style + trims; the same inputs return the same object (cheap for React memo). */
export function viewsOf(id: TemplateId, input: BuildInput): Built {
  const key = `${id}|${JSON.stringify(input.style)}|${JSON.stringify(input.trims)}`;
  let v = memo.get(key);
  if (!v) {
    v = getTemplate(id).build(input);
    if (memo.size > 64) memo.delete(memo.keys().next().value!);
    memo.set(key, v);
  }
  return v;
}
/** Regions drawn in at least one view of this style. */
export function visibleRegions(id: TemplateId, input: BuildInput): Set<string> {
  const v = viewsOf(id, input);
  return new Set([...v.front.shapes, ...v.back.shapes].map((s) => s.region));
}

/** Product list shown in the sidebar. */
export const PRODUCTS: readonly { id: TemplateId; name: string }[] = TEMPLATE_IDS.map((id) => ({ id, name: REGISTRY[id].name }));

export * from "./types.ts";
