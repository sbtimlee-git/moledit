import { describe, expect, it } from 'vitest';
import { Molecule } from '../model/molecule';
import { hasValenceError, implicitHydrogens } from '../model/valence';
import { BOND_LEN, dist } from '../geometry';
import { addRing, ringVertices } from './rings';
import { atomsInRect, eraseAtoms, moveAtoms } from './actions';

const doubles = (m: Molecule) => [...m.bonds.values()].filter((b) => b.order === 2).length;
const noErrors = (m: Molecule) => [...m.atoms.keys()].every((id) => !hasValenceError(m, id));
function noOverlaps(m: Molecule) {
  const a = [...m.atoms.values()];
  for (let i = 0; i < a.length; i++) for (let j = i + 1; j < a.length; j++) if (dist(a[i], a[j]) < BOND_LEN * 0.5) return false;
  return true;
}

describe('ring templates', () => {
  it.each([3, 4, 5, 6, 7, 8])('cyclo ring of size %i has standard bond lengths', (n) => {
    const m = new Molecule();
    addRing(m, { point: { x: 0, y: 0 } }, `ring${n}` as never);
    expect(m.atomCount).toBe(n);
    expect(m.bondCount).toBe(n);
    for (const b of m.bonds.values()) expect(dist(m.atoms.get(b.a1)!, m.atoms.get(b.a2)!)).toBeCloseTo(BOND_LEN);
  });

  it('benzene has 3 alternating double bonds and one H per carbon', () => {
    const m = new Molecule();
    const ids = addRing(m, { point: { x: 0, y: 0 } }, 'benzene');
    expect(doubles(m)).toBe(3);
    for (const id of ids) expect(implicitHydrogens(m, id)).toBe(1);
  });

  it('fusing benzene onto a benzene bond gives a valid Kekulé naphthalene', () => {
    for (const bondIndex of [0, 1, 2, 3, 4, 5]) {
      const m = new Molecule();
      addRing(m, { point: { x: 0, y: 0 } }, 'benzene');
      const bond = [...m.bonds.values()][bondIndex];
      addRing(m, { bondId: bond.id }, 'benzene');
      expect(m.atomCount).toBe(10);
      expect(m.bondCount).toBe(11);
      expect(doubles(m)).toBe(5);
      expect(noErrors(m)).toBe(true);
      expect(noOverlaps(m)).toBe(true);
    }
  });

  it('fused ring goes on the side away from existing atoms', () => {
    const m = new Molecule();
    addRing(m, { point: { x: 0, y: 0 } }, 'ring6');
    const b = [...m.bonds.values()][0];
    const verts = ringVertices(m, { bondId: b.id }, 5);
    const newOnes = verts.slice(2);
    for (const v of newOnes) expect(Math.hypot(v.x, v.y)).toBeGreaterThan(BOND_LEN);
  });

  it('spiro ring on an atom shares exactly that atom', () => {
    const m = new Molecule();
    const ids = addRing(m, { point: { x: 0, y: 0 } }, 'ring6');
    addRing(m, { atomId: ids[0] }, 'ring5');
    expect(m.atomCount).toBe(10);
    expect(m.bondCount).toBe(11);
    expect(m.bondsOf(ids[0])).toHaveLength(4);
    expect(noOverlaps(m)).toBe(true);
  });

  it('ghost ring on a spiro atom avoids pointing inside either existing ring', () => {
    const m = new Molecule();
    const ids = addRing(m, { point: { x: 0, y: 0 } }, 'ring6');
    addRing(m, { atomId: ids[0] }, 'ring6');
    const preview = ringVertices(m, { atomId: ids[0] }, 6).slice(1);
    const others = [...m.atoms.values()].filter((a) => a.id !== ids[0]);
    for (const v of preview) {
      for (const o of others) expect(dist(v, o)).toBeGreaterThan(BOND_LEN * 0.4);
    }
  });

  it('ring on a chain end includes the end atom (phenyl substituent)', () => {
    const m = new Molecule();
    const c1 = m.addAtom('C', 0, 0);
    const c2 = m.addAtom('C', BOND_LEN, 0);
    m.addBond(c1.id, c2.id);
    addRing(m, { atomId: c2.id }, 'benzene');
    expect(m.atomCount).toBe(7);
    expect(doubles(m)).toBe(3);
    expect(noErrors(m)).toBe(true);
    expect(noOverlaps(m)).toBe(true);
  });
});

describe('selection helpers', () => {
  it('selects atoms in a rectangle, moves and deletes them', () => {
    const m = new Molecule();
    const a = m.addAtom('C', 0, 0);
    const b = m.addAtom('C', 40, 0);
    const c = m.addAtom('O', 200, 0);
    m.addBond(a.id, b.id);
    const sel = atomsInRect(m, { x: 50, y: -10 }, { x: -10, y: 10 });
    expect(sel.sort()).toEqual([a.id, b.id].sort());
    moveAtoms(m, sel, { x: 5, y: 7 });
    expect([a.x, a.y, c.x]).toEqual([5, 7, 200]);
    eraseAtoms(m, sel);
    expect([...m.atoms.keys()]).toEqual([c.id]);
    expect(m.bondCount).toBe(0);
  });
});
