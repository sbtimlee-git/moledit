import { beforeAll, describe, expect, it } from 'vitest';
import initRDKitModule from '@rdkit/rdkit';
import type { MainModule } from '@rdkit/rdkit';
import { Molecule } from '../model/molecule';
import { BOND_LEN } from '../geometry';
import { applyLabel, atomsInRect, copyFragment, eraseAtoms, flipAtoms, moveAtoms, pasteFragment, rotateAtoms } from '../editor/actions';
import { cleanUp } from './cleanup';
import { identifiers, importText, reactionSmiles } from './convert';
import { exportSvg } from './image';

let RDKit: MainModule;
beforeAll(async () => {
  RDKit = await initRDKitModule();
});

const canon = (s: string) => {
  const m = RDKit.get_mol(s)!;
  const out = m.get_smiles();
  m.delete();
  return out;
};

const lengths = (m: Molecule) =>
  [...m.bonds.values()].map((b) => Math.hypot(m.atoms.get(b.a1)!.x - m.atoms.get(b.a2)!.x, m.atoms.get(b.a1)!.y - m.atoms.get(b.a2)!.y));

/** Randomly jiggle every atom (deterministic). */
function jiggle(m: Molecule, amount = 15) {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2 * amount;
  for (const a of m.atoms.values()) {
    a.x += rnd();
    a.y += rnd();
  }
}

describe('clean-up', () => {
  it('restores uniform bond lengths and keeps chemistry incl. stereo', () => {
    for (const smi of ['CC(C)Cc1ccc(cc1)[C@@H](C)C(=O)O', 'CN1C(=O)C2=C(N=CN2C)N(C)C1=O', 'O[C@H]1[C@H](O)[C@@H](O)[C@H](O)[C@@H](CO)O1']) {
      const [m] = importText(smi, RDKit).mols;
      jiggle(m);
      expect(Math.max(...lengths(m)) - Math.min(...lengths(m))).toBeGreaterThan(5);
      const ids = [...m.atoms.keys()];
      expect(cleanUp(m, RDKit)).toBe(true);
      expect([...m.atoms.keys()]).toEqual(ids); // same atoms, same ids
      for (const l of lengths(m)) expect(l).toBeGreaterThan(BOND_LEN * 0.9);
      for (const l of lengths(m)) expect(l).toBeLessThan(BOND_LEN * 1.1);
      expect(identifiers(m, RDKit)!.smiles).toBe(canon(smi));
    }
  });

  it('keeps abbreviations and only touches the selected fragment', () => {
    const m = new Molecule();
    const a = m.addAtom('C', 0, 0);
    const b = m.addAtom('C', 30, 25); // bad geometry
    const c = m.addAtom('C', 90, 10);
    m.addBond(a.id, b.id);
    m.addBond(b.id, c.id);
    applyLabel(m, c.id, 'Ph');
    const lone = m.addAtom('O', 300, 300); // separate fragment
    expect(cleanUp(m, RDKit, [a.id])).toBe(true);
    expect(m.atoms.get(c.id)!.label).toBe('Ph');
    for (const l of lengths(m)) expect(l).toBeCloseTo(BOND_LEN, 0);
    expect(m.atoms.get(lone.id)).toMatchObject({ x: 300, y: 300 });
    expect(identifiers(m, RDKit)!.smiles).toBe(canon('CCc1ccccc1.O'));
  });
});

describe('arrows and text notes', () => {
  function reaction() {
    const m = new Molecule();
    const [r] = importText('CCO', RDKit).mols;
    const [p] = importText('CC=O', RDKit).mols;
    pasteFragment(m, r.toJSON(), { x: -150, y: 0 });
    pasteFragment(m, p.toJSON(), { x: 150, y: 0 });
    const arrow = m.addArrow(-60, 0, 60, 0);
    const note = m.addText(-40, -15, 'PCC');
    return { m, arrow, note };
  }

  it('round-trip through JSON and clone', () => {
    const { m } = reaction();
    const back = Molecule.fromJSON(JSON.parse(JSON.stringify(m.toJSON())));
    expect(back.arrows.size).toBe(1);
    expect([...back.texts.values()][0].text).toBe('PCC');
    // ids stay unique after loading
    const added = back.addText(0, 0, 'x');
    expect(back.hasItem(added.id) && !back.atoms.has(added.id)).toBe(true);
    expect(new Set(back.itemIds()).size).toBe(back.itemIds().length);
  });

  it('select / move / rotate / flip / copy / erase include annotations', () => {
    const { m, arrow, note } = reaction();
    const ids = atomsInRect(m, { x: -70, y: -30 }, { x: 70, y: 10 });
    expect(ids.sort()).toEqual([arrow.id, note.id].sort());
    moveAtoms(m, ids, { x: 10, y: 5 });
    expect(m.arrows.get(arrow.id)).toMatchObject({ x1: -50, y1: 5, x2: 70, y2: 5 });
    expect(m.texts.get(note.id)).toMatchObject({ x: -30, y: -10 });
    rotateAtoms(m, [arrow.id], Math.PI);
    const r = m.arrows.get(arrow.id)!;
    expect(r.x1).toBeCloseTo(70);
    expect(r.x2).toBeCloseTo(-50);
    flipAtoms(m, [arrow.id], 'h');
    expect(m.arrows.get(arrow.id)!.x2).toBeCloseTo(70);
    const frag = copyFragment(m, ids);
    expect(frag.arrows).toHaveLength(1);
    expect(frag.texts).toHaveLength(1);
    const pasted = pasteFragment(m, frag, { x: 0, y: 100 });
    expect(pasted).toHaveLength(2);
    expect(m.arrows.size).toBe(2);
    eraseAtoms(m, pasted);
    expect(m.arrows.size).toBe(1);
    expect(m.texts.size).toBe(1);
  });

  it('reaction SMILES: left of the arrow → reactants, right → products', () => {
    const { m } = reaction();
    expect(reactionSmiles(m, RDKit)).toBe(`${canon('CCO')}>>${canon('CC=O')}`);
    // pointing the arrow the other way swaps sides
    const r = [...m.arrows.values()][0];
    [r.x1, r.x2] = [r.x2, r.x1];
    expect(reactionSmiles(m, RDKit)).toBe(`${canon('CC=O')}>>${canon('CCO')}`);
  });

  it('exports arrows and text in the SVG', () => {
    const { m } = reaction();
    const { svg } = exportSvg(m);
    expect(svg).toContain('class="arrow"');
    expect(svg).toContain('>PCC</text>');
  });
});
