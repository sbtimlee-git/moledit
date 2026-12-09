/**
 * MDL Molfile (V2000) reader/writer and SDF helpers.
 *
 * Model coordinates are screen-like (y down, BOND_LEN px per bond); molfiles use
 * Ångström-like units with y up and a 1.5 bond length.
 */
import { BOND_LEN } from '../geometry';
import type { Vec } from '../geometry';
import { Molecule } from '../model/molecule';
import type { BondOrder, BondStereo } from '../model/molecule';

const MOL_BOND = 1.5;

export interface ParsedAtom {
  element: string;
  x: number;
  y: number;
  charge: number;
}
export interface ParsedBond {
  a1: number; // 0-based atom indices
  a2: number;
  order: BondOrder;
  stereo: BondStereo;
  /** True if the file said "aromatic" (type 4), which we could only read as single. */
  aromatic?: boolean;
}
export interface ParsedMol {
  name: string;
  atoms: ParsedAtom[];
  bonds: ParsedBond[];
}

const fx = (v: number) => (Math.abs(v) < 5e-5 ? 0 : v).toFixed(4).padStart(10);
const i3 = (v: number) => String(v).padStart(3);

/** V2000 molfile of a molecule without abbreviations (expand them first). */
export function writeMolfile(mol: Molecule, name = ''): string {
  const atoms = [...mol.atoms.values()];
  const index = new Map(atoms.map((a, i) => [a.id, i + 1]));
  const k = MOL_BOND / BOND_LEN;
  const cx = atoms.length ? (Math.min(...atoms.map((a) => a.x)) + Math.max(...atoms.map((a) => a.x))) / 2 : 0;
  const cy = atoms.length ? (Math.min(...atoms.map((a) => a.y)) + Math.max(...atoms.map((a) => a.y))) / 2 : 0;
  const bonds = [...mol.bonds.values()];
  const lines = [name, '  MolEdit         2D', '', `${i3(atoms.length)}${i3(bonds.length)}  0  0  0  0  0  0  0  0999 V2000`];
  for (const a of atoms) {
    const sym = a.element.padEnd(3);
    lines.push(`${fx((a.x - cx) * k)}${fx(-(a.y - cy) * k)}${fx(0)} ${sym} 0  0  0  0  0  0  0  0  0  0  0  0`);
  }
  for (const b of bonds) {
    const st = b.stereo === 'wedge' ? 1 : b.stereo === 'hash' ? 6 : 0;
    lines.push(`${i3(index.get(b.a1)!)}${i3(index.get(b.a2)!)}${i3(b.order)}${i3(st)}`);
  }
  const charged = atoms.filter((a) => a.charge);
  for (let i = 0; i < charged.length; i += 8) {
    const chunk = charged.slice(i, i + 8);
    lines.push(`M  CHG${i3(chunk.length)}` + chunk.map((a) => ` ${i3(index.get(a.id)!)} ${i3(a.charge)}`).join(''));
  }
  lines.push('M  END');
  return lines.join('\n') + '\n';
}

/** SDF record(s): molfile + optional data fields + $$$$. */
export function writeSdf(records: { molfile: string; props?: Record<string, string> }[]): string {
  return records
    .map(({ molfile, props = {} }) => {
      const data = Object.entries(props)
        .map(([k, v]) => `> <${k}>\n${v}\n\n`)
        .join('');
      return molfile.replace(/\n?$/, '\n') + data + '$$$$\n';
    })
    .join('');
}

/** Split an SDF into its molfile blocks (data fields dropped). */
export function splitSdf(text: string): string[] {
  return text
    .replace(/\r/g, '')
    .split(/^\$\$\$\$[^\n]*\n?/m)
    .map((r) => {
      const end = r.indexOf('M  END');
      return end < 0 ? '' : r.slice(0, end + 6) + '\n';
    })
    .filter((r) => r);
}

const ATOM_CHARGE: Record<number, number> = { 1: 3, 2: 2, 3: 1, 5: -1, 6: -2, 7: -3 };

