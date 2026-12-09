import type { Molecule } from './molecule';
import { getAbbreviation } from '../chem/abbreviations';

/** Allowed neutral valences, lowest first. */
const VALENCES: Record<string, number[]> = {
  H: [1], B: [3], C: [4], N: [3], O: [2], F: [1],
  Si: [4], P: [3, 5], S: [2, 4, 6], Cl: [1], Br: [1], I: [1],
  Ge: [4], As: [3, 5], Se: [2, 4, 6], Te: [2, 4, 6],
};

/**
 * Valence adjusted for formal charge.
 * N+/O+ behave like C/N (valence +1); C+/C- have valence 3.
 */
function targetValences(element: string, charge: number): number[] | undefined {
  const base = VALENCES[element];
  if (!base) return undefined;
  if (charge === 0) return base;
  if (element === 'C' || element === 'B' || element === 'Si') return base.map((v) => v - Math.abs(charge));
  // Group 15/16 cations gain a bond; anions lose one. Halides etc. lose with either sign.
  const delta = ['N', 'O', 'P', 'S', 'As', 'Se'].includes(element) ? charge : -Math.abs(charge);
  return base.map((v) => v + delta).filter((v) => v >= 0);
}

/** Number of implicit hydrogens on an atom (0 for unknown elements and abbreviations). */
export function implicitHydrogens(mol: Molecule, atomId: number): number {
  const atom = mol.atoms.get(atomId);
  if (!atom || getAbbreviation(atom.label)) return 0;
  const vals = targetValences(atom.element, atom.charge);
  if (!vals) return 0;
  const used = mol.bondOrderSum(atomId);
  const v = vals.find((x) => x >= used);
  return v === undefined ? 0 : v - used;
}

/** True if the atom has more bonds than its highest allowed valence. */
export function hasValenceError(mol: Molecule, atomId: number): boolean {
  const atom = mol.atoms.get(atomId);
  if (!atom) return false;
  // Abbreviations have exactly one attachment point.
  if (getAbbreviation(atom.label)) return mol.bondOrderSum(atomId) > 1;
  const vals = targetValences(atom.element, atom.charge);
  if (!vals || vals.length === 0) return false;
  return mol.bondOrderSum(atomId) > Math.max(...vals);
}
