/**
 * SMILES writer for the drawing (Kekulé form, no stereo yet).
 * Abbreviations are spliced in from their fragment SMILES. The result is
 * canonicalized by RDKit when it is available.
 */
import type { Atom, Molecule } from '../model/molecule';
import { implicitHydrogens } from '../model/valence';
import { getAbbreviation } from './abbreviations';
import { fragments } from './formula';

const ORGANIC = new Set(['B', 'C', 'N', 'O', 'P', 'S', 'F', 'Cl', 'Br', 'I']);
const BOND_SYMBOL = ['', '', '=', '#'];

function atomToken(mol: Molecule, a: Atom): string {
  if (ORGANIC.has(a.element) && a.charge === 0) return a.element;
  const h = implicitHydrogens(mol, a.id);
  const hs = h ? `H${h > 1 ? h : ''}` : '';
  const ch = a.charge ? (a.charge > 0 ? '+' : '-') + (Math.abs(a.charge) > 1 ? Math.abs(a.charge) : '') : '';
  return `[${a.element}${hs}${ch}]`;
}

/**
 * Fragment SMILES of an abbreviation without '*'. Its ring digits are renumbered to
 * fresh %nn labels (taken from `next`) so instances never clash with each other or
 * with the main drawing's ring numbers.
 */
function abbreviationSmiles(smiles: string, next: { n: number }): string {
  let inBracket = false;
  let out = '';
  const map = new Map<string, number>();
  for (const ch of smiles.slice(1)) {
    if (ch === '[') inBracket = true;
    if (ch === ']') inBracket = false;
    if (!inBracket && /\d/.test(ch)) {
      if (!map.has(ch)) map.set(ch, next.n++);
      out += `%${map.get(ch)}`;
    } else out += ch;
  }
  return out;
}

/** Insert text right after the first atom (and its ring digits) of a SMILES string. */
function insertAfterFirstAtom(smiles: string, text: string): string {
  const m = /^(\[[^\]]*\]|Cl|Br|[BCNOPSFI]|[bcnops])((?:%\d\d|\d)*)/.exec(smiles);
  if (!m) return smiles + text;
  return smiles.slice(0, m[0].length) + text + smiles.slice(m[0].length);
}

function fragmentSmiles(mol: Molecule, ids: number[]): string {
  // Start from a plain atom when possible so abbreviations end up as leaves.
  const root = ids.find((id) => !getAbbreviation(mol.atoms.get(id)!.label)) ?? ids[0];

  // Phase 1: DFS for tree children (in order) and ring-closure bonds.
  const children = new Map<number, number[]>();
  const closures = new Map<number, number[]>(); // atom → bond ids closing rings
  const visited = new Set<number>();
  const treeBonds = new Set<number>();
  const dfs = (id: number) => {
    visited.add(id);
    children.set(id, []);
    for (const b of mol.bondsOf(id)) {
      const nb = b.a1 === id ? b.a2 : b.a1;
      if (treeBonds.has(b.id)) continue;
      if (!visited.has(nb)) {
        treeBonds.add(b.id);
        children.get(id)!.push(nb);
        dfs(nb);
      } else if (!closures.get(id)?.includes(b.id)) {
        for (const x of [id, nb]) closures.set(x, [...(closures.get(x) ?? []), b.id]);
      }
    }
  };
  dfs(root);

  // Phase 2: emit in the same order, allocating ring numbers as they open.
  const emitted = new Set<number>();
  const ringNum = new Map<number, number>();
  const used = new Set<number>();
  const abbrRing = { n: 50 };
  const emit = (id: number, viaOrder: number): string => {
    emitted.add(id);
    const a = mol.atoms.get(id)!;
    let rings = '';
    for (const bid of closures.get(id) ?? []) {
      const b = mol.bonds.get(bid)!;
      const other = b.a1 === id ? b.a2 : b.a1;
      if (!emitted.has(other)) {
        let n = 1;
        while (used.has(n)) n++;
        used.add(n);
        ringNum.set(bid, n);
        rings += BOND_SYMBOL[b.order] + (n > 9 ? `%${n}` : n);
      } else {
        const n = ringNum.get(bid)!;
        used.delete(n);
        rings += n > 9 ? `%${n}` : String(n);
      }
    }
    const kids = children.get(id)!.map((c) => emit(c, mol.findBond(id, c)!.order));
    const prefix = BOND_SYMBOL[viaOrder];
    const abbr = getAbbreviation(a.label);
    if (abbr) {
      const frag = abbreviationSmiles(abbr.smiles, abbrRing);
      return prefix + insertAfterFirstAtom(frag, rings + kids.map((k) => `(${k})`).join(''));
    }
    const branches = kids.map((k, i) => (i < kids.length - 1 ? `(${k})` : k)).join('');
    return prefix + atomToken(mol, a) + rings + branches;
  };
  const s = emit(root, 1);
  // A lone abbreviation means the group plus H (e.g. 'Ph' alone → benzene).
  return ids.length === 1 && getAbbreviation(mol.atoms.get(root)!.label) ? `[H]${s}` : s;
}

/** Dot-separated SMILES of all fragments (non-canonical). */
export function toSmiles(mol: Molecule): string {
  return fragments(mol)
    .map((ids) => fragmentSmiles(mol, ids))
    .join('.');
}
