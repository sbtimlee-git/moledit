/**
 * Renders a Molecule (plus editor overlays) to SVG markup.
 * Full re-render on every change is fast enough for drawing-sized molecules.
 */
import type { Arrow, Atom, Bond, Molecule, TextNote } from '../model/molecule';
import { hasValenceError } from '../model/valence';
import { add, dist, dot, normalize, perp, scale, sub } from '../geometry';
import type { Vec } from '../geometry';
import { labelExit, labelSvg, layoutLabel, textWidth } from './labels';
import type { LabelLayout } from './labels';

export interface RenderState {
  hoverAtom?: number;
  hoverBond?: number;
  /** Ghost bond shown while dragging. */
  preview?: { from: Vec; to: Vec };
  /** Hover colour: normal (blue) or eraser (red). */
  hoverStyle?: 'normal' | 'erase';
  /** Selected atom ids; a bond is selected when both ends are. */
  selection?: ReadonlySet<number>;
  /** Rubber-band selection rectangle corners. */
  rubber?: { a: Vec; b: Vec };
  /** Ghost ring vertices shown under a ring tool. */
  ghostRing?: Vec[];
  /** Hovered arrow or text id. */
  hoverItem?: number;
  /** Ghost arrow shown while dragging with the arrow tool. */
  arrowPreview?: { x1: number; y1: number; x2: number; y2: number; kind: Arrow['kind'] };
  /** Mark valence errors in red (default true; off for exported images). */
  showErrors?: boolean;
  /** Freehand (lasso) selection path. */
  lasso?: Vec[];
  /**
   * Selection frame with a rotation handle. `px` is one screen pixel in model
   * units so the handle keeps a constant on-screen size.
   */
  selectionFrame?: { x0: number; y0: number; x1: number; y1: number; handle: Vec; px: number; angleText?: string; hot?: boolean; pivot?: Vec };
}

const DOUBLE_OFFSET = 6;
const WEDGE_HALF = 3.5;

const f = (n: number) => n.toFixed(2);
const line = (a: Vec, b: Vec, cls = 'bond') =>
  `<line class="${cls}" x1="${f(a.x)}" y1="${f(a.y)}" x2="${f(b.x)}" y2="${f(b.y)}"/>`;

/** Carbon is drawn implicitly unless it is isolated, charged or abbreviated. */
export function isLabeled(mol: Molecule, atom: Atom): boolean {
  return atom.element !== 'C' || atom.charge !== 0 || !!atom.label || mol.bondsOf(atom.id).length === 0;
}

type Layouts = Map<number, LabelLayout>;

/** Endpoints of a bond, shortened where they enter a text label. */
function bondEnds(mol: Molecule, b: Bond, layouts: Layouts): [Vec, Vec] {
  const a1 = mol.atoms.get(b.a1)!;
  const a2 = mol.atoms.get(b.a2)!;
  const d = normalize(sub(a2, a1));
  const l1 = layouts.get(a1.id);
  const l2 = layouts.get(a2.id);
  const p1 = l1 ? add(a1, scale(d, labelExit(l1, d))) : { x: a1.x, y: a1.y };
  const p2 = l2 ? sub(a2, scale(d, labelExit(l2, scale(d, -1)))) : { x: a2.x, y: a2.y };
  return [p1, p2];
}

/**
 * Which side the second line of a double bond goes on: +1/-1 along the
 * bond normal, or 0 for a centred double bond.
 */
