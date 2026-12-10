import { describe, expect, it } from 'vitest';
import { Molecule } from '../model/molecule';
import { BOND_LEN, angleOf, dist, sub } from '../geometry';
import {
  addBondFromAtom,
  applyToolToBond,
  atomsInPolygon,
  pointInPolygon,
  rotateAbout,
  rotationPivot,
  selectionBounds,
  startChain,
  toggleSelection,
} from './actions';
import { addRing, ringVertices } from './rings';

const collinear = (m: Molecule, a: number, b: number, c: number) => {
  const [A, B, C] = [m.atoms.get(a)!, m.atoms.get(b)!, m.atoms.get(c)!];
  const cross = (B.x - A.x) * (C.y - B.y) - (B.y - A.y) * (C.x - B.x);
  return Math.abs(cross) < 1e-6;
};

describe('triple bonds are linear', () => {
  it('a triple bond added to a chain end continues straight', () => {
    const m = new Molecule();
    const b1 = startChain(m, { x: 0, y: 0 }, 'single');
    const b2 = addBondFromAtom(m, b1.a2, 'triple')!;
    expect(collinear(m, b1.a1, b1.a2, b2.a2)).toBe(true);
  });

  it('a bond grown off a triple-bond end continues straight', () => {
    const m = new Molecule();
    const b1 = startChain(m, { x: 0, y: 0 }, 'triple');
    const b2 = addBondFromAtom(m, b1.a2, 'single')!;
    expect(collinear(m, b1.a1, b1.a2, b2.a2)).toBe(true);
  });

  it('ordinary single bonds still zig-zag', () => {
    const m = new Molecule();
    const b1 = startChain(m, { x: 0, y: 0 }, 'single');
    const b2 = addBondFromAtom(m, b1.a2, 'single')!;
    expect(collinear(m, b1.a1, b1.a2, b2.a2)).toBe(false);
  });

  it('turning a bond triple straightens terminal neighbours', () => {
    const m = new Molecule();
    const b1 = startChain(m, { x: 0, y: 0 }, 'single');
    const b2 = addBondFromAtom(m, b1.a2, 'single')!;
    const b3 = addBondFromAtom(m, b2.a2, 'single')!;
    applyToolToBond(m, b2.id, 'triple');
    expect(m.bonds.get(b2.id)!.order).toBe(3);
    expect(collinear(m, b1.a1, b2.a1, b2.a2)).toBe(true);
    expect(collinear(m, b2.a1, b2.a2, b3.a2)).toBe(true);
    expect(dist(m.atoms.get(b1.a1)!, m.atoms.get(b1.a2)!)).toBeCloseTo(BOND_LEN);
  });
});

describe('lasso selection', () => {
  it('point in polygon', () => {
    const tri = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 10 }];
    expect(pointInPolygon({ x: 2, y: 2 }, tri)).toBe(true);
    expect(pointInPolygon({ x: 8, y: 8 }, tri)).toBe(false);
  });

  it('selects only atoms inside a freehand shape', () => {
    const m = new Molecule();
    const a = m.addAtom('C', 0, 0);
    const b = m.addAtom('C', 100, 0);
    const t = m.addText(5, 5, 'rt');
    const poly = [{ x: -20, y: -20 }, { x: 30, y: -20 }, { x: 30, y: 30 }, { x: -20, y: 30 }];
    const ids = atomsInPolygon(m, poly);
    expect(ids).toContain(a.id);
    expect(ids).toContain(t.id);
    expect(ids).not.toContain(b.id);
  });

  it('toggleSelection adds unselected ids and removes already-selected ones', () => {
    const sel = new Set<number>([1, 2, 3]);
    toggleSelection(sel, [2, 3, 4]);
    expect([...sel].sort()).toEqual([1, 4]);
  });
});

describe('rotation pivot', () => {
  it('a substituent turns about the unselected atom it hangs from', () => {
    const m = new Molecule();
    const a = m.addAtom('C', 0, 0);
    const b = m.addAtom('C', 40, 0);
    const c = m.addAtom('C', 80, 0);
    m.addBond(a.id, b.id, 1);
    m.addBond(b.id, c.id, 1);
    const p = rotationPivot(m, [b.id, c.id])!;
    expect(p).toEqual({ x: 0, y: 0 });
    rotateAbout(m, [b.id, c.id], p, Math.PI / 3);
    expect(dist(m.atoms.get(a.id)!, m.atoms.get(b.id)!)).toBeCloseTo(40);
  });

  it('a whole molecule turns about its centre', () => {
    const m = new Molecule();
    const a = m.addAtom('C', 0, 0);
    const b = m.addAtom('C', 40, 0);
    m.addBond(a.id, b.id, 1);
    expect(rotationPivot(m, [a.id, b.id])).toEqual({ x: 20, y: 0 });
  });

  it('a group joined through one selected atom turns about that atom', () => {
    const m = new Molecule();
    const hub = m.addAtom('C', 0, 0);
    const x = m.addAtom('C', 40, 0);
    const o1 = m.addAtom('C', -40, 0);
    const o2 = m.addAtom('C', 0, 40);
    m.addBond(hub.id, x.id, 1);
    m.addBond(hub.id, o1.id, 1);
    m.addBond(hub.id, o2.id, 1);
    expect(rotationPivot(m, [hub.id, x.id])).toEqual({ x: 0, y: 0 });
  });
});

describe('rotation about a pivot', () => {
  it('rotates selection 90° about its centre', () => {
    const m = new Molecule();
    const a = m.addAtom('C', -20, 0);
    const b = m.addAtom('C', 20, 0);
    rotateAbout(m, [a.id, b.id], { x: 0, y: 0 }, Math.PI / 2);
    expect(m.atoms.get(a.id)!.x).toBeCloseTo(0);
    expect(m.atoms.get(a.id)!.y).toBeCloseTo(-20);
    const box = selectionBounds(m, [a.id, b.id])!;
    expect(box.y1 - box.y0).toBeCloseTo(40);
  });
});

describe('ring orientation from a drag', () => {
  it('a free ring points a vertex at the drag angle', () => {
    const m = new Molecule();
    const verts = ringVertices(m, { point: { x: 0, y: 0 } }, 6, { angle: 0 });
    expect(verts[0].y).toBeCloseTo(0);
    expect(verts[0].x).toBeGreaterThan(0);
  });

  it('a spiro ring grows toward the drag direction', () => {
    const m = new Molecule();
    const a = m.addAtom('C', 0, 0);
    const verts = ringVertices(m, { atomId: a.id }, 6, { angle: Math.PI });
    const cx = verts.reduce((s, v) => s + v.x, 0) / 6;
    expect(cx).toBeLessThan(-BOND_LEN / 2);
  });

  it('a fused ring goes to the cursor side of the bond', () => {
    const m = new Molecule();
    const b = startChain(m, { x: 0, y: 0 }, 'single', 0);
    const below = addRing(m.clone(), { bondId: b.id }, 'ring6', { toward: { x: 20, y: 30 } });
    const above = ringVertices(m, { bondId: b.id }, 6, { toward: { x: 20, y: -30 } });
    expect(below.length).toBe(6);
    expect(Math.min(...above.map((v) => v.y))).toBeLessThan(-BOND_LEN);
    const belowVerts = ringVertices(m, { bondId: b.id }, 6, { toward: { x: 20, y: 30 } });
    expect(Math.max(...belowVerts.map((v) => v.y))).toBeGreaterThan(BOND_LEN);
    expect(angleOf(sub(belowVerts[0], belowVerts[1]))).toBeDefined();
  });
});
