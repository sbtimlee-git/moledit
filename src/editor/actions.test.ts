import { describe, expect, it } from 'vitest';
import { Molecule } from '../model/molecule';
import { implicitHydrogens } from '../model/valence';
import { BOND_LEN, dist } from '../geometry';
import { addBondFromAtom, applyToolToBond, drawBond, eraseBond, startChain } from './actions';

/** Simulates: click empty canvas, then click the last atom n-2 times. */
function chain(n: number) {
  const m = new Molecule();
  let b = startChain(m, { x: 0, y: 0 }, 'single');
  const ids = [b.a1, b.a2];
  for (let i = 2; i < n; i++) {
    b = addBondFromAtom(m, ids[ids.length - 1], 'single')!;
    ids.push(b.a2);
  }
  return { m, ids };
}

describe('drawing actions', () => {
  it('draws hexane as a zig-zag chain with standard bond lengths', () => {
    const { m, ids } = chain(6);
    expect(m.atomCount).toBe(6);
    expect(m.bondCount).toBe(5);
    const pts = ids.map((id) => m.atoms.get(id)!);
    for (let i = 1; i < pts.length; i++) {
      expect(dist(pts[i - 1], pts[i])).toBeCloseTo(BOND_LEN);
      expect(pts[i].x).toBeGreaterThan(pts[i - 1].x); // grows left→right
    }
    // y alternates up/down
    for (let i = 2; i < pts.length; i++) {
      expect(Math.sign(pts[i].y - pts[i - 1].y)).toBe(-Math.sign(pts[i - 1].y - pts[i - 2].y));
    }
  });

  it('turns butane into 2-butene by clicking the middle bond', () => {
    const { m, ids } = chain(4);
    const mid = m.findBond(ids[1], ids[2])!;
    applyToolToBond(m, mid.id, 'single');
    expect(mid.order).toBe(2);
    expect(implicitHydrogens(m, ids[1])).toBe(1);
    applyToolToBond(m, mid.id, 'single');
    expect(mid.order).toBe(3);
    applyToolToBond(m, mid.id, 'single');
    expect(mid.order).toBe(1);
  });

  it('third bond on an atom goes into the largest gap', () => {
    const { m, ids } = chain(3);
    const b = addBondFromAtom(m, ids[1], 'single')!;
    const p = m.atoms.get(b.a2)!;
    for (const id of [ids[0], ids[2]]) expect(dist(p, m.atoms.get(id)!)).toBeGreaterThan(BOND_LEN * 1.5);
  });

  it('drag onto an existing atom closes a bond instead of adding an atom', () => {
    const { m, ids } = chain(3);
    const target = m.atoms.get(ids[0])!;
    const b = drawBond(m, ids[2], { x: target.x + 3, y: target.y - 2 }, 'single');
    expect(b?.a2).toBe(ids[0]);
    expect(m.atomCount).toBe(3);
    expect(drawBond(m, ids[2], target, 'single')).toBeUndefined(); // duplicate refused
  });

  it('wedge tool sets stereo and flips direction on second click', () => {
    const { m, ids } = chain(2);
    const b = m.findBond(ids[0], ids[1])!;
    applyToolToBond(m, b.id, 'wedge');
    expect(b.stereo).toBe('wedge');
    const [a1, a2] = [b.a1, b.a2];
    applyToolToBond(m, b.id, 'wedge');
    expect([b.a1, b.a2]).toEqual([a2, a1]);
    applyToolToBond(m, b.id, 'single');
    expect(b.stereo).toBe('none');
  });

  it('new bonds carry the tool order/stereo with the start atom as a1', () => {
    const m = new Molecule();
    const b = startChain(m, { x: 0, y: 0 }, 'hash');
    expect(b.stereo).toBe('hash');
    const d = addBondFromAtom(m, b.a2, 'double')!;
    expect(d.order).toBe(2);
    expect(d.a1).toBe(b.a2);
  });

  it('erasing a bond removes carbons left isolated', () => {
    const { m, ids } = chain(3);
    eraseBond(m, m.findBond(ids[1], ids[2])!.id);
    expect(m.atomCount).toBe(2);
    expect(m.atoms.has(ids[2])).toBe(false);
  });
});