/** Parse a V2000 molfile. Throws on malformed input. */
export function parseMolfile(text: string): ParsedMol {
  const lines = text.replace(/\r/g, '').split('\n');
  // Some sources drop leading blank header lines; locate the counts line.
  let c = lines.findIndex((l) => /V2000\s*$/.test(l));
  if (c < 0) {
    if (lines.some((l) => /V3000/.test(l))) throw new Error('V3000 molfile은 RDKit이 필요합니다');
    c = 3;
  }
  const counts = lines[c];
  const nAtoms = parseInt(counts.slice(0, 3));
  const nBonds = parseInt(counts.slice(3, 6));
  if (!Number.isFinite(nAtoms) || !Number.isFinite(nBonds)) throw new Error('Molfile 형식이 아닙니다');
  const atoms: ParsedAtom[] = [];
  for (let i = 0; i < nAtoms; i++) {
    const l = lines[c + 1 + i];
    if (l === undefined) throw new Error('Molfile 원자 블록이 잘렸습니다');
    const x = parseFloat(l.slice(0, 10));
    const y = parseFloat(l.slice(10, 20));
    const element = l.slice(31, 34).trim() || 'C';
    const ch = parseInt(l.slice(36, 39)) || 0;
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error(`좌표를 읽을 수 없습니다: "${l}"`);
    atoms.push({ element, x, y, charge: ATOM_CHARGE[ch] ?? 0 });
  }
  const bonds: ParsedBond[] = [];
  for (let i = 0; i < nBonds; i++) {
    const l = lines[c + 1 + nAtoms + i];
    if (l === undefined) throw new Error('Molfile 결합 블록이 잘렸습니다');
    const a1 = parseInt(l.slice(0, 3)) - 1;
    const a2 = parseInt(l.slice(3, 6)) - 1;
    const type = parseInt(l.slice(6, 9));
    const st = parseInt(l.slice(9, 12)) || 0;
    if (!atoms[a1] || !atoms[a2]) throw new Error(`잘못된 결합: "${l}"`);
    bonds.push({
      a1,
      a2,
      order: type === 2 || type === 3 ? type : 1,
      stereo: type === 1 && st === 1 ? 'wedge' : type === 1 && st === 6 ? 'hash' : 'none',
      ...(type === 4 ? { aromatic: true } : {}),
    });
  }
  // Property block: M  CHG replaces all atom-block charges.
  let sawChg = false;
  for (const l of lines.slice(c + 1 + nAtoms + nBonds)) {
    if (l.startsWith('M  END')) break;
    if (l.startsWith('M  CHG')) {
      if (!sawChg) atoms.forEach((a) => (a.charge = 0));
      sawChg = true;
      const n = parseInt(l.slice(6, 9));
      for (let j = 0; j < n; j++) {
        const idx = parseInt(l.slice(9 + 8 * j, 13 + 8 * j)) - 1;
        const v = parseInt(l.slice(13 + 8 * j, 17 + 8 * j));
        if (atoms[idx]) atoms[idx].charge = v;
      }
    }
  }
  return { name: lines[0]?.trim() ?? '', atoms, bonds };
}

/**
 * Build a Molecule from parsed molfile data: flip y, scale so the median bond
 * is BOND_LEN, and centre on `center`.
 */
export function parsedToMolecule(p: ParsedMol, center: Vec = { x: 0, y: 0 }): Molecule {
  const lens = p.bonds
    .map((b) => Math.hypot(p.atoms[b.a1].x - p.atoms[b.a2].x, p.atoms[b.a1].y - p.atoms[b.a2].y))
    .filter((l) => l > 1e-6)
    .sort((a, b) => a - b);
  const median = lens.length ? lens[Math.floor(lens.length / 2)] : MOL_BOND;
  const k = BOND_LEN / median;
  const xs = p.atoms.map((a) => a.x);
  const ys = p.atoms.map((a) => a.y);
  const cx = xs.length ? (Math.min(...xs) + Math.max(...xs)) / 2 : 0;
  const cy = ys.length ? (Math.min(...ys) + Math.max(...ys)) / 2 : 0;
  const m = new Molecule();
  const ids = p.atoms.map(
    (a) => m.addAtom(a.element, center.x + (a.x - cx) * k, center.y - (a.y - cy) * k, { charge: a.charge }).id,
  );
  for (const b of p.bonds) {
    if (!m.findBond(ids[b.a1], ids[b.a2])) m.addBond(ids[b.a1], ids[b.a2], b.order, b.stereo);
  }
  return m;
}
