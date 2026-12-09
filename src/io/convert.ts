/**
 * Format conversion hub. Our own V2000 writer/reader does the geometry; RDKit
 * handles everything chemical (SMILES, V3000, aromatic bonds, stereo, InChI).
 */
import type { RDKitModule } from '../chem/rdkit';
import { getAbbreviation } from '../chem/abbreviations';
import { toSmiles } from '../chem/smiles';
import { BOND_LEN } from '../geometry';
import type { Vec } from '../geometry';
import { Molecule } from '../model/molecule';
import type { MoleculeJSON } from '../model/molecule';
import { parseMolfile, parsedToMolecule, splitSdf, writeMolfile } from './molfile';
import { fragments } from '../chem/formula';
import { copyFragment } from '../editor/actions';

export const JSON_FORMAT = 'moledit/1';

/** RDKit 2D coordinates of an abbreviation's SMILES (atom 0 = '*'), in model units. */
const fragCache = new Map<string, Molecule>();
function abbreviationFragment(rdkit: RDKitModule, smiles: string): Molecule {
  let frag = fragCache.get(smiles);
  if (!frag) {
    const m = rdkit.get_mol(smiles);
    if (!m) throw new Error(`RDKit이 약어 ${smiles}를 읽지 못했습니다`);
    try {
      m.set_new_coords();
      frag = parsedToMolecule(parseMolfile(m.get_molblock()));
    } finally {
      m.delete();
    }
    fragCache.set(smiles, frag);
  }
  return frag;
}

/**
 * Copy of `mol` with every abbreviation (Ph, OMe, Boc…) replaced by real atoms,
 * laid out by RDKit and rotated so the group points away from its neighbour.
 */
export function expandAbbreviations(mol: Molecule, rdkit: RDKitModule): Molecule {
  const out = mol.clone();
  for (const atom of [...out.atoms.values()]) {
    const abbr = getAbbreviation(atom.label);
    if (!abbr) continue;
    const frag = abbreviationFragment(rdkit, abbr.smiles);
    const fa = [...frag.atoms.values()]; // insertion order = SMILES order
    const star = fa[0];
    const head = fa[1];
    const nb = out.neighbors(atom.id)[0];
    const target = nb ? Math.atan2(atom.y - nb.y, atom.x - nb.x) : 0;
    const ang = target - Math.atan2(head.y - star.y, head.x - star.x);
    const len = Math.hypot(head.x - star.x, head.y - star.y) || BOND_LEN;
    const k = BOND_LEN / len;
    const [c, s] = [Math.cos(ang), Math.sin(ang)];
    const place = (p: Vec): Vec => {
      const dx = (p.x - head.x) * k;
      const dy = (p.y - head.y) * k;
      return { x: atom.x + dx * c - dy * s, y: atom.y + dx * s + dy * c };
    };
    const map = new Map<number, number>([[head.id, atom.id]]);
    atom.element = head.element;
    atom.charge = head.charge;
    delete atom.label;
    for (const a of fa.slice(2)) {
      const p = place(a);
      map.set(a.id, out.addAtom(a.element, p.x, p.y, { charge: a.charge }).id);
    }
    for (const b of frag.bonds.values()) {
      if (b.a1 === star.id || b.a2 === star.id) continue;
      out.addBond(map.get(b.a1)!, map.get(b.a2)!, b.order, b.stereo);
    }
  }
  return out;
}

/** V2000 molfile with abbreviations expanded (wedges kept, so RDKit can read stereo). */
export function toMolfile(mol: Molecule, rdkit: RDKitModule, name = ''): string {
  return writeMolfile(expandAbbreviations(mol, rdkit), name);
}

export interface Identifiers {
  smiles: string;
  inchi?: string;
  inchiKey?: string;
}

/** Canonical (stereo-aware) SMILES and InChI/InChIKey via RDKit. */
export function identifiers(mol: Molecule, rdkit: RDKitModule): Identifiers | undefined {
  if (!mol.atoms.size) return undefined;
  const m = rdkit.get_mol(toMolfile(mol, rdkit));
  if (!m) return undefined;
  try {
    if (!m.is_valid()) return undefined;
    const smiles = m.get_smiles();
    let inchi: string | undefined;
    let inchiKey: string | undefined;
    try {
      inchi = m.get_inchi() || undefined;
      inchiKey = inchi ? rdkit.get_inchikey_for_inchi(inchi) || undefined : undefined;
    } catch {
      /* InChI is optional */
    }
    return { smiles, inchi, inchiKey };
  } finally {
    m.delete();
  }
}

/** SMILES for clipboard/export: RDKit canonical when possible, else our own writer. */
export function smilesOf(mol: Molecule, rdkit?: RDKitModule): string {
  if (rdkit) {
    try {
      const id = identifiers(mol, rdkit);
      if (id) return id.smiles;
    } catch {
      /* fall back */
    }
  }
  return toSmiles(mol);
}

export function toMolEditJSON(mol: Molecule): string {
  return JSON.stringify({ format: JSON_FORMAT, ...mol.toJSON() }, null, 1);
}

export type InputKind = 'json' | 'molfile' | 'sdf' | 'smiles';

