/**
 * Functional-group abbreviations (ChemDraw-style "nicknames").
 *
 * An abbreviated atom keeps `element` = the attachment atom and `label` = the
 * abbreviation. `smiles` (with `*` = attachment point) lets the chemistry
 * engine expand it for formula / MW calculation later.
 */
import { isElement } from './elements';

export interface Abbreviation {
  label: string;
  /** Text when the bond comes from the right, e.g. 'MeO' for OMe. */
  leftLabel: string;
  /** Element of the atom bonded to the attachment point. */
  element: string;
  smiles: string;
}

const RAW: [label: string, leftLabel: string, smiles: string][] = [
  ['Me', 'Me', '*C'],
  ['Et', 'Et', '*CC'],
  ['Pr', 'Pr', '*CCC'],
  ['iPr', 'iPr', '*C(C)C'],
  ['Bu', 'Bu', '*CCCC'],
  ['tBu', 'tBu', '*C(C)(C)C'],
  ['Ph', 'Ph', '*c1ccccc1'],
  ['Bn', 'Bn', '*Cc1ccccc1'],
  ['Bz', 'Bz', '*C(=O)c1ccccc1'],
  ['Ac', 'Ac', '*C(C)=O'],
  ['OMe', 'MeO', '*OC'],
  ['OEt', 'EtO', '*OCC'],
  ['OAc', 'AcO', '*OC(C)=O'],
  ['OPh', 'PhO', '*Oc1ccccc1'],
  ['COOH', 'HOOC', '*C(=O)O'],
  ['CO2H', 'HO2C', '*C(=O)O'],
  ['CO2Me', 'MeO2C', '*C(=O)OC'],
  ['CO2Et', 'EtO2C', '*C(=O)OCC'],
  ['CHO', 'OHC', '*C=O'],
  ['CN', 'NC', '*C#N'],
  ['NO2', 'O2N', '*[N+](=O)[O-]'],
  ['CF3', 'F3C', '*C(F)(F)F'],
  ['CCl3', 'Cl3C', '*C(Cl)(Cl)Cl'],
  ['NMe2', 'Me2N', '*N(C)C'],
  ['NHAc', 'AcHN', '*NC(C)=O'],
  ['SO3H', 'HO3S', '*S(=O)(=O)O'],
  ['Boc', 'Boc', '*C(=O)OC(C)(C)C'],
  ['Cbz', 'Cbz', '*C(=O)OCc1ccccc1'],
  ['Ts', 'Ts', '*S(=O)(=O)c1ccc(C)cc1'],
  ['Ms', 'Ms', '*S(C)(=O)=O'],
  ['TMS', 'TMS', '*[Si](C)(C)C'],
  ['TBS', 'TBS', '*[Si](C)(C)C(C)(C)C'],
];

/** First atom after the attachment point in the SMILES, e.g. '*[N+](=O)…' → 'N'. */
function attachmentElement(smiles: string): string {
  const m = /^\*\[?([A-Z][a-z]?|[cnos])/.exec(smiles);
  if (!m) throw new Error(`Bad abbreviation SMILES ${smiles}`);
  const sym = m[1];
  if (sym.length === 1) return sym.toUpperCase(); // aromatic 'c' → 'C'
  return isElement(sym) ? sym : sym[0]; // 'Cc…' is C followed by aromatic c
}

export const ABBREVIATIONS: ReadonlyMap<string, Abbreviation> = new Map(
  RAW.map(([label, leftLabel, smiles]) => [label, { label, leftLabel, smiles, element: attachmentElement(smiles) }]),
);

export function getAbbreviation(label: string | undefined): Abbreviation | undefined {
  return label === undefined ? undefined : ABBREVIATIONS.get(label);
}

export interface ResolvedLabel {
  element: string;
  label?: string;
  charge: number;
}

/**
 * Interpret text typed into an atom label box.
 *  'N', 'Cl'            → element
 *  'OH', 'NH2', 'H2N'   → element (H count is implicit)
 *  'NH4+', 'O-', 'N+2'  → element with charge
 *  'Ph', 'OMe', 'COOH'  → abbreviation
 * Returns undefined for text that cannot be understood.
 */
export function resolveLabel(input: string): ResolvedLabel | undefined {
  let text = input.trim();
  if (!text) return undefined;

  const abbr = ABBREVIATIONS.get(text) ?? [...ABBREVIATIONS.values()].find((a) => a.leftLabel === text);
  if (abbr) return { element: abbr.element, label: abbr.label, charge: 0 };

  let charge = 0;
  // '+', '++', '-', '+2' forms; or '2+' unless the digits are an H count ('NH4+').
  const cm = /(?<!H)(\d+[+-])$/.exec(text) ?? /(\++|-+|[+-]\d+)$/.exec(text);
  if (cm) {
    const s = cm[1];
    const sign = s.includes('-') ? -1 : 1;
    const digits = s.replace(/[+-]/g, '');
    charge = sign * (digits ? parseInt(digits, 10) : s.length);
    text = text.slice(0, -s.length);
  }

  const em = /^(?:H\d*)?([A-Z][a-z]?)(?:H\d*)?$/.exec(text);
  if (em && isElement(em[1])) return { element: em[1], charge };
  if (text === 'H' || /^H\d*$/.test(text)) return { element: 'H', charge };
  return undefined;
}
