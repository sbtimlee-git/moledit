/**
 * Ring templates: geometry of where a ring goes (on empty canvas, spiro on an
 * atom, or fused onto a bond) and insertion into the molecule.
 */
import type { Molecule } from '../model/molecule';
import { implicitHydrogens } from '../model/valence';
import { BOND_LEN, add, angleOf, dist, dot, fromAngle, perp, scale, sub, wrapAngle } from '../geometry';
import type { Vec } from '../geometry';
import { MERGE_RADIUS, autoBondAngle, findAtomNear } from './actions';

export type RingTool = 'ring3' | 'ring4' | 'ring5' | 'ring6' | 'ring7' | 'ring8' | 'benzene';
export const RING_TOOLS: readonly RingTool[] = ['ring3', 'ring4', 'ring5', 'ring6', 'ring7', 'ring8', 'benzene'];

export function ringSpec(tool: RingTool): { size: number; aromatic: boolean } {
  return tool === 'benzene' ? { size: 6, aromatic: true } : { size: Number(tool.slice(4)), aromatic: false };
}

/** Where the user is pointing: an atom, a bond, or empty space. */
export type RingTarget = { atomId: number } | { bondId: number } | { point: Vec };

const circumradius = (n: number) => BOND_LEN / (2 * Math.sin(Math.PI / n));
const apothem = (n: number) => BOND_LEN / (2 * Math.tan(Math.PI / n));

function polygon(center: Vec, startAngle: number, step: number, n: number): Vec[] {
  const r = circumradius(n);
  return Array.from({ length: n }, (_, k) => add(center, fromAngle(startAngle + k * step, r)));
}

/**
 * Optional orientation from a press-and-drag gesture: `angle` is the
 * direction from the press point to the cursor; `toward` is the cursor.
 */
export type RingOrient = { angle?: number; toward?: Vec };

/** Vertex positions of a ring of size n placed at the target. */
export function ringVertices(mol: Molecule, target: RingTarget, n: number, orient: RingOrient = {}): Vec[] {
  const step = (2 * Math.PI) / n;

  if ('bondId' in target) {
    const b = mol.bonds.get(target.bondId)!;
    const a1 = mol.atoms.get(b.a1)!;
    const a2 = mol.atoms.get(b.a2)!;
    const mid = scale(add(a1, a2), 0.5);
    const nrm = perp(sub(a2, a1));
    let s: number;
    const towardSide = orient.toward ? dot(sub(orient.toward, mid), nrm) : 0;
    if (Math.abs(towardSide) > 1e-6) {
      // Dragged: put the ring on the cursor's side of the bond.
      s = Math.sign(towardSide);
    } else {
      // Put the new ring on the side with fewer existing neighbours.
      let side = 0;
      for (const [a, partner] of [[a1, a2], [a2, a1]]) {
        for (const o of mol.neighbors(a.id)) {
          if (o.id === partner.id) continue;
          const d = dot(sub(o, mid), nrm);
          if (Math.abs(d) > 1e-6) side += Math.sign(d);
        }
      }
      s = side > 0 ? -1 : 1;
    }
    const center = add(mid, scale(nrm, s * apothem(n)));
    const t1 = angleOf(sub(a1, center));
    let d = angleOf(sub(a2, center)) - t1;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    return polygon(center, t1, Math.sign(d) * step, n);
  }

  if ('atomId' in target) {
    const a = mol.atoms.get(target.atomId)!;
    const dir = orient.angle ?? spiroDirection(mol, a.id, n);
    const center = add(a, fromAngle(dir, circumradius(n)));
    return polygon(center, dir + Math.PI, step, n);
  }

  // Free-standing ring centred on the point: pointy top (hexagon), flat top for 4/8.
  // When dragged, a vertex points at the cursor.
  const start = orient.angle ?? -Math.PI / 2 + (n % 4 === 0 ? Math.PI / n : 0);
  return polygon(target.point, start, step, n);
}

/**
 * Automatic direction for a spiro ring on `atomId`: among the angular gaps
 * between existing bonds, prefer directions whose new ring vertices do not
 * collide with existing atoms (e.g. avoid pointing back inside a fused/spiro ring).
 */
function spiroDirection(mol: Molecule, atomId: number, n: number): number {
  const a = mol.atoms.get(atomId)!;
  const nbrs = mol.neighbors(atomId);
  if (nbrs.length === 0) return -Math.PI / 2;
  if (nbrs.length === 1) return autoBondAngle(mol, atomId);

  const angles = nbrs.map((o) => wrapAngle(angleOf(sub(o, a)))).sort((x, y) => x - y);
  const step = (2 * Math.PI) / n;
  const r = circumradius(n);
  const others = [...mol.atoms.values()].filter((o) => o.id !== atomId);

  let bestDir = autoBondAngle(mol, atomId);
  let bestScore = -Infinity;
  for (let i = 0; i < angles.length; i++) {
    const start = angles[i];
    const next = i + 1 < angles.length ? angles[i + 1] : angles[0] + 2 * Math.PI;
    const gap = next - start;
    const dir = start + gap / 2;
    const center = add(a, fromAngle(dir, r));
    const newVerts = polygon(center, dir + Math.PI, step, n).slice(1);
    let minD = Infinity;
    for (const v of newVerts) {
      for (const o of others) minD = Math.min(minD, dist(v, o));
    }
    const score = (minD < MERGE_RADIUS ? -1000 : 0) + Math.min(minD, BOND_LEN * 2) + gap * 10;
    if (score > bestScore) {
      bestScore = score;
      bestDir = dir;
    }
  }
  return bestDir;
}

/**
 * Insert ring atoms/bonds, reusing atoms that already sit on a vertex.
 * For aromatic rings `phase` selects which alternate bonds become double;
 * a double bond is only placed where both atoms have a free valence.
 * Returns the ring atom ids and how many double bonds were placed.
 */
function insertRing(mol: Molecule, verts: Vec[], aromatic: boolean, phase: number): { ids: number[]; doubles: number } {
  const ids = verts.map((v) => (findAtomNear(mol, v, MERGE_RADIUS) ?? mol.addAtom('C', v.x, v.y)).id);
  const n = ids.length;
  for (let i = 0; i < n; i++) {
    const a = ids[i];
    const b = ids[(i + 1) % n];
    if (!mol.findBond(a, b)) mol.addBond(a, b, 1);
  }
  let doubles = 0;
  if (aromatic) {
    for (let i = 0; i < n; i++) {
      const bond = mol.findBond(ids[i], ids[(i + 1) % n])!;
      if (bond.order === 2) doubles++;
      if (i % 2 !== phase || bond.order !== 1 || bond.stereo !== 'none') continue;
      if (implicitHydrogens(mol, bond.a1) >= 1 && implicitHydrogens(mol, bond.a2) >= 1) {
        bond.order = 2;
        doubles++;
      }
    }
  }
  return { ids, doubles };
}

/** Add a ring at the target. Benzene picks the Kekulé phase that fits best. */
export function addRing(mol: Molecule, target: RingTarget, tool: RingTool, orient: RingOrient = {}): number[] {
  const { size, aromatic } = ringSpec(tool);
  const verts = ringVertices(mol, target, size, orient);
  let phase = 0;
  if (aromatic) {
    // Try both alternations on a scratch copy; keep the one with more C=C.
    const score = (p: number) => insertRing(mol.clone(), verts, true, p).doubles;
    phase = score(1) > score(0) ? 1 : 0;
  }
  return insertRing(mol, verts, aromatic, phase).ids;
}
