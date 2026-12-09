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
  /** Formula of the group itself (without the attachment), e.g. 'C6H5'. */
  formula: string;
}

const RAW: [label: string, leftLabel: string, smiles: string, formula: string][] = [
  ['Me', 'Me', '*C', 'CH3'],
  ['Et', 'Et', '*CC', 'C2H5'],
  ['Pr', 'Pr', '*CCC', 'C3H7'],
  ['iPr', 'iPr', '*C(C)C', 'C3H7'],
  ['Bu', 'Bu', '*CCCC', 'C4H9'],
  ['tBu', 'tBu', '*C(C)(C)C', 'C4H9'],
  ['Ph', 'Ph', '*c1ccccc1', 'C6H5'],
  ['Bn', 'Bn', '*Cc1ccccc1', 'C7H7'],
  ['Bz', 'Bz', '*C(=O)c1ccccc1', 'C7H5O'],
  ['Ac', 'Ac', '*C(C)=O', 'C2H3O'],
  ['OMe', 'MeO', '*OC', 'CH3O'],
  ['OEt', 'EtO', '*OCC', 'C2H5O'],
  ['OAc', 'AcO', '*OC(C)=O', 'C2H3O2'],
  ['OPh', 'PhO', '*Oc1ccccc1', 'C6H5O'],
  ['COOH', 'HOOC', '*C(=O)O', 'CHO2'],
  ['CO2H', 'HO2C', '*C(=O)O', 'CHO2'],
  ['CO2Me', 'MeO2C', '*C(=O)OC', 'C2H3O2'],
  ['CO2Et', 'EtO2C', '*C(=O)OCC', 'C3H5O2'],
  ['CHO', 'OHC', '*C=O', 'CHO'],
  ['CN', 'NC', '*C#N', 'CN'],
  ['NO2', 'O2N', '*[N+](=O)[O-]', 'NO2'],
  ['CF3', 'F3C', '*C(F)(F)F', 'CF3'],
  ['CCl3', 'Cl3C', '*C(Cl)(Cl)Cl', 'CCl3'],
  ['NMe2', 'Me2N', '*N(C)C', 'C2H6N'],
  ['NHAc', 'AcHN', '*NC(C)=O', 'C2H4NO'],
  ['SO3H', 'HO3S', '*S(=O)(=O)O', 'HO3S'],
  ['Boc', 'Boc', '*C(=O)OC(C)(C)C', 'C5H9O2'],
  ['Cbz', 'Cbz', '*C(=O)OCc1ccccc1', 'C8H7O2'],
  ['Ts', 'Ts', '*S(=O)(=O)c1ccc(C)cc1', 'C7H7O2S'],
  ['Ms', 'Ms', '*S(C)(=O)=O', 'CH3O2S'],
  ['TMS', 'TMS', '*[Si](C)(C)C', 'C3H9Si'],
  ['TBS', 'TBS', '*[Si](C)(C)C(C)(C)C', 'C6H15Si'],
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
  RAW.map(([label, leftLabel, smiles, formula]) => [
    label,
    { label, leftLabel, smiles, formula, element: attachmentElement(smiles) },
  ]),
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
