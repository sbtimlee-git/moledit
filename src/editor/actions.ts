/**
 * Pure drawing operations on a Molecule. The editor UI maps mouse gestures
 * onto these, which keeps the chemistry-editing logic unit-testable.
 */
import type { Arrow, Atom, Bond, BondOrder, BondStereo, Molecule, MoleculeJSON } from '../model/molecule';
import { BOND_LEN, add, angleOf, dist, distToSegment, fromAngle, sub, wrapAngle } from '../geometry';
import type { Vec } from '../geometry';
import { resolveLabel } from '../chem/abbreviations';

export type BondTool = 'single' | 'double' | 'triple' | 'wedge' | 'hash';

/** Endpoints closer than this to an existing atom snap onto it. */
export const MERGE_RADIUS = BOND_LEN * 0.4;
/** Default direction of the first bond: up-right (-30°). */
export const DEFAULT_ANGLE = -Math.PI / 6;

export function toolOrder(tool: BondTool): BondOrder {
  return tool === 'double' ? 2 : tool === 'triple' ? 3 : 1;
}

export function toolStereo(tool: BondTool): BondStereo {
  return tool === 'wedge' || tool === 'hash' ? tool : 'none';
}

export function findAtomNear(mol: Molecule, p: Vec, radius: number, excludeId?: number): Atom | undefined {
  let best: Atom | undefined;
  let bestD = radius;
  for (const a of mol.atoms.values()) {
    if (a.id === excludeId) continue;
    const d = dist(a, p);
    if (d <= bestD) {
      best = a;
      bestD = d;
    }
  }
  return best;
}

export function findBondNear(mol: Molecule, p: Vec, radius: number): Bond | undefined {
  let best: Bond | undefined;
  let bestD = radius;
  for (const b of mol.bonds.values()) {
    const d = distToSegment(p, mol.atoms.get(b.a1)!, mol.atoms.get(b.a2)!);
    if (d <= bestD) {
      best = b;
      bestD = d;
    }
  }
  return best;
}

/**
 * Best direction for a new bond from an atom (ChemDraw-like):
 *  - no neighbours  → default angle
 *  - one neighbour  → ±120°, chosen to continue a zig-zag and avoid crowding
 *  - otherwise      → bisector of the largest free angular gap
 */
export function autoBondAngle(mol: Molecule, atomId: number, newOrder: BondOrder = 1): number {
  const atom = mol.atoms.get(atomId)!;
  const nbrs = mol.neighbors(atomId);
  if (nbrs.length === 0) return DEFAULT_ANGLE;

  const angles = nbrs.map((n) => wrapAngle(angleOf(sub(n, atom))));
  if (nbrs.length === 1) {
    const t = angles[0];
    // sp centre (triple bond, or cumulated C=C=C): continue in a straight line.
    const existing = mol.bondsOf(atomId)[0]?.order ?? 1;
    if (existing === 3 || newOrder === 3 || (existing === 2 && newOrder === 2)) {
      const straight = t + Math.PI;
      const end = add(atom, fromAngle(straight));
      if (!findAtomNear(mol, end, MERGE_RADIUS, atomId)) return straight;
    }
    const cands = [t + (2 * Math.PI) / 3, t - (2 * Math.PI) / 3];
    const clearance = (a: number) => {
      const end = add(atom, fromAngle(a));
      let min = Infinity;
      for (const o of mol.atoms.values()) if (o.id !== atomId) min = Math.min(min, dist(o, end));
      return min;
    };
    // Zig-zag: the new bond should point to the same vertical side as the neighbour.
    const zig = (a: number) => (Math.sign(Math.sin(a)) === Math.sign(Math.sin(t)) ? 1 : 0);
    const score = (a: number) => (clearance(a) < MERGE_RADIUS ? -10 : 0) + zig(a);
    return score(cands[1]) > score(cands[0]) ? cands[1] : cands[0];
  }

  angles.sort((a, b) => a - b);
  let bestGap = -1;
  let bestAngle = DEFAULT_ANGLE;
  for (let i = 0; i < angles.length; i++) {
    const a = angles[i];
    const next = i + 1 < angles.length ? angles[i + 1] : angles[0] + 2 * Math.PI;
    if (next - a > bestGap) {
      bestGap = next - a;
      bestAngle = a + (next - a) / 2;
    }
  }
  return bestAngle;
}

