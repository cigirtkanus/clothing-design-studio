import { createElement, forwardRef, useEffect, useImperativeHandle, useRef, useState, type ReactNode } from "react";
import type { Scene, SceneNode } from "../scene.ts";
import { corners, normAngle, type Graphic, type GraphicPatch } from "../graphics.ts";
import type { Note } from "../model.ts";

export type Selection = { kind: "region" | "graphic" | "note"; id: string } | null;
export type DragMode = "move" | "scale" | "rotate";

interface Props {
  scene: Scene;
  selection: Selection;
  /** graphics of this view as currently shown (draft included) */
  graphics: readonly Graphic[];
  label: (region: string) => string;
  onSelect: (s: Selection) => void;
  /** live drag preview (no history) */
  onDrag: (id: string, patch: GraphicPatch) => void;
  /** pointer released: commit the preview as one undo step */
  onDragEnd: (id: string, mode: DragMode) => void;
  /** notes of this view as shown (draft included) */
  notes: readonly Note[];
  noteText: (id: string) => string;
  onNoteDrag: (id: string, x: number, y: number) => void;
  onNoteDragEnd: (id: string) => void;
  /** "add note" mode: the next click on the drawing places a note */
  placing: boolean;
  onPlace: (x: number, y: number) => void;
}

export interface CanvasApi {
  /** client px -> view mm */
  toMm: (x: number, y: number) => [number, number];
  /** view mm -> client px */
  toClient: (x: number, y: number) => [number, number];
  pxPerMm: () => number;
  /** topmost garment region (filled piece) under a view-mm point; graphics are ignored */
  regionAt: (x: number, y: number) => string | null;
}

const SNAP_MM = 3;

