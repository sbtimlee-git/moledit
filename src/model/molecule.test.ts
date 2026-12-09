import { describe, expect, it } from 'vitest';
import { Molecule } from './molecule';
import { hasValenceError, implicitHydrogens } from './valence';

function ethanol() {
  const m = new Molecule();
  const c1 = m.addAtom('C', 0, 0);
  const c2 = m.addAtom('C', 1, 0.5);
  const o = m.addAtom('O', 2, 0);
  m.addBond(c1.id, c2.id);
  m.addBond(c2.id, o.id);
  return { m, c1, c2, o };
}

describe('Molecule', () => {
  it('builds ethanol', () => {
    const { m, c2 } = ethanol();
    expect(m.atomCount).toBe(3);
    expect(m.bondCount).toBe(2);
    expect(m.neighbors(c2.id).map((a) => a.element).sort()).toEqual(['C', 'O']);
  });

  it('rejects duplicate and self bonds', () => {
    const { m, c1, c2 } = ethanol();
    expect(() => m.addBond(c2.id, c1.id)).toThrow();
    expect(() => m.addBond(c1.id, c1.id)).toThrow();
  });

  it('removes attached bonds with an atom', () => {
    const { m, c2 } = ethanol();
    m.removeAtom(c2.id);
    expect(m.atomCount).toBe(2);
    expect(m.bondCount).toBe(0);
  });

  it('round-trips through JSON and keeps id counter', () => {
    const { m } = ethanol();
    const copy = Molecule.fromJSON(JSON.parse(JSON.stringify(m.toJSON())));
    expect(copy.toJSON()).toEqual(m.toJSON());
    const n = copy.addAtom('N', 0, 0);
    expect(m.atoms.has(n.id)).toBe(false);
    expect([...m.bonds.keys()]).not.toContain(n.id);
  });
});

describe('valence', () => {
  it('computes implicit H for ethanol (CH3-CH2-OH)', () => {
    const { m, c1, c2, o } = ethanol();
    expect(implicitHydrogens(m, c1.id)).toBe(3);
    expect(implicitHydrogens(m, c2.id)).toBe(2);
    expect(implicitHydrogens(m, o.id)).toBe(1);
  });

  it('handles double bonds, charges and hypervalent S', () => {
    const m = new Molecule();
    const c = m.addAtom('C', 0, 0);
    const o = m.addAtom('O', 1, 0);
    m.addBond(c.id, o.id, 2); // formaldehyde
    expect(implicitHydrogens(m, c.id)).toBe(2);
    expect(implicitHydrogens(m, o.id)).toBe(0);

    const n = m.addAtom('N', 0, 0, { charge: 1 }); // ammonium
    expect(implicitHydrogens(m, n.id)).toBe(4);

    const s = m.addAtom('S', 0, 0);
    for (let i = 0; i < 2; i++) m.addBond(s.id, m.addAtom('O', i, 1).id, 2);
    expect(implicitHydrogens(m, s.id)).toBe(0); // S(=O)(=O): valence 4
  });

  it('flags pentavalent carbon', () => {
    const m = new Molecule();
    const c = m.addAtom('C', 0, 0);
    for (let i = 0; i < 5; i++) m.addBond(c.id, m.addAtom('C', i, 1).id);
    expect(hasValenceError(m, c.id)).toBe(true);
  });
});