/**
 * Draw a bond from an existing atom to point `to`. If `to` is near another
 * atom, the bond connects to it; otherwise a new carbon is created.
 * Returns undefined if the bond already exists. New atom is always `a2`.
 */
export function drawBond(mol: Molecule, fromId: number, to: Vec, tool: BondTool): Bond | undefined {
  const target = findAtomNear(mol, to, MERGE_RADIUS, fromId);
  if (target && mol.findBond(fromId, target.id)) return undefined;
  const end = target ?? mol.addAtom('C', to.x, to.y);
  return mol.addBond(fromId, end.id, toolOrder(tool), toolStereo(tool));
}

/** Click on an atom: grow a bond in the automatic direction. */
export function addBondFromAtom(mol: Molecule, atomId: number, tool: BondTool, angle?: number): Bond | undefined {
  const atom = mol.atoms.get(atomId)!;
  const a = angle ?? autoBondAngle(mol, atomId, toolOrder(tool));
  return drawBond(mol, atomId, add(atom, fromAngle(a)), tool);
}

/**
 * After a bond became triple, make its ends linear: a terminal atom hanging
 * off either end is moved onto the straight continuation of the bond.
 */
export function straightenTriple(mol: Molecule, bondId: number): void {
  const b = mol.bonds.get(bondId);
  if (!b || b.order !== 3) return;
  for (const [endId, otherId] of [[b.a1, b.a2], [b.a2, b.a1]]) {
    const end = mol.atoms.get(endId)!;
    const other = mol.atoms.get(otherId)!;
    const subs = mol.neighbors(endId).filter((n) => n.id !== otherId);
    if (subs.length !== 1) continue;
    const s = subs[0];
    if (mol.bondsOf(s.id).length !== 1) continue; // only move terminal atoms
    const target = add(end, fromAngle(angleOf(sub(end, other)), dist(end, s)));
    if (findAtomNear(mol, target, MERGE_RADIUS, s.id)) continue;
    s.x = target.x;
    s.y = target.y;
  }
}

/** Click/drag on empty canvas: start a new fragment with one bond. */
export function startChain(mol: Molecule, p: Vec, tool: BondTool, angle = DEFAULT_ANGLE): Bond {
  const start = findAtomNear(mol, p, MERGE_RADIUS) ?? mol.addAtom('C', p.x, p.y);
  return addBondFromAtom(mol, start.id, tool, angle)!;
}

/** Click on an existing bond with a bond tool. */
export function applyToolToBond(mol: Molecule, bondId: number, tool: BondTool): void {
  const b = mol.bonds.get(bondId);
  if (!b) return;
  applyToolToBondInner(b, tool);
  if (b.order === 3) straightenTriple(mol, bondId);
}

function applyToolToBondInner(b: Bond, tool: BondTool): void {
  switch (tool) {
    case 'single':
      if (b.stereo !== 'none') {
        b.stereo = 'none';
        b.order = 1;
      } else {
        b.order = b.order === 3 ? 1 : ((b.order + 1) as BondOrder);
      }
      break;
    case 'double':
    case 'triple':
      b.order = toolOrder(tool);
      b.stereo = 'none';
      break;
    case 'wedge':
    case 'hash':
      if (b.stereo === tool) {
        // Same stereo again: flip which end is the narrow one.
        [b.a1, b.a2] = [b.a2, b.a1];
      } else {
        b.order = 1;
        b.stereo = tool;
      }
      break;
  }
}