function doubleBondSide(mol: Molecule, b: Bond, n: Vec): number {
  const a1 = mol.atoms.get(b.a1)!;
  const a2 = mol.atoms.get(b.a2)!;
  const mid = scale(add(a1, a2), 0.5);
  const others1 = mol.neighbors(a1.id).filter((x) => x.id !== a2.id);
  const others2 = mol.neighbors(a2.id).filter((x) => x.id !== a1.id);
  // Terminal end on a branching atom (e.g. ketone C=O): centred, like ChemDraw.
  if ((others1.length === 0 && others2.length >= 2) || (others2.length === 0 && others1.length >= 2)) return 0;
  // In a ring: always offset toward the ring centre.
  const ring = smallestRingThrough(mol, b);
  if (ring) {
    const c = scale(ring.reduce((s, id) => add(s, mol.atoms.get(id)!), { x: 0, y: 0 }), 1 / ring.length);
    const d = dot(sub(c, mid), n);
    if (Math.abs(d) > 1e-6) return Math.sign(d);
  }
  let side = 0;
  for (const o of [...others1, ...others2]) side += Math.sign(dot(sub(o, mid), n));
  if (side !== 0) return Math.sign(side);
  // Tie (e.g. trans chain): offset toward the first neighbour so inner chain
  // bonds join the main line cleanly. Only isolated C=C stays centred.
  const first = others1[0] ?? others2[0];
  return first ? Math.sign(dot(sub(first, mid), n)) || 1 : 0;
}

function renderBond(mol: Molecule, b: Bond, layouts: Layouts): string {
  const [p1, p2] = bondEnds(mol, b, layouts);
  const n = perp(sub(p2, p1));

  if (b.stereo === 'wedge') {
    const w1 = add(p2, scale(n, WEDGE_HALF));
    const w2 = sub(p2, scale(n, WEDGE_HALF));
    return `<polygon class="wedge" points="${f(p1.x)},${f(p1.y)} ${f(w1.x)},${f(w1.y)} ${f(w2.x)},${f(w2.y)}"/>`;
  }
  if (b.stereo === 'hash') {
    const steps = Math.max(4, Math.round(dist(p1, p2) / 5));
    let s = '';
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const c = add(p1, scale(sub(p2, p1), t));
      const h = 0.5 + (WEDGE_HALF - 0.5) * t;
      s += line(add(c, scale(n, h)), sub(c, scale(n, h)), 'hash');
    }
    return s;
  }

  if (b.order === 1) return line(p1, p2);
  if (b.order === 3) {
    const o = scale(n, DOUBLE_OFFSET * 0.8);
    return line(p1, p2) + line(add(p1, o), add(p2, o)) + line(sub(p1, o), sub(p2, o));
  }

  // Double bond
  const side = doubleBondSide(mol, b, n);
  if (side === 0) {
    const o = scale(n, DOUBLE_OFFSET / 2);
    return line(add(p1, o), add(p2, o)) + line(sub(p1, o), sub(p2, o));
  }
  const o = scale(n, DOUBLE_OFFSET * side);
  const shrink = scale(sub(p2, p1), 0.12);
  return line(p1, p2) + line(add(add(p1, o), shrink), sub(add(p2, o), shrink));
}

const HEAD_LEN = 11;
const HEAD_HALF = 4.5;
const escXml = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** SVG for a reaction arrow (filled head) or an equilibrium arrow (two half-heads). */
export function arrowSvg(r: Omit<Arrow, 'id'>, cls = 'arrow'): string {
  const a = { x: r.x1, y: r.y1 };
  const b = { x: r.x2, y: r.y2 };
  if (dist(a, b) < 1) return '';
  const d = normalize(sub(b, a));
  const n = perp(d);
  const pt = (p: Vec) => `${f(p.x)},${f(p.y)}`;
  if (r.kind === 'equilibrium') {
    const o = scale(n, 3);
    const [a1, b1] = [sub(a, o), sub(b, o)]; // upper line →
    const [a2, b2] = [add(a, o), add(b, o)]; // lower line ←
    const barb1 = sub(sub(b1, scale(d, HEAD_LEN)), scale(n, HEAD_HALF));
    const barb2 = add(add(a2, scale(d, HEAD_LEN)), scale(n, HEAD_HALF));
    return (
      `<g class="${cls}">` +
      line(a1, b1, 'shaft') + `<polyline class="barb" points="${pt(barb1)} ${pt(b1)}"/>` +
      line(b2, a2, 'shaft') + `<polyline class="barb" points="${pt(barb2)} ${pt(a2)}"/>` +
      '</g>'
    );
  }
  const base = sub(b, scale(d, HEAD_LEN));
  const head = `<polygon class="head" points="${pt(b)} ${pt(add(base, scale(n, HEAD_HALF)))} ${pt(sub(base, scale(n, HEAD_HALF)))}"/>`;
  return `<g class="${cls}">${line(a, base, 'shaft')}${head}</g>`;
}

