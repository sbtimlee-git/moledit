import { describe, expect, it } from 'vitest';
import { Molecule } from '../model/molecule';
import { hasValenceError, implicitHydrogens } from '../model/valence';
import { applyLabel, changeCharge, setAtomElement } from '../editor/actions';
import { labelExit, layoutLabel } from './labels';

const text = (m: Molecule, id: number) => layoutLabel(m, m.atoms.get(id)!).segments.map((s) => s.text).join('');

/** C–X bond with X on the given side of the carbon. */
function pair(side: 'left' | 'right') {
  const m = new Molecule();
  const c = m.addAtom('C', 0, 0);
  const x = m.addAtom('C', side === 'right' ? 40 : -40, 0);
  m.addBond(c.id, x.id);
  return { m, c, x };
}

describe('label layout', () => {
  it('puts H after the element when the bond comes from the left, before it from the right', () => {
    const r = pair('right');
    setAtomElement(r.m, r.x.id, 'N');
    expect(text(r.m, r.x.id)).toBe('NH2');
    const l = pair('left');
    setAtomElement(l.m, l.x.id, 'N');
    expect(text(l.m, l.x.id)).toBe('H2N');
  });

  it('flips abbreviations (OMe/MeO, COOH/HOOC) and keeps nicknames', () => {
    const l = pair('left');
    applyLabel(l.m, l.x.id, 'COOH');
    expect(text(l.m, l.x.id)).toBe('HOOC');
    applyLabel(l.m, l.x.id, 'OMe');
    expect(text(l.m, l.x.id)).toBe('MeO');
    applyLabel(l.m, l.x.id, 'Ph');
    expect(text(l.m, l.x.id)).toBe('Ph');
  });

  it('centres the attachment symbol on the atom', () => {
    const l = pair('left');
    applyLabel(l.m, l.x.id, 'OMe'); // drawn as 'MeO'
    const o = layoutLabel(l.m, l.m.atoms.get(l.x.id)!).segments.at(-1)!;
    expect(o.text).toBe('O');
    expect(o.dx + o.width / 2).toBeCloseTo(0);
  });

  it('shows charges and isolated-atom hydrogens', () => {
    const m = new Molecule();
    const n = m.addAtom('N', 0, 0);
    changeCharge(m, n.id, 1);
    expect(text(m, n.id)).toBe('NH4+');
    const o = m.addAtom('O', 100, 0);
    expect(text(m, o.id)).toBe('H2O');
  });

  it('bond exits the label box on the label side', () => {
    const r = pair('right');
    applyLabel(r.m, r.x.id, 'CO2Me');
    const lay = layoutLabel(r.m, r.m.atoms.get(r.x.id)!);
    expect(labelExit(lay, { x: -1, y: 0 })).toBeLessThan(10);
    expect(labelExit(lay, { x: 1, y: 0 })).toBeGreaterThan(30);
  });
});

describe('Phase 2 molecules', () => {
  it('acetic acid: CH3–C(=O)–OH', () => {
    const m = new Molecule();
    const c1 = m.addAtom('C', 0, 0);
    const c2 = m.addAtom('C', 35, -20);
    const o1 = m.addAtom('C', 35, -60);
    const o2 = m.addAtom('C', 70, 0);
    m.addBond(c1.id, c2.id);
    m.addBond(c2.id, o1.id, 2);
    m.addBond(c2.id, o2.id);
    applyLabel(m, o1.id, 'O');
    applyLabel(m, o2.id, 'OH');
    expect(text(m, o1.id)).toBe('O');
    expect(text(m, o2.id)).toBe('OH');
    expect(implicitHydrogens(m, c1.id)).toBe(3);
    expect(implicitHydrogens(m, c2.id)).toBe(0);
  });

  it('nitrobenzene / aniline abbreviations are monovalent', () => {
    const r = pair('right');
    applyLabel(r.m, r.c.id, 'Ph');
    applyLabel(r.m, r.x.id, 'NO2');
    expect(text(r.m, r.x.id)).toBe('NO2');
    expect(hasValenceError(r.m, r.x.id)).toBe(false);
    const extra = r.m.addAtom('C', 40, 40);
    r.m.addBond(r.x.id, extra.id);
    expect(hasValenceError(r.m, r.x.id)).toBe(true);
    applyLabel(r.m, r.x.id, 'NH2'); // back to a plain element: aniline-like N
    expect(r.m.atoms.get(r.x.id)!.label).toBeUndefined();
    expect(implicitHydrogens(r.m, r.x.id)).toBe(1); // N with two neighbours → NH
  });
});