/** Remove atoms that are left as bare, unlabeled carbons with no bonds. */
function pruneIsolated(mol: Molecule, ids: number[]): void {
  for (const id of ids) {
    const a = mol.atoms.get(id);
    if (a && a.element === 'C' && !a.label && a.charge === 0 && mol.bondsOf(id).length === 0) mol.removeAtom(id);
  }
}

export function eraseBond(mol: Molecule, bondId: number): void {
  const b = mol.bonds.get(bondId);
  if (!b) return;
  mol.removeBond(bondId);
  pruneIsolated(mol, [b.a1, b.a2]);
}

export function eraseAtom(mol: Molecule, atomId: number): void {
  const nbrs = mol.neighbors(atomId).map((a) => a.id);
  mol.removeAtom(atomId);
  pruneIsolated(mol, nbrs);
}

// ---------- atoms & labels ----------

/** Set a plain element (clears any abbreviation label). */
export function setAtomElement(mol: Molecule, atomId: number, element: string): void {
  const a = mol.atoms.get(atomId);
  if (!a) return;
  a.element = element;
  delete a.label;
}

/**
 * Apply typed label text to an atom (element, 'NH2', 'O-', 'OMe', …).
 * Returns false if the text was not understood (atom unchanged).
 */
export function applyLabel(mol: Molecule, atomId: number, text: string): boolean {
  const a = mol.atoms.get(atomId);
  const r = resolveLabel(text);
  if (!a || !r) return false;
  a.element = r.element;
  a.charge = r.charge;
  if (r.label) a.label = r.label;
  else delete a.label;
  return true;
}

/** Create a standalone atom/label at p (e.g. typing 'Na+' on empty canvas). */
export function placeLabel(mol: Molecule, p: Vec, text: string): Atom | undefined {
  if (!resolveLabel(text)) return undefined;
  const a = mol.addAtom('C', p.x, p.y);
  applyLabel(mol, a.id, text);
  return a;
}

export function changeCharge(mol: Molecule, atomId: number, delta: number): void {
  const a = mol.atoms.get(atomId);
  if (!a || a.label) return;
  a.charge += delta;
}

// ---------- selection ----------

/** Atoms, arrows (midpoint) and texts (anchor) inside the rectangle. */
export function atomsInRect(mol: Molecule, a: Vec, b: Vec): number[] {
  const [x0, x1] = [Math.min(a.x, b.x), Math.max(a.x, b.x)];
  const [y0, y1] = [Math.min(a.y, b.y), Math.max(a.y, b.y)];
  const inside = (p: Vec) => p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1;
  return [
    ...[...mol.atoms.values()].filter(inside),
    ...[...mol.arrows.values()].filter((r) => inside({ x: (r.x1 + r.x2) / 2, y: (r.y1 + r.y2) / 2 })),
    ...[...mol.texts.values()].filter(inside),
  ].map((p) => p.id);
}

/** Toggle each id in a selection set (already selected → deselected, otherwise added). */
export function toggleSelection(selection: Set<number>, ids: Iterable<number>): void {
  for (const id of ids) {
    if (selection.has(id)) selection.delete(id);
    else selection.add(id);
  }
}

/** Points of the given items (atoms, both arrow ends, text anchors). */
function itemPoints(mol: Molecule, ids: Iterable<number>): Vec[] {
  const pts: Vec[] = [];
  for (const id of ids) {
    const a = mol.atoms.get(id) ?? mol.texts.get(id);
    if (a) pts.push({ x: a.x, y: a.y });
    const r = mol.arrows.get(id);
    if (r) pts.push({ x: r.x1, y: r.y1 }, { x: r.x2, y: r.y2 });
  }
  return pts;
}

/** Apply a point mapping to every coordinate of the given items. */
export function transformItems(mol: Molecule, ids: Iterable<number>, f: (p: Vec) => Vec): void {
  for (const id of ids) {
    const a = mol.atoms.get(id) ?? mol.texts.get(id);
    if (a) Object.assign(a, f({ x: a.x, y: a.y }));
    const r = mol.arrows.get(id);
    if (r) {
      const p1 = f({ x: r.x1, y: r.y1 });
      const p2 = f({ x: r.x2, y: r.y2 });
      Object.assign(r, { x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y });
    }
  }
}