export const Canvas = forwardRef<CanvasApi, Props>(function Canvas(props, ref) {
  const { scene, selection, graphics, label, onSelect, onDrag, onDragEnd, notes, noteText, onNoteDrag, onNoteDragEnd, placing, onPlace } = props;
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ mode: DragMode; start: [number, number]; orig: Graphic; pointer: number; moved: boolean } | null>(null);
  const noteDrag = useRef<{ start: [number, number]; orig: Note; pointer: number; moved: boolean } | null>(null);
  const [scale, setScale] = useState(1);   // px per mm, for constant-size handles
  const [snapped, setSnapped] = useState(false);

  const matrix = () => svg.current?.getScreenCTM() ?? null;
  const toMm = (x: number, y: number): [number, number] => {
    const m = matrix();
    if (!m) return [0, 0];
    const p = new DOMPoint(x, y).matrixTransform(m.inverse());
    return [p.x, p.y];
  };
  const toClient = (x: number, y: number): [number, number] => {
    const m = matrix();
    if (!m) return [0, 0];
    const p = new DOMPoint(x, y).matrixTransform(m);
    return [p.x, p.y];
  };
  useImperativeHandle(ref, () => ({
    toMm, toClient,
    pxPerMm: () => matrix()?.a ?? 1,
    regionAt: (x, y) => {
      const [cx, cy] = toClient(x, y);
      for (const el of document.elementsFromPoint(cx, cy)) {
        if (el.closest("[data-graphic]")) continue;
        const r = el.getAttribute("data-region");
        if (r && el.closest(".drawing") === svg.current && el.getAttribute("fill") !== "none") return r;
      }
      return null;
    },
  }));

  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const update = () => setScale(el.getScreenCTM()?.a ?? 1);
    const ro = new ResizeObserver(update);
    ro.observe(el);
    update();
    return () => ro.disconnect();
  }, []);

  const begin = (e: React.PointerEvent, mode: DragMode, g: Graphic) => {
    e.stopPropagation();
    if (e.button !== 0 || g.locked) return;
    svg.current?.setPointerCapture(e.pointerId);
    drag.current = { mode, start: toMm(e.clientX, e.clientY), orig: g, pointer: e.pointerId, moved: false };
  };
  const move = (e: React.PointerEvent) => {
    const nd = noteDrag.current;
    if (nd && e.pointerId === nd.pointer) {
      const p = toMm(e.clientX, e.clientY);
      nd.moved = true;
      onNoteDrag(nd.orig.id, nd.orig.x + p[0] - nd.start[0], nd.orig.y + p[1] - nd.start[1]);
      return;
    }
    const d = drag.current;
    if (!d || e.pointerId !== d.pointer) return;
    const p = toMm(e.clientX, e.clientY), o = d.orig;
    d.moved = true;
    if (d.mode === "move") {
      let x = o.x + p[0] - d.start[0];
      const y = o.y + p[1] - d.start[1];
      const snap = !e.altKey && Math.abs(x) < SNAP_MM;
      if (snap) x = 0;
      setSnapped(snap);
      onDrag(o.id, { x, y });
    } else if (d.mode === "scale") {
      const r0 = Math.hypot(d.start[0] - o.x, d.start[1] - o.y), r1 = Math.hypot(p[0] - o.x, p[1] - o.y);
      if (r0 > 0) onDrag(o.id, { width: o.width * (r1 / r0) });
    } else {
      const a0 = Math.atan2(d.start[1] - o.y, d.start[0] - o.x), a1 = Math.atan2(p[1] - o.y, p[0] - o.x);
      let r = o.rotation + ((a1 - a0) * 180) / Math.PI;
      if (e.shiftKey) r = Math.round(r / 15) * 15;
      onDrag(o.id, { rotation: normAngle(r) });
    }
  };
  const end = (e: React.PointerEvent) => {
    const nd = noteDrag.current;
    if (nd && e.pointerId === nd.pointer) {
      noteDrag.current = null;
      if (nd.moved) onNoteDragEnd(nd.orig.id);
      return;
    }
    const d = drag.current;
    if (!d || e.pointerId !== d.pointer) return;
    drag.current = null;
    setSnapped(false);
    if (d.moved) onDragEnd(d.orig.id, d.mode);
  };

  const render = (n: SceneNode): ReactNode => {
    const props: Record<string, unknown> = { key: n.key, ...n.attrs };
    const kids: ReactNode[] = [];
    if (n.region) {
      props["data-region"] = n.region;
      props.className = "region";
      props.onPointerDown = (e: React.PointerEvent) => { e.stopPropagation(); onSelect({ kind: "region", id: n.region! }); };
      kids.push(<title key="t">{label(n.region)}</title>);
    }
    if (n.graphic) {
      const g = graphics.find((x) => x.id === n.graphic);
      props["data-graphic"] = n.graphic;
      props.className = "graphic";
      props.onPointerDown = (e: React.PointerEvent) => {
        e.stopPropagation();
        onSelect({ kind: "graphic", id: n.graphic! });
        if (g) begin(e, "move", g);
      };
    }
    if (n.note) {
      const note = notes.find((x) => x.id === n.note);
      props["data-note"] = n.note;
      props.className = `note${selection?.kind === "note" && selection.id === n.note ? " on" : ""}`;
      props.onPointerDown = (e: React.PointerEvent) => {
        e.stopPropagation();
        if (placing) return;
        onSelect({ kind: "note", id: n.note! });
        if (e.button !== 0 || !note) return;
        svg.current?.setPointerCapture(e.pointerId);
        noteDrag.current = { start: toMm(e.clientX, e.clientY), orig: note, pointer: e.pointerId, moved: false };
      };
      kids.push(<title key="t">{noteText(n.note)}</title>);
    }
    if (n.text !== undefined) kids.push(n.text);
    if (n.children) kids.push(...n.children.map(render));
    const out = createElement(n.tag, props, ...kids);
    if (n.under && selection?.kind === "region" && n.under === selection.id) {
      // a selected cord gets a halo just beneath its outline (its colour stays readable)
      return [
        <path key={"halo" + n.key} d={String(n.attrs.d)} className="selection" fill="none" strokeOpacity={0.55}
          strokeWidth={Number(n.attrs.strokeWidth) + 10} strokeLinecap="round" pointerEvents="none" />,
        out,
      ];
    }
    return out;
  };

  const regionOutline = selection?.kind === "region"
    ? scene.items.filter((it) => it.region === selection.id && it.attrs.fill !== "none").map((it) => (
      <path key={"sel" + it.key} d={String(it.attrs.d)} className="selection" fill="none" strokeWidth={3}
        vectorEffect="non-scaling-stroke" strokeLinejoin="round" pointerEvents="none" />
    ))
    : null;

  const g = selection?.kind === "graphic" ? graphics.find((x) => x.id === selection.id) : undefined;
  let handles: ReactNode = null;
  if (g && !g.hidden) {
    const c = corners(g), k = 1 / scale, t = (g.rotation * Math.PI) / 180;
    const reach = (g.width * g.aspect) / 2 + 26 * k;
    const rot: [number, number] = [g.x + Math.sin(t) * reach, g.y - Math.cos(t) * reach];
    const topMid: [number, number] = [(c[0][0] + c[1][0]) / 2, (c[0][1] + c[1][1]) / 2];
    handles = (
      <g className={`handles${g.locked ? " locked" : ""}`}>
        <polygon points={c.map((p) => p.join(",")).join(" ")} fill="none" vectorEffect="non-scaling-stroke" strokeWidth={1.5}
          strokeDasharray={g.locked ? "4 3" : undefined} pointerEvents="none" />
        {!g.locked && <>
          <line x1={topMid[0]} y1={topMid[1]} x2={rot[0]} y2={rot[1]} vectorEffect="non-scaling-stroke" strokeWidth={1.5} pointerEvents="none" />
          {c.map((p, i) => (
            <rect key={i} data-handle={`scale-${i}`} x={p[0] - 5 * k} y={p[1] - 5 * k} width={10 * k} height={10 * k} rx={2 * k}
              vectorEffect="non-scaling-stroke" strokeWidth={1.5} className="h-scale" onPointerDown={(e) => begin(e, "scale", g)} />
          ))}
          <circle data-handle="rotate" cx={rot[0]} cy={rot[1]} r={6 * k} vectorEffect="non-scaling-stroke" strokeWidth={1.5}
            className="h-rotate" onPointerDown={(e) => begin(e, "rotate", g)} />
        </>}
      </g>
    );
  }

  return (
    <svg
      ref={svg}
      className={`drawing${placing ? " placing" : ""}`}
      onPointerDownCapture={(e) => {
        // "add note" mode: the click places a note wherever it lands (regions, prints, background)
        if (!placing || e.button !== 0) return;
        e.stopPropagation();
        const p = toMm(e.clientX, e.clientY);
        onPlace(p[0], p[1]);
      }}
      viewBox={scene.viewBox}
      role="img"
      aria-label="Teknik çizim"
      onPointerDown={(e) => { if (e.target === e.currentTarget) onSelect(null); }}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
    >
      <defs dangerouslySetInnerHTML={{ __html: scene.defs }} />
      {scene.items.map(render)}
      {regionOutline}
      {snapped && <line className="guide" x1={0} x2={0} y1={-390} y2={760} vectorEffect="non-scaling-stroke" pointerEvents="none" />}
      {handles}
    </svg>
  );
});
