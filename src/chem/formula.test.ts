import { beforeAll, describe, expect, it } from 'vitest';
import initRDKitModule from '@rdkit/rdkit';
import type { MainModule } from '@rdkit/rdkit';
import { Molecule } from '../model/molecule';
import type { BondOrder } from '../model/molecule';
import { ABBREVIATIONS } from './abbreviations';
import { AVERAGE_MASS, composition, elementalAnalysis, exactMass, formulaString, fragments, molecularWeight, parseFormula } from './formula';
import { toSmiles } from './smiles';
import { applyLabel, changeCharge } from '../editor/actions';
import { addRing } from '../editor/rings';

let RDKit: MainModule;
beforeAll(async () => {
  RDKit = await initRDKitModule();
});

/** Build a molecule from element list + [i, j, order] bonds (coordinates irrelevant here). */
function build(elements: string[], bonds: [number, number, BondOrder?][]) {
  const m = new Molecule();
  const ids = elements.map((el, i) => m.addAtom(el, i * 10, 0).id);
  for (const [a, b, o] of bonds) m.addBond(ids[a], ids[b], o ?? 1);
  return { m, ids };
}

function rdkitDescriptors(smiles: string) {
  const mol = RDKit.get_mol(smiles);
  expect(mol?.is_valid()).toBe(true);
  const d = JSON.parse(mol!.get_descriptors());
  const canon = mol!.get_smiles();
  mol!.delete();
  return { amw: d.amw as number, exactmw: d.exactmw as number, canon };
}

const canon = (smiles: string) => rdkitDescriptors(smiles).canon;

// CN1C(=O)C2=C(N=CN2C)N(C)C1=O
const caffeine = () =>
  build(
    ['C', 'N', 'C', 'O', 'C', 'C', 'N', 'C', 'N', 'C', 'N', 'C', 'C', 'O'],
    [[0, 1], [1, 2], [2, 3, 2], [2, 4], [4, 5, 2], [5, 6], [6, 7, 2], [7, 8], [8, 4], [8, 9], [5, 10], [10, 11], [10, 12], [12, 1], [12, 13, 2]],
  );

describe('formula & masses', () => {
  it('caffeine: C8H10N4O2, MW 194.19 (Phase 5 completion criterion)', () => {
    const { m } = caffeine();
    const r = composition(m);
    expect(formulaString(r)).toBe('C8H10N4O2');
    expect(molecularWeight(r)!).toBeCloseTo(194.19, 2);
    const rd = rdkitDescriptors(toSmiles(m));
    expect(molecularWeight(r)!).toBeCloseTo(rd.amw, 1);
    expect(exactMass(r)!).toBeCloseTo(rd.exactmw, 3);
    expect(rd.canon).toBe(canon('Cn1c(=O)c2c(ncn2C)n(C)c1=O'));
  });

  it('elemental analysis sums to 100 %', () => {
    const ea = elementalAnalysis(composition(caffeine().m))!;
    expect(ea.map((e) => e.element)).toEqual(['C', 'H', 'N', 'O']);
    expect(ea.reduce((s, e) => s + e.percent, 0)).toBeCloseTo(100, 6);
    expect(ea[0].percent).toBeCloseTo(49.48, 1);
  });

  it('Hill order without carbon and charges', () => {
    const m = new Molecule();
    const n = m.addAtom('N', 0, 0);
    changeCharge(m, n.id, 1);
    expect(formulaString(composition(m))).toBe('H4N+');
    const s = new Molecule();
    const so = build(['S', 'O', 'O', 'O', 'O'], [[0, 1, 2], [0, 2, 2], [0, 3], [0, 4]]);
    expect(formulaString(composition(so.m))).toBe('H2O4S'); // sulfuric acid
    expect(s.atomCount).toBe(0);
  });

  it('abbreviation group formulas agree with their SMILES (via RDKit)', () => {
    for (const a of ABBREVIATIONS.values()) {
      const groupMass = [...parseFormula(a.formula)].reduce((s, [el, n]) => s + AVERAGE_MASS[el] * n, 0);
      const withH = rdkitDescriptors(a.smiles.replace('*', '[H]')).amw;
      expect(groupMass, a.label).toBeCloseTo(withH - AVERAGE_MASS.H, 1);
    }
  });

  it('abbreviations count toward the formula: Ph–COOH = benzoic acid', () => {
    const { m, ids } = build(['C', 'C'], [[0, 1]]);
    applyLabel(m, ids[0], 'Ph');
    applyLabel(m, ids[1], 'COOH');
    expect(formulaString(composition(m))).toBe('C7H6O2');
    expect(canon(toSmiles(m))).toBe(canon('OC(=O)c1ccccc1'));
  });

  it('reports fragments separately', () => {
    const { m } = build(['C', 'C', 'O'], [[0, 1]]);
    expect(fragments(m)).toHaveLength(2);
    expect(toSmiles(m)).toBe('CC.O');
  });
});

describe('SMILES writer', () => {
  it('handles rings, fused rings and charges (checked by RDKit)', () => {
    const m = new Molecule();
    addRing(m, { point: { x: 0, y: 0 } }, 'benzene');
    addRing(m, { bondId: [...m.bonds.values()][1].id }, 'benzene');
    expect(canon(toSmiles(m))).toBe(canon('c1ccc2ccccc2c1')); // naphthalene

    const { m: nm, ids } = build(['C', 'N', 'O', 'O'], [[0, 1], [1, 2, 2], [1, 3]]);
    changeCharge(nm, ids[1], 1);
    changeCharge(nm, ids[3], -1);
    expect(canon(toSmiles(nm))).toBe(canon('C[N+](=O)[O-]')); // nitromethane
  });

  it('lone abbreviation and abbreviation pairs', () => {
    const one = new Molecule();
    applyLabel(one, one.addAtom('C', 0, 0).id, 'Ph');
    expect(canon(toSmiles(one))).toBe(canon('c1ccccc1'));

    const { m, ids } = build(['C', 'C'], [[0, 1]]);
    applyLabel(m, ids[0], 'Ph');
    applyLabel(m, ids[1], 'Ph');
    expect(canon(toSmiles(m))).toBe(canon('c1ccc(cc1)-c1ccccc1')); // biphenyl
  });
});