export function moveAtoms(mol: Molecule, ids: Iterable<number>, d: Vec): void {
  transformItems(mol, ids, (p) => ({ x: p.x + d.x, y: p.y + d.y }));
}

/** Delete a set of atoms (and their bonds); neighbours left as bare isolated carbons go too. */
export function eraseAtoms(mol: Molecule, ids: Iterable<number>): void {
  for (const id of [...ids]) {
    if (mol.atoms.has(id)) eraseAtom(mol, id);
    else mol.removeItem(id);
  }
}

// ---------- transforms & clipboard ----------

function centroid(mol: Molecule, ids: number[]): Vec {
  const pts = itemPoints(mol, ids);
  return { x: pts.reduce((s, p) => s + p.x, 0) / pts.length, y: pts.reduce((s, p) => s + p.y, 0) / pts.length };
}

/** Rotate items about their centroid (radians, clockwise on screen). */
export function rotateAtoms(mol: Molecule, ids: number[], angle: number): void {
  if (!itemPoints(mol, ids).length) return;
  rotateAbout(mol, ids, centroid(mol, ids), angle);
}

/** Rotate items about an explicit pivot point. */
export function rotateAbout(mol: Molecule, ids: Iterable<number>, c: Vec, angle: number): void {
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  transformItems(mol, ids, (p) => {
    const [dx, dy] = [p.x - c.x, p.y - c.y];
    return { x: c.x + dx * cos - dy * sin, y: c.y + dx * sin + dy * cos };
  });
}

/**
 * Pivot for rotating a selection. If the selection is only part of a molecule,
 * it turns about where it is attached to the rest (ChemDraw-like):
 *  - all connecting bonds go to one unselected atom → that atom (bond lengths kept)
 *  - all connecting bonds start at one selected atom → that atom
 *  - otherwise → centre of the selected attachment atoms
 * A selection with no bonds to the rest turns about its own centre.
 */
export function rotationPivot(mol: Molecule, ids: Iterable<number>): Vec | undefined {
  const set = new Set(ids);
  const inside = new Set<number>();
  const outside = new Set<number>();
  for (const b of mol.bonds.values()) {
    const in1 = set.has(b.a1);
    const in2 = set.has(b.a2);
    if (in1 === in2) continue;
    inside.add(in1 ? b.a1 : b.a2);
    outside.add(in1 ? b.a2 : b.a1);
  }
  const at = (id: number) => {
    const a = mol.atoms.get(id)!;
    return { x: a.x, y: a.y };
  };
  if (outside.size === 1) return at([...outside][0]);
  if (inside.size === 1) return at([...inside][0]);
  if (inside.size > 1) {
    const pts = [...inside].map(at);
    return { x: pts.reduce((s, p) => s + p.x, 0) / pts.length, y: pts.reduce((s, p) => s + p.y, 0) / pts.length };
  }
  return selectionCenter(mol, set);
}

/** Centroid of the given items, or undefined if none have coordinates. */
export function selectionCenter(mol: Molecule, ids: Iterable<number>): Vec | undefined {
  const list = [...ids];
  return itemPoints(mol, list).length ? centroid(mol, list) : undefined;
}

/** Axis-aligned bounding box of the given items. */
export function selectionBounds(mol: Molecule, ids: Iterable<number>): { x0: number; y0: number; x1: number; y1: number } | undefined {
  const pts = itemPoints(mol, ids);
  if (!pts.length) return undefined;
  return {
    x0: Math.min(...pts.map((p) => p.x)),
    y0: Math.min(...pts.map((p) => p.y)),
    x1: Math.max(...pts.map((p) => p.x)),
    y1: Math.max(...pts.map((p) => p.y)),
  };
}

