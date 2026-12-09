import { describe, expect, it } from 'vitest';
import { Molecule } from '../model/molecule';
import { renderMolecule } from './renderer';

const lines = (svg: string) => svg.match(/<line class="bond"[^>]*>/g) ?? [];

describe('renderer', () => {
  it('draws an in-chain trans double bond offset, with one line on the bond axis', () => {
    const m = new Molecule();
    const c1 = m.addAtom('C', 0, 0);
    const c2 = m.addAtom('C', 34.64, -20);
    const c3 = m.addAtom('C', 69.28, 0);
    const c4 = m.addAtom('C', 103.92, -20);
    m.addBond(c1.id, c2.id);
    m.addBond(c2.id, c3.id, 2);
    m.addBond(c3.id, c4.id);
    const svg = renderMolecule(m);
    expect(lines(svg)).toHaveLength(4);
    expect(svg).toContain('x1="34.64" y1="-20.00" x2="69.28" y2="0.00"');
  });

  it('labels heteroatoms with implicit hydrogens and leaves chain carbons bare', () => {
    const m = new Molecule();
    const c = m.addAtom('C', 0, 0);
    const n = m.addAtom('N', 40, 0);
    m.addBond(c.id, n.id);
    const svg = renderMolecule(m);
    expect(svg).toMatch(/<tspan x="[-\d.]+" y="0.00">N<\/tspan><tspan x="[-\d.]+" y="0.00">H<\/tspan><tspan class="sub" x="[-\d.]+" y="4.00">2<\/tspan>/);
    expect(svg.match(/atom-label/g)).toHaveLength(1);
  });

  it('marks valence errors', () => {
    const m = new Molecule();
    const o = m.addAtom('O', 0, 0);
    for (let i = 0; i < 3; i++) m.addBond(o.id, m.addAtom('C', i * 10, 30).id);
    expect(renderMolecule(m)).toContain('atom-label error');
  });
});

import { addRing } from '../editor/rings';
import { smallestRingThrough } from './renderer';

describe('ring double bonds', () => {
  it('stay inside the ring even with a spiro ring attached', () => {
    const m = new Molecule();
    const ids = addRing(m, { point: { x: 0, y: 0 } }, 'benzene');
    addRing(m, { atomId: ids[0] }, 'ring5');
    const svg = renderMolecule(m);
    // every inner (shortened) line of a benzene double bond lies closer to the centre than its bond
    for (const b of m.bonds.values()) {
      if (b.order !== 2) continue;
      expect(smallestRingThrough(m, b)).toHaveLength(6);
    }
    const inner = [...svg.matchAll(/<line class="bond" x1="([-\d.]+)" y1="([-\d.]+)" x2="([-\d.]+)" y2="([-\d.]+)"/g)]
      .map((r) => r.slice(1).map(Number))
      .map(([x1, y1, x2, y2]) => Math.hypot((x1 + x2) / 2, (y1 + y2) / 2));
    const apothem = 40 / (2 * Math.tan(Math.PI / 6));
    // 3 double bonds → 3 inner lines strictly inside the ring
    expect(inner.filter((d) => d < apothem - 3)).toHaveLength(3);
  });
});