export function detectKind(text: string): InputKind {
  const t = text.trim();
  if (t.startsWith('{')) return 'json';
  if (/^\$\$\$\$/m.test(t) && /M {2}END/.test(t)) return 'sdf';
  if (/M {2}END/.test(t) || /V[23]000/.test(t)) return 'molfile';
  return 'smiles';
}

export interface ImportResult {
  mols: Molecule[];
  kind: InputKind;
}

/** Molblock → Molecule through RDKit (kekulizes aromatic bonds, reads V3000). */
function viaRDKit(rdkit: RDKitModule, input: string, needCoords: boolean): Molecule {
  const m = rdkit.get_mol(input);
  if (!m || !m.is_valid()) {
    m?.delete();
    throw new Error(needCoords ? `SMILES를 해석할 수 없습니다: ${input}` : 'RDKit이 이 Molfile을 읽지 못했습니다');
  }
  try {
    if (needCoords || !m.has_coords()) m.set_new_coords(true);
    return parsedToMolecule(parseMolfile(m.get_molblock()));
  } finally {
    m.delete();
  }
}

/**
 * Read structures from text: MolEdit JSON, molfile (V2000/V3000), SDF (every
 * record) or SMILES (one per line, or dot-separated). Coordinates come out
 * centred on the origin; the caller positions them.
 */
export function importText(text: string, rdkit?: RDKitModule): ImportResult {
  const kind = detectKind(text);
  if (kind === 'json') {
    const data = JSON.parse(text) as Partial<MoleculeJSON> & { format?: string };
    if (!Array.isArray(data.atoms) || !Array.isArray(data.bonds)) throw new Error('MolEdit JSON 형식이 아닙니다');
    return { kind, mols: [Molecule.fromJSON({ atoms: data.atoms, bonds: data.bonds })] };
  }
  if (kind === 'molfile' || kind === 'sdf') {
    const blocks = kind === 'sdf' ? splitSdf(text) : [text];
    const mols = blocks.map((b) => {
      const needsRDKit = /V3000/.test(b) || /^\s*\d+\s+\d+\s+4/m.test(b.split('\n').slice(4).join('\n'));
      if (rdkit) return viaRDKit(rdkit, b, false);
      if (needsRDKit) throw new Error('이 파일을 읽으려면 RDKit이 필요합니다 (인터넷 연결 확인)');
      return parsedToMolecule(parseMolfile(b));
    });
    if (!mols.length) throw new Error('SDF에 구조가 없습니다');
    return { kind, mols };
  }
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim().split(/\s+/)[0])
    .filter((l) => l && !l.startsWith('#'));
  if (!lines.length) throw new Error('입력이 비어 있습니다');
  if (!rdkit) throw new Error('SMILES를 읽으려면 RDKit이 필요합니다 (인터넷 연결 확인)');
  return { kind, mols: lines.map((s) => viaRDKit(rdkit, s, true)) };
}

/** Lay several molecules out left-to-right and merge them into one fragment. */
export function arrangeInRow(mols: Molecule[], gap = BOND_LEN * 2): MoleculeJSON {
  const out = new Molecule();
  let x = 0;
  for (const m of mols) {
    const atoms = [...m.atoms.values()];
    if (!atoms.length) continue;
    const minX = Math.min(...atoms.map((a) => a.x));
    const maxX = Math.max(...atoms.map((a) => a.x));
    const cy = (Math.min(...atoms.map((a) => a.y)) + Math.max(...atoms.map((a) => a.y))) / 2;
    const map = new Map<number, number>();
    for (const a of atoms) {
      map.set(a.id, out.addAtom(a.element, a.x - minX + x, a.y - cy, { charge: a.charge, ...(a.label ? { label: a.label } : {}) }).id);
    }
    for (const b of m.bonds.values()) out.addBond(map.get(b.a1)!, map.get(b.a2)!, b.order, b.stereo);
    x += maxX - minX + gap;
  }
  return out.toJSON();
}

/**
 * Reaction SMILES (reactants>>products) when the drawing has an arrow:
 * fragments behind the first arrow's midpoint are reactants, ahead are products.
 */
export function reactionSmiles(mol: Molecule, rdkit?: RDKitModule): string | undefined {
  const arrow = mol.arrows.values().next().value;
  if (!arrow) return undefined;
  const dx = arrow.x2 - arrow.x1;
  const dy = arrow.y2 - arrow.y1;
  const mx = (arrow.x1 + arrow.x2) / 2;
  const my = (arrow.y1 + arrow.y2) / 2;
  const sides: number[][] = [[], []];
  for (const frag of fragments(mol)) {
    const cx = frag.reduce((s, id) => s + mol.atoms.get(id)!.x, 0) / frag.length;
    const cy = frag.reduce((s, id) => s + mol.atoms.get(id)!.y, 0) / frag.length;
    sides[(cx - mx) * dx + (cy - my) * dy < 0 ? 0 : 1].push(...frag);
  }
  const side = (ids: number[]) => (ids.length ? smilesOf(Molecule.fromJSON(copyFragment(mol, ids)), rdkit) : '');
  return `${side(sides[0])}>>${side(sides[1])}`;
}
