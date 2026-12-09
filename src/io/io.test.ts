import { beforeAll, describe, expect, it } from 'vitest';
import initRDKitModule from '@rdkit/rdkit';
import type { MainModule } from '@rdkit/rdkit';
import { Molecule } from '../model/molecule';
import { BOND_LEN } from '../geometry';
import { applyLabel, changeCharge } from '../editor/actions';
import { parseMolfile, parsedToMolecule, splitSdf, writeMolfile, writeSdf } from './molfile';
import { arrangeInRow, detectKind, expandAbbreviations, identifiers, importText, toMolEditJSON, toMolfile } from './convert';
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

const bondLengths = (m: Molecule) =>
  [...m.bonds.values()].map((b) => {
    const a1 = m.atoms.get(b.a1)!;
    const a2 = m.atoms.get(b.a2)!;
    return Math.hypot(a1.x - a2.x, a1.y - a2.y);
  });

describe('V2000 molfile', () => {
  it('writes and reads back atoms, bonds, charges and wedges', () => {
    const m = new Molecule();
    const c = m.addAtom('C', 0, 0);
    const n = m.addAtom('N', BOND_LEN, 0);
    const o1 = m.addAtom('O', BOND_LEN * 1.5, -BOND_LEN * (Math.sqrt(3) / 2));
    const o2 = m.addAtom('O', BOND_LEN * 1.5, BOND_LEN * (Math.sqrt(3) / 2));
    m.addBond(c.id, n.id, 1, 'wedge');
    m.addBond(n.id, o1.id, 2);
    m.addBond(n.id, o2.id);
    changeCharge(m, n.id, 1);
    changeCharge(m, o2.id, -1);
    const text = writeMolfile(m, 'nitromethane');
    expect(text).toMatch(/V2000/);
    expect(text).toMatch(/M {2}CHG {2}2 {3}2 {3}1 {3}4 {2}-1/);
    const p = parseMolfile(text);
    expect(p.name).toBe('nitromethane');
    expect(p.atoms.map((a) => a.element)).toEqual(['C', 'N', 'O', 'O']);
    expect(p.atoms.map((a) => a.charge)).toEqual([0, 1, 0, -1]);
    expect(p.bonds.map((b) => [b.order, b.stereo])).toEqual([[1, 'wedge'], [2, 'none'], [1, 'none']]);
    const back = parsedToMolecule(p);
    for (const l of bondLengths(back)) expect(l).toBeCloseTo(BOND_LEN, 2);
    // y is flipped twice → same orientation as the original
    const [bc, bn, bo1] = [...back.atoms.values()];
    expect(bo1.y).toBeLessThan(bn.y);
    expect(bc.x).toBeLessThan(bn.x);
    expect(canon(text)).toBe(canon('C[N+](=O)[O-]'));
  });

  it('splits and writes SDF', () => {
    const a = RDKit.get_mol('CCO')!;
    const b = RDKit.get_mol('c1ccccc1')!;
    const sdf = writeSdf([{ molfile: a.get_molblock(), props: { name: 'ethanol' } }, { molfile: b.get_molblock() }]);
    a.delete();
    b.delete();
    expect(sdf).toContain('> <name>\nethanol');
    const blocks = splitSdf(sdf);
    expect(blocks).toHaveLength(2);
    expect(detectKind(sdf)).toBe('sdf');
    const r = importText(sdf, RDKit);
    expect(r.mols.map((m) => m.atomCount)).toEqual([3, 6]);
    // works without RDKit too (V2000, no aromatic bonds)
    expect(importText(sdf).mols).toHaveLength(2);
  });

  it('kekulizes aromatic (type 4) bonds through RDKit', () => {
    const ring = [0, 1, 2, 3, 4, 5].map((i) => [Math.cos((i * Math.PI) / 3), Math.sin((i * Math.PI) / 3)]);
    const molfile = [
      'benzene', '  test', '',
      '  6  6  0  0  0  0  0  0  0  0999 V2000',
      ...ring.map(([x, y]) => `${(x * 1.5).toFixed(4).padStart(10)}${(y * 1.5).toFixed(4).padStart(10)}    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0`),
      ...[1, 2, 3, 4, 5, 6].map((i) => `${String(i).padStart(3)}${String((i % 6) + 1).padStart(3)}  4  0`),
      'M  END', '',
    ].join('\n');
    expect(() => importText(molfile)).toThrow(/RDKit/);
    const [m] = importText(molfile, RDKit).mols;
    expect([...m.bonds.values()].filter((b) => b.order === 2)).toHaveLength(3);
  });
});

