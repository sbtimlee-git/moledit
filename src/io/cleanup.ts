/**
 * Clean-up (ChemDraw "Clean Structure"): recompute tidy 2D coordinates with
 * RDKit while keeping atom identities, abbreviations, charges and stereo.
 */
import type { RDKitModule } from '../chem/rdkit';
import { fragments } from '../chem/formula';
import { BOND_LEN } from '../geometry';
import type { Molecule } from '../model/molecule';
import { parseMolfile, writeMolfile } from './molfile';

/**
 * Re-layout the fragments that contain any of `ids` (all fragments if omitted).
 * Each fragment keeps its centre. Returns false if RDKit could not lay it out.
 */
export function cleanUp(mol: Molecule, rdkit: RDKitModule, ids?: Iterable<number>): boolean {
  if (!mol.atoms.size) return false;
  // Abbreviations become dummy atoms so RDKit leaves them as single atoms.
  const work = mol.clone();
  for (const a of work.atoms.values()) {
    if (a.label) {
      a.element = 'R';
      a.charge = 0;
    }
  }
  const order = [...mol.atoms.keys()];
  const molfile = writeMolfile(work);

  let block: string | undefined;
  for (const opts of [{ removeHs: false }, { removeHs: false, sanitize: false }]) {
    const m = rdkit.get_mol(molfile, JSON.stringify(opts));
    if (!m) continue;
    try {
      if (m.get_num_atoms() !== order.length) continue;
      m.set_new_coords(true);
      block = m.get_molblock();
      break;
    } catch {
      /* try the next option set */
    } finally {
      m.delete();
    }
  }
  if (!block) return false;
  const p = parseMolfile(block);
  if (p.atoms.length !== order.length) return false;

  // Scale RDKit's units to our bond length (y flips: molfile y is up).
  const lens = p.bonds
    .map((b) => Math.hypot(p.atoms[b.a1].x - p.atoms[b.a2].x, p.atoms[b.a1].y - p.atoms[b.a2].y))
    .filter((l) => l > 1e-6)
    .sort((a, b) => a - b);
  const k = BOND_LEN / (lens.length ? lens[Math.floor(lens.length / 2)] : 1.5);
  const pos = new Map(order.map((id, i) => [id, { x: p.atoms[i].x * k, y: -p.atoms[i].y * k }]));

  const wanted = ids ? new Set(ids) : undefined;
  const targets = fragments(mol).filter((f) => !wanted || f.some((id) => wanted.has(id)));
  const inTarget = new Set(targets.flat());
  for (const frag of targets) {
    const centre = (pts: { x: number; y: number }[]) => ({
      x: (Math.min(...pts.map((q) => q.x)) + Math.max(...pts.map((q) => q.x))) / 2,
      y: (Math.min(...pts.map((q) => q.y)) + Math.max(...pts.map((q) => q.y))) / 2,
    });
    const before = centre(frag.map((id) => mol.atoms.get(id)!));
    const after = centre(frag.map((id) => pos.get(id)!));
    for (const id of frag) {
      const q = pos.get(id)!;
      const a = mol.atoms.get(id)!;
      a.x = q.x - after.x + before.x;
      a.y = q.y - after.y + before.y;
    }
  }

  // Wedges: RDKit re-chooses which bond carries the stereo after the new layout.
  for (const b of p.bonds) {
    const id1 = order[b.a1];
    const id2 = order[b.a2];
    if (!inTarget.has(id1)) continue;
    const bond = mol.findBond(id1, id2);
    if (!bond) continue;
    if (b.stereo !== 'none') {
      bond.a1 = id1; // narrow end first
      bond.a2 = id2;
      bond.stereo = b.stereo;
    } else if (bond.stereo !== 'none') {
      bond.stereo = 'none';
    }
  }
  return true;
}
