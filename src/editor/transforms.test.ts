import { describe, expect, it } from 'vitest';
import { Molecule } from '../model/molecule';
import { copyFragment, flipAtoms, pasteFragment, rotateAtoms } from './actions';

function square() {
  const m = new Molecule();
  const pts: [number, number][] = [[0, 0], [40, 0], [40, 40], [0, 40]];
  const ids = pts.map(([x, y]) => m.addAtom('C', x, y).id);
  for (let i = 0; i < 4; i++) m.addBond(ids[i], ids[(i + 1) % 4], i === 0 ? 2 : 1);
  return { m, ids };
}

describe('Phase 4 transforms', () => {
  it('rotates 90° about the centroid', () => {
    const { m, ids } = square();
    rotateAtoms(m, ids, Math.PI / 2);
    const a = m.atoms.get(ids[0])!;
    expect(a.x).toBeCloseTo(40);
    expect(a.y).toBeCloseTo(0);
  });

  it('flips horizontally and vertically', () => {
    const { m, ids } = square();
    flipAtoms(m, ids, 'h');
    expect(m.atoms.get(ids[0])!.x).toBeCloseTo(40);
    flipAtoms(m, ids, 'v');
    expect(m.atoms.get(ids[0])!.y).toBeCloseTo(40);
  });

  it('copies only internal bonds and pastes with new ids', () => {
    const { m, ids } = square();
    const frag = copyFragment(m, [ids[0], ids[1], ids[2]]);
    expect(frag.atoms).toHaveLength(3);
    expect(frag.bonds).toHaveLength(2);
    const newIds = pasteFragment(m, frag, { x: 100, y: 0 });
    expect(m.atomCount).toBe(7);
    expect(m.bondCount).toBe(6);
    expect(newIds.some((id) => ids.includes(id))).toBe(false);
    expect(m.atoms.get(newIds[0])!.x).toBe(100);
    expect(m.findBond(newIds[0], newIds[1])!.order).toBe(2);
  });
});