describe('round trips through RDKit', () => {
  const cases = [
    'CN1C(=O)C2=C(N=CN2C)N(C)C1=O', // caffeine
    'CC(=O)Oc1ccccc1C(=O)O', // aspirin
    'CC(C)Cc1ccc(cc1)[C@@H](C)C(=O)O', // (S)-ibuprofen
    'C[C@H](N)C(=O)O', // L-alanine
    'N[C@@H](Cc1ccccc1)C(=O)O', // L-phenylalanine
    'F/C=C/F', // E
    'F/C=C\\F', // Z
    'O[C@H]1[C@H](O)[C@@H](O)[C@H](O)[C@@H](CO)O1', // a hexose
    '[NH4+].[Cl-]',
    'c1ccc2ccccc2c1',
    'C1CC2(CC1)CCCC2', // spiro
  ];
  for (const s of cases) {
    it(`SMILES → drawing → SMILES keeps ${s}`, () => {
      const { mols, kind } = importText(s, RDKit);
      expect(kind).toBe('smiles');
      const id = identifiers(mols[0], RDKit)!;
      expect(id.smiles).toBe(canon(s));
      for (const l of bondLengths(mols[0])) expect(l).toBeGreaterThan(BOND_LEN * 0.8);
    });
  }

  it('molfile → drawing → JSON → drawing → molfile', () => {
    const [m] = importText('CC(=O)N[C@@H](C)C(=O)O', RDKit).mols;
    const json = toMolEditJSON(m);
    expect(detectKind(json)).toBe('json');
    const [m2] = importText(json).mols;
    expect(m2.toJSON()).toEqual(m.toJSON());
    expect(canon(toMolfile(m2, RDKit))).toBe(canon('CC(=O)N[C@@H](C)C(=O)O'));
  });

  it('gives InChI and InChIKey', () => {
    const [m] = importText('CN1C(=O)C2=C(N=CN2C)N(C)C1=O', RDKit).mols;
    const id = identifiers(m, RDKit)!;
    expect(id.inchi).toBe('InChI=1S/C8H10N4O2/c1-10-4-9-6-5(10)7(13)12(3)8(14)11(6)2/h4H,1-3H3');
    expect(id.inchiKey).toBe('RYYVLZVUVIJVGH-UHFFFAOYSA-N');
  });

  it('rejects nonsense', () => {
    expect(() => importText('not_a_smiles(', RDKit)).toThrow();
    expect(() => importText('CCO')).toThrow(/RDKit/);
  });
});

describe('abbreviation expansion', () => {
  it('expands groups into real atoms pointing away from the parent', () => {
    const m = new Molecule();
    const a = m.addAtom('C', 0, 0);
    const b = m.addAtom('C', BOND_LEN, 0);
    const c = m.addAtom('C', BOND_LEN * 1.5, BOND_LEN * (Math.sqrt(3) / 2));
    m.addBond(a.id, b.id);
    m.addBond(b.id, c.id);
    applyLabel(m, a.id, 'Ph');
    applyLabel(m, c.id, 'CO2Me');
    const x = expandAbbreviations(m, RDKit);
    expect([...x.atoms.values()].some((at) => at.label)).toBe(false);
    expect(x.atomCount).toBe(6 + 1 + 4);
    for (const l of bondLengths(x)) expect(l).toBeCloseTo(BOND_LEN, 1);
    // no expanded atom lands on the parent chain
    const others = [...x.atoms.values()].filter((at) => ![a.id, b.id, c.id].includes(at.id));
    for (const at of others) for (const p of [b]) expect(Math.hypot(at.x - p.x, at.y - p.y)).toBeGreaterThan(BOND_LEN * 0.9);
    expect(identifiers(m, RDKit)!.smiles).toBe(canon('c1ccccc1CC(=O)OC'));
  });

  it('a lone abbreviation becomes the parent compound', () => {
    const m = new Molecule();
    applyLabel(m, m.addAtom('C', 0, 0).id, 'Boc');
    expect(identifiers(m, RDKit)!.smiles).toBe(canon('CC(C)(C)OC=O'));
  });
});

describe('images and layout', () => {
  it('exports a cropped standalone SVG', () => {
    const [m] = importText('OC(=O)c1ccccc1', RDKit).mols;
    const { svg, width, height } = exportSvg(m);
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
    expect(svg).toContain('<style>');
    expect(svg).toContain('atom-label');
    expect(svg).not.toMatch(/sel-|hover|valence-error/);
    expect(width).toBeGreaterThan(BOND_LEN * 2);
    expect(height).toBeGreaterThan(BOND_LEN * 2);
  });

  it('arranges several molecules in a row', () => {
    const { mols } = importText('CCO\nc1ccccc1', RDKit);
    const row = Molecule.fromJSON(arrangeInRow(mols));
    expect(row.atomCount).toBe(9);
    const xs = (ids: number[]) => ids.map((i) => row.atoms.get(i)!.x);
    const ids = [...row.atoms.keys()];
    expect(Math.max(...xs(ids.slice(0, 3)))).toBeLessThan(Math.min(...xs(ids.slice(3))));
  });
});