/** Even-odd point-in-polygon test. */
export function pointInPolygon(p: Vec, poly: Vec[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [a, b] = [poly[i], poly[j]];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Atoms, arrows (midpoint) and texts (anchor) inside a freehand (lasso) polygon. */
export function atomsInPolygon(mol: Molecule, poly: Vec[]): number[] {
  if (poly.length < 3) return [];
  const inside = (p: Vec) => pointInPolygon(p, poly);
  return [
    ...[...mol.atoms.values()].filter(inside),
    ...[...mol.arrows.values()].filter((r) => inside({ x: (r.x1 + r.x2) / 2, y: (r.y1 + r.y2) / 2 })),
    ...[...mol.texts.values()].filter(inside),
  ].map((p) => p.id);
}

/** Mirror items about their centroid: 'h' flips left↔right, 'v' flips top↔bottom. */
export function flipAtoms(mol: Molecule, ids: number[], axis: 'h' | 'v'): void {
  if (!itemPoints(mol, ids).length) return;
  const c = centroid(mol, ids);
  transformItems(mol, ids, (p) => (axis === 'h' ? { x: 2 * c.x - p.x, y: p.y } : { x: p.x, y: 2 * c.y - p.y }));
}

/** Snapshot of the given atoms and the bonds between them. */
export function copyFragment(mol: Molecule, ids: Iterable<number>): MoleculeJSON {
  const set = new Set(ids);
  const frag: MoleculeJSON = {
    atoms: [...set].filter((id) => mol.atoms.has(id)).map((id) => ({ ...mol.atoms.get(id)! })),
    bonds: [...mol.bonds.values()].filter((b) => set.has(b.a1) && set.has(b.a2)).map((b) => ({ ...b })),
  };
  const arrows = [...set].filter((id) => mol.arrows.has(id)).map((id) => ({ ...mol.arrows.get(id)! }));
  const texts = [...set].filter((id) => mol.texts.has(id)).map((id) => ({ ...mol.texts.get(id)! }));
  if (arrows.length) frag.arrows = arrows;
  if (texts.length) frag.texts = texts;
  return frag;
}

/** Insert a copied fragment shifted by `offset`; returns the new atom ids. */
export function pasteFragment(mol: Molecule, frag: MoleculeJSON, offset: Vec): number[] {
  const idMap = new Map<number, number>();
  for (const a of frag.atoms) {
    const { id, element, x, y, ...rest } = a;
    idMap.set(id, mol.addAtom(element, x + offset.x, y + offset.y, rest).id);
  }
  for (const b of frag.bonds) mol.addBond(idMap.get(b.a1)!, idMap.get(b.a2)!, b.order, b.stereo);
  const ids = [...idMap.values()];
  for (const r of frag.arrows ?? []) {
    ids.push(mol.addArrow(r.x1 + offset.x, r.y1 + offset.y, r.x2 + offset.x, r.y2 + offset.y, r.kind).id);
  }
  for (const t of frag.texts ?? []) ids.push(mol.addText(t.x + offset.x, t.y + offset.y, t.text).id);
  return ids;
}

/** Centre of a copied fragment (to paste it under the cursor). */
export function fragmentCenter(frag: MoleculeJSON): Vec {
  const pts: Vec[] = [
    ...frag.atoms,
    ...(frag.texts ?? []),
    ...(frag.arrows ?? []).flatMap((r) => [{ x: r.x1, y: r.y1 }, { x: r.x2, y: r.y2 }]),
  ];
  const n = pts.length || 1;
  return { x: pts.reduce((s, a) => s + a.x, 0) / n, y: pts.reduce((s, a) => s + a.y, 0) / n };
}

/** Distance from p to an arrow's shaft. */
export function findArrowNear(mol: Molecule, p: Vec, radius: number): Arrow | undefined {
  let best: Arrow | undefined;
  let bestD = radius;
  for (const r of mol.arrows.values()) {
    const d = distToSegment(p, { x: r.x1, y: r.y1 }, { x: r.x2, y: r.y2 });
    if (d <= bestD) [best, bestD] = [r, d];
  }
  return best;
}
