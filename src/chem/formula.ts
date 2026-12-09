/**
 * Molecular formula, molecular weight, exact mass and elemental analysis,
 * computed directly from the drawing (implicit H + expanded abbreviations).
 */
import type { Molecule } from '../model/molecule';
import { implicitHydrogens } from '../model/valence';
import { getAbbreviation } from './abbreviations';

/** IUPAC conventional standard atomic weights. */
export const AVERAGE_MASS: Record<string, number> = {
  H: 1.008, He: 4.0026, Li: 6.94, Be: 9.0122, B: 10.81, C: 12.011, N: 14.007, O: 15.999, F: 18.998, Ne: 20.18,
  Na: 22.99, Mg: 24.305, Al: 26.982, Si: 28.085, P: 30.974, S: 32.06, Cl: 35.45, Ar: 39.95, K: 39.098, Ca: 40.078,
  Ti: 47.867, V: 50.942, Cr: 51.996, Mn: 54.938, Fe: 55.845, Co: 58.933, Ni: 58.693, Cu: 63.546, Zn: 65.38,
  Ga: 69.723, Ge: 72.63, As: 74.922, Se: 78.971, Br: 79.904, Kr: 83.798, Rb: 85.468, Sr: 87.62, Zr: 91.224,
  Mo: 95.95, Ru: 101.07, Rh: 102.91, Pd: 106.42, Ag: 107.87, Cd: 112.41, In: 114.82, Sn: 118.71, Sb: 121.76,
  Te: 127.6, I: 126.9, Xe: 131.29, Cs: 132.91, Ba: 137.33, W: 183.84, Os: 190.23, Ir: 192.22, Pt: 195.08,
  Au: 196.97, Hg: 200.59, Tl: 204.38, Pb: 207.2, Bi: 208.98,
};

/** Mass of the most abundant isotope. */
export const MONOISOTOPIC_MASS: Record<string, number> = {
  H: 1.00782503, B: 11.0093054, C: 12, N: 14.0030740, O: 15.9949146, F: 18.9984032, Na: 22.9897693,
  Mg: 23.9850417, Al: 26.9815385, Si: 27.9769265, P: 30.9737620, S: 31.9720707, Cl: 34.9688527,
  K: 38.9637064, Ca: 39.9625909, Fe: 55.9349363, Cu: 62.9295975, Zn: 63.9291420, Ge: 73.9211778,
  As: 74.9215965, Se: 79.9165218, Br: 78.9183371, Pd: 105.903486, Ag: 106.905097, Sn: 119.902199,
  I: 126.904473, Pt: 194.964791, Li: 7.0160034,
};

export type Composition = Map<string, number>;

/** 'C6H5' → {C: 6, H: 5}. */
export function parseFormula(f: string): Composition {
  const out: Composition = new Map();
  for (const [, el, n] of f.matchAll(/([A-Z][a-z]?)(\d*)/g)) out.set(el, (out.get(el) ?? 0) + (n ? Number(n) : 1));
  return out;
}

function addTo(c: Composition, el: string, n: number): void {
  if (n) c.set(el, (c.get(el) ?? 0) + n);
}

export interface FormulaResult {
  composition: Composition;
  charge: number;
}

/** Composition of the given atoms (default: all) including implicit H and abbreviations. */
export function composition(mol: Molecule, atomIds: Iterable<number> = mol.atoms.keys()): FormulaResult {
  const comp: Composition = new Map();
  let charge = 0;
  for (const id of atomIds) {
    const a = mol.atoms.get(id);
    if (!a) continue;
    const abbr = getAbbreviation(a.label);
    if (abbr) {
      for (const [el, n] of parseFormula(abbr.formula)) addTo(comp, el, n);
      continue;
    }
    addTo(comp, a.element, 1);
    addTo(comp, 'H', implicitHydrogens(mol, id));
    charge += a.charge;
  }
  return { composition: comp, charge };
}

/** Hill order: C, H, then alphabetical; purely alphabetical when there is no carbon. */
export function hillOrder(comp: Composition): string[] {
  const els = [...comp.keys()].filter((e) => (comp.get(e) ?? 0) > 0);
  if (!comp.get('C')) return els.sort();
  return ['C', ...(comp.get('H') ? ['H'] : []), ...els.filter((e) => e !== 'C' && e !== 'H').sort()];
}

export function formulaString({ composition: comp, charge }: FormulaResult): string {
  const body = hillOrder(comp)
    .map((e) => e + (comp.get(e)! > 1 ? comp.get(e) : ''))
    .join('');
  if (!charge) return body;
  const mag = Math.abs(charge) > 1 ? Math.abs(charge) : '';
  return `${body}${mag}${charge > 0 ? '+' : '-'}`;
}

/** Missing elements make the result undefined rather than silently wrong. */
function massSum(comp: Composition, table: Record<string, number>): number | undefined {
  let m = 0;
  for (const [el, n] of comp) {
    const w = table[el];
    if (w === undefined) return undefined;
    m += w * n;
  }
  return m;
}

export const molecularWeight = (r: FormulaResult) => massSum(r.composition, AVERAGE_MASS);
/** Neutral-formula monoisotopic mass (electron mass not subtracted, like ChemDraw/RDKit). */
export const exactMass = (r: FormulaResult) => massSum(r.composition, MONOISOTOPIC_MASS);

/** Mass percent of each element, Hill order. */
export function elementalAnalysis(r: FormulaResult): { element: string; percent: number }[] | undefined {
  const mw = molecularWeight(r);
  if (!mw) return undefined;
  return hillOrder(r.composition).map((el) => ({
    element: el,
    percent: (100 * AVERAGE_MASS[el] * r.composition.get(el)!) / mw,
  }));
}

/** Connected components (atom id lists), in drawing order. */
export function fragments(mol: Molecule): number[][] {
  const seen = new Set<number>();
  const out: number[][] = [];
  for (const start of mol.atoms.keys()) {
    if (seen.has(start)) continue;
    const comp: number[] = [];
    const stack = [start];
    seen.add(start);
    while (stack.length) {
      const id = stack.pop()!;
      comp.push(id);
      for (const n of mol.neighbors(id)) {
        if (!seen.has(n.id)) {
          seen.add(n.id);
          stack.push(n.id);
        }
      }
    }
    out.push(comp);
  }
  return out;
}
