/**
 * Renders a Molecule (plus editor overlays) to SVG markup.
 * Full re-render on every change is fast enough for drawing-sized molecules.
 */
import type { Atom, Bond, Molecule } from '../model/molecule';
import { hasValenceError, implicitHydrogens } from '../model/valence';
import { add, dist, dot, normalize, perp, scale, sub } from '../geometry';
import type { Vec } from '../geometry';

export interface RenderState {
  hoverAtom?: number;
  hoverBond?: number;
  /** Ghost bond shown while dragging. */
  preview?: { from: Vec; to: Vec };
}

const FONT_SIZE = 14;
const CHAR_W = FONT_SIZE * 0.62;
const LABEL_TRIM = 8;
const DOUBLE_OFFSET = 6;
const WEDGE_HALF = 3.5;

const f = (n: number) => n.toFixed(2);
const line = (a: Vec, b: Vec, cls = 'bond') =>
  `<line class="${cls}" x1="${f(a.x)}" y1="${f(a.y)}" x2="${f(b.x)}" y2="${f(b.y)}"/>`;

/** Carbon is drawn implicitly unless it is isolated, charged or abbreviated. */
export function isLabeled(mol: Molecule, atom: Atom): boolean {
  return atom.element !== 'C' || atom.charge !== 0 || !!atom.label || mol.bondsOf(atom.id).length === 0;
}

function atomLabel(mol: Molecule, atom: Atom): string {
  if (atom.label) return `<tspan>${atom.label}</tspan>`;
  const h = implicitHydrogens(mol, atom.id);
  let s = `<tspan>${atom.element}</tspan>`;
  if (h > 0) s += `<tspan>H</tspan>`;
  if (h > 1) s += `<tspan class="sub" dy="4">${h}</tspan><tspan dy="-4"></tspan>`;
  if (atom.charge !== 0) {
    const mag = Math.abs(atom.charge) > 1 ? Math.abs(atom.charge) : '';
    s += `<tspan class="sup" dy="-6">${mag}${atom.charge > 0 ? '+' : '−'}</tspan>`;
  }
  return s;
}

/** Endpoints of a bond, shortened where they meet a text label. */
function bondEnds(mol: Molecule, b: Bond): [Vec, Vec] {
  const a1 = mol.atoms.get(b.a1)!;
  const a2 = mol.atoms.get(b.a2)!;
  const d = normalize(sub(a2, a1));
  const p1 = isLabeled(mol, a1) ? add(a1, scale(d, LABEL_TRIM)) : { x: a1.x, y: a1.y };
  const p2 = isLabeled(mol, a2) ? sub(a2, scale(d, LABEL_TRIM)) : { x: a2.x, y: a2.y };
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
  let side = 0;
  for (const o of [...others1, ...others2]) side += Math.sign(dot(sub(o, mid), n));
  if (side !== 0) return Math.sign(side);
  // Tie (e.g. trans chain): offset toward the first neighbour so inner chain
  // bonds join the main line cleanly. Only isolated C=C stays centred.
  const first = others1[0] ?? others2[0];
  return first ? Math.sign(dot(sub(first, mid), n)) || 1 : 0;
}

function renderBond(mol: Molecule, b: Bond): string {
  const [p1, p2] = bondEnds(mol, b);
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

export function renderMolecule(mol: Molecule, state: RenderState = {}): string {
  const out: string[] = [];

  // Hover highlights go underneath the structure.
  if (state.hoverBond !== undefined) {
    const b = mol.bonds.get(state.hoverBond);
    if (b) out.push(line(mol.atoms.get(b.a1)!, mol.atoms.get(b.a2)!, 'hover-bond'));
  }
  if (state.hoverAtom !== undefined) {
    const a = mol.atoms.get(state.hoverAtom);
    if (a) out.push(`<circle class="hover-atom" cx="${f(a.x)}" cy="${f(a.y)}" r="8"/>`);
  }

  for (const b of mol.bonds.values()) out.push(renderBond(mol, b));

  for (const a of mol.atoms.values()) {
    if (hasValenceError(mol, a.id)) {
      out.push(`<circle class="valence-error" cx="${f(a.x)}" cy="${f(a.y)}" r="10"/>`);
    }
    if (!isLabeled(mol, a)) continue;
    // Anchor so the element symbol (not the whole "NH2" string) is centred on the atom.
    const head = a.label ?? a.element;
    const x = a.x - (head.length * CHAR_W) / 2;
    out.push(`<text class="atom-label" x="${f(x)}" y="${f(a.y)}">${atomLabel(mol, a)}</text>`);
  }

  if (state.preview) {
    out.push(line(state.preview.from, state.preview.to, 'preview'));
    out.push(`<circle class="preview-end" cx="${f(state.preview.to.x)}" cy="${f(state.preview.to.y)}" r="3"/>`);
  }

  return out.join('');
}