/** Bounding box of a text note (model units). */
export function textBox(t: TextNote): { x: number; y: number; w: number; h: number } {
  return { x: t.x, y: t.y - 9, w: Math.max(8, textWidth(t.text, 'main')), h: 18 };
}

function itemHighlight(mol: Molecule, id: number, cls: string): string {
  const r = mol.arrows.get(id);
  if (r) return line({ x: r.x1, y: r.y1 }, { x: r.x2, y: r.y2 }, cls.replace('atom', 'bond'));
  const t = mol.texts.get(id);
  if (t) {
    const b = textBox(t);
    return `<rect class="${cls}" x="${f(b.x - 3)}" y="${f(b.y - 2)}" width="${f(b.w + 6)}" height="${f(b.h + 4)}" rx="3"/>`;
  }
  return '';
}

export function renderMolecule(mol: Molecule, state: RenderState = {}): string {
  const out: string[] = [];

  // Selection and hover highlights go underneath the structure.
  const sel = state.selection;
  if (sel && sel.size) {
    for (const b of mol.bonds.values()) {
      if (sel.has(b.a1) && sel.has(b.a2)) out.push(line(mol.atoms.get(b.a1)!, mol.atoms.get(b.a2)!, 'sel-bond'));
    }
    for (const id of sel) {
      const a = mol.atoms.get(id);
      if (a) out.push(`<circle class="sel-atom" cx="${f(a.x)}" cy="${f(a.y)}" r="6"/>`);
      else out.push(itemHighlight(mol, id, 'sel-atom'));
    }
  }
  const hv = state.hoverStyle === 'erase' ? ' erase' : '';
  if (state.hoverBond !== undefined) {
    const b = mol.bonds.get(state.hoverBond);
    if (b) out.push(line(mol.atoms.get(b.a1)!, mol.atoms.get(b.a2)!, `hover-bond${hv}`));
  }
  if (state.hoverAtom !== undefined) {
    const a = mol.atoms.get(state.hoverAtom);
    if (a) out.push(`<circle class="hover-atom${hv}" cx="${f(a.x)}" cy="${f(a.y)}" r="8"/>`);
  }

  if (state.hoverItem !== undefined) out.push(itemHighlight(mol, state.hoverItem, `hover-atom${hv}`));

  for (const r of mol.arrows.values()) out.push(arrowSvg(r));
  for (const t of mol.texts.values()) out.push(`<text class="note" x="${f(t.x)}" y="${f(t.y)}">${escXml(t.text)}</text>`);
  if (state.arrowPreview) out.push(arrowSvg(state.arrowPreview, 'arrow preview-arrow'));

  const layouts: Layouts = new Map();
  for (const a of mol.atoms.values()) if (isLabeled(mol, a)) layouts.set(a.id, layoutLabel(mol, a));

  for (const b of mol.bonds.values()) out.push(renderBond(mol, b, layouts));

  for (const a of mol.atoms.values()) {
    const error = state.showErrors !== false && hasValenceError(mol, a.id);
    const layout = layouts.get(a.id);
    // Labeled atoms turn red; bare carbons get a red ring.
    if (layout) out.push(labelSvg(layout, a.x, a.y, error));
    else if (error) out.push(`<circle class="valence-error" cx="${f(a.x)}" cy="${f(a.y)}" r="10"/>`);
  }

  if (state.preview) {
    out.push(line(state.preview.from, state.preview.to, 'preview'));
    out.push(`<circle class="preview-end" cx="${f(state.preview.to.x)}" cy="${f(state.preview.to.y)}" r="3"/>`);
  }

  if (state.ghostRing) {
    const pts = state.ghostRing.map((p) => `${f(p.x)},${f(p.y)}`).join(' ');
    out.push(`<polygon class="ghost-ring" points="${pts}"/>`);
  }
  if (state.rubber) {
    const { a, b } = state.rubber;
    out.push(
      `<rect class="rubber" x="${f(Math.min(a.x, b.x))}" y="${f(Math.min(a.y, b.y))}" width="${f(Math.abs(a.x - b.x))}" height="${f(Math.abs(a.y - b.y))}"/>`,
    );
  }
  if (state.lasso && state.lasso.length > 1) {
    const pts = state.lasso.map((p) => `${f(p.x)},${f(p.y)}`).join(' ');
    out.push(`<polygon class="lasso" points="${pts}"/>`);
  }
  if (state.selectionFrame) {
    const s = state.selectionFrame;
    const pad = 8 * s.px;
    const [x0, y0, x1, y1] = [s.x0 - pad, s.y0 - pad, s.x1 + pad, s.y1 + pad];
    const cx = (x0 + x1) / 2;
    out.push(`<rect class="sel-frame" x="${f(x0)}" y="${f(y0)}" width="${f(x1 - x0)}" height="${f(y1 - y0)}"/>`);
    out.push(`<line class="sel-frame" x1="${f(cx)}" y1="${f(y0)}" x2="${f(s.handle.x)}" y2="${f(s.handle.y)}"/>`);
    out.push(
      `<circle class="rotate-handle${s.hot ? ' hot' : ''}" cx="${f(s.handle.x)}" cy="${f(s.handle.y)}" r="${f(6 * s.px)}"><title>드래그하여 회전 (Shift: 자유 회전)</title></circle>`,
    );
    out.push(
      `<path class="rotate-glyph" d="M ${f(s.handle.x - 3 * s.px)} ${f(s.handle.y - 1 * s.px)} A ${f(3 * s.px)} ${f(3 * s.px)} 0 1 1 ${f(s.handle.x)} ${f(s.handle.y + 3 * s.px)}"/>`,
    );
    if (s.pivot) {
      const { x, y } = s.pivot;
      const r = 5 * s.px;
      out.push(
        `<g class="rotate-pivot"><circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}"/><line x1="${f(x - 2 * r)}" y1="${f(y)}" x2="${f(x + 2 * r)}" y2="${f(y)}"/><line x1="${f(x)}" y1="${f(y - 2 * r)}" x2="${f(x)}" y2="${f(y + 2 * r)}"/></g>`,
      );
    }
    if (s.angleText) {
      out.push(
        `<text class="rotate-angle" x="${f(s.handle.x + 10 * s.px)}" y="${f(s.handle.y - 8 * s.px)}" font-size="${f(12 * s.px)}">${s.angleText}</text>`,
      );
    }
  }

  return out.join('');
}

/**
 * Atoms of the smallest ring (≤ 8 atoms) containing bond b, found by BFS
 * from a1 to a2 without using b itself. Undefined if b is not in a ring.
 */
export function smallestRingThrough(mol: Molecule, b: Bond, maxSize = 8): number[] | undefined {
  const prev = new Map<number, number>([[b.a1, -1]]);
  let frontier = [b.a1];
  for (let depth = 1; depth < maxSize && frontier.length; depth++) {
    const next: number[] = [];
    for (const id of frontier) {
      for (const nb of mol.neighbors(id)) {
        if (id === b.a1 && nb.id === b.a2) continue; // skip the bond itself
        if (prev.has(nb.id)) continue;
        prev.set(nb.id, id);
        if (nb.id === b.a2) {
          const path = [b.a2];
          for (let cur = id; cur !== -1; cur = prev.get(cur)!) path.push(cur);
          return path;
        }
        next.push(nb.id);
      }
    }
    frontier = next;
  }
  return undefined;
}
