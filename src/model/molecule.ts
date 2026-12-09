/**
 * Core molecule graph model.
 *
 * Atoms and bonds are stored in id-keyed maps with 2D coordinates.
 * Implicit hydrogens are NOT stored; they are derived from valence rules
 * (see valence.ts), just like ChemDraw does.
 */

export type BondOrder = 1 | 2 | 3;
export type BondStereo = 'none' | 'wedge' | 'hash';

export interface Atom {
  id: number;
  element: string;
  x: number;
  y: number;
  charge: number;
  /** Display abbreviation such as 'Ph' or 'OMe' (expanded for chemistry). */
  label?: string;
}

export interface Bond {
  id: number;
  a1: number;
  a2: number;
  order: BondOrder;
  stereo: BondStereo;
}

export interface MoleculeJSON {
  atoms: Atom[];
  bonds: Bond[];
}

export class Molecule {
  readonly atoms = new Map<number, Atom>();
  readonly bonds = new Map<number, Bond>();
  private nextId = 1;

  addAtom(element: string, x: number, y: number, opts: Partial<Omit<Atom, 'id' | 'element' | 'x' | 'y'>> = {}): Atom {
    const atom: Atom = { id: this.nextId++, element, x, y, charge: 0, ...opts };
    this.atoms.set(atom.id, atom);
    return atom;
  }

  addBond(a1: number, a2: number, order: BondOrder = 1, stereo: BondStereo = 'none'): Bond {
    if (a1 === a2) throw new Error('Cannot bond an atom to itself');
    if (!this.atoms.has(a1) || !this.atoms.has(a2)) throw new Error(`Unknown atom in bond ${a1}-${a2}`);
    const existing = this.findBond(a1, a2);
    if (existing) throw new Error(`Bond ${a1}-${a2} already exists`);
    const bond: Bond = { id: this.nextId++, a1, a2, order, stereo };
    this.bonds.set(bond.id, bond);
    return bond;
  }

  /** Removes an atom together with every bond attached to it. */
  removeAtom(id: number): void {
    for (const b of this.bondsOf(id)) this.bonds.delete(b.id);
    this.atoms.delete(id);
  }

  removeBond(id: number): void {
    this.bonds.delete(id);
  }

  findBond(a1: number, a2: number): Bond | undefined {
    for (const b of this.bonds.values()) {
      if ((b.a1 === a1 && b.a2 === a2) || (b.a1 === a2 && b.a2 === a1)) return b;
    }
    return undefined;
  }

  bondsOf(atomId: number): Bond[] {
    const out: Bond[] = [];
    for (const b of this.bonds.values()) if (b.a1 === atomId || b.a2 === atomId) out.push(b);
    return out;
  }

  neighbors(atomId: number): Atom[] {
    return this.bondsOf(atomId).map((b) => this.atoms.get(b.a1 === atomId ? b.a2 : b.a1)!);
  }

  /** Sum of explicit bond orders around an atom. */
  bondOrderSum(atomId: number): number {
    return this.bondsOf(atomId).reduce((s, b) => s + b.order, 0);
  }

  get atomCount(): number {
    return this.atoms.size;
  }

  get bondCount(): number {
    return this.bonds.size;
  }

  clone(): Molecule {
    return Molecule.fromJSON(this.toJSON());
  }

  toJSON(): MoleculeJSON {
    return {
      atoms: [...this.atoms.values()].map((a) => ({ ...a })),
      bonds: [...this.bonds.values()].map((b) => ({ ...b })),
    };
  }

  static fromJSON(data: MoleculeJSON): Molecule {
    const m = new Molecule();
    let maxId = 0;
    for (const a of data.atoms) {
      m.atoms.set(a.id, { ...a });
      maxId = Math.max(maxId, a.id);
    }
    for (const b of data.bonds) {
      m.bonds.set(b.id, { ...b });
      maxId = Math.max(maxId, b.id);
    }
    m.nextId = maxId + 1;
    return m;
  }
}
