/** Element symbols in atomic-number order (index 0 = H). */
export const ELEMENTS = [
  'H', 'He',
  'Li', 'Be', 'B', 'C', 'N', 'O', 'F', 'Ne',
  'Na', 'Mg', 'Al', 'Si', 'P', 'S', 'Cl', 'Ar',
  'K', 'Ca', 'Sc', 'Ti', 'V', 'Cr', 'Mn', 'Fe', 'Co', 'Ni', 'Cu', 'Zn', 'Ga', 'Ge', 'As', 'Se', 'Br', 'Kr',
  'Rb', 'Sr', 'Y', 'Zr', 'Nb', 'Mo', 'Tc', 'Ru', 'Rh', 'Pd', 'Ag', 'Cd', 'In', 'Sn', 'Sb', 'Te', 'I', 'Xe',
  'Cs', 'Ba', 'La', 'Ce', 'Pr', 'Nd', 'Pm', 'Sm', 'Eu', 'Gd', 'Tb', 'Dy', 'Ho', 'Er', 'Tm', 'Yb', 'Lu',
  'Hf', 'Ta', 'W', 'Re', 'Os', 'Ir', 'Pt', 'Au', 'Hg', 'Tl', 'Pb', 'Bi', 'Po', 'At', 'Rn',
  'Fr', 'Ra', 'Ac', 'Th', 'Pa', 'U', 'Np', 'Pu', 'Am', 'Cm', 'Bk', 'Cf', 'Es', 'Fm', 'Md', 'No', 'Lr',
  'Rf', 'Db', 'Sg', 'Bh', 'Hs', 'Mt', 'Ds', 'Rg', 'Cn', 'Nh', 'Fl', 'Mc', 'Lv', 'Ts', 'Og',
] as const;

const SYMBOLS = new Set<string>(ELEMENTS);

export function isElement(s: string): boolean {
  return SYMBOLS.has(s);
}

/**
 * Periodic-table grid position (1-based row/column) for atomic number z.
 * Lanthanides (Ce–Lu) and actinides (Th–Lr) go to rows 9 and 10.
 */
export function tablePosition(z: number): { row: number; col: number } {
  if (z === 1) return { row: 1, col: 1 };
  if (z === 2) return { row: 1, col: 18 };
  const starts = [0, 0, 3, 11, 19, 37, 55, 87, 119]; // first Z of each period (index = period)
  let period = 2;
  while (z >= starts[period + 1]) period++;
  const offset = z - starts[period]; // 0-based within period
  if (period <= 3) return { row: period, col: offset < 2 ? offset + 1 : offset + 11 };
  if (period <= 5) return { row: period, col: offset + 1 };
  // Periods 6 and 7 contain the f-block.
  if (offset < 3) return { row: period, col: offset + 1 }; // Cs Ba La / Fr Ra Ac
  if (offset < 17) return { row: period + 3, col: offset }; // Ce–Lu / Th–Lr → cols 3..16
  return { row: period, col: offset - 13 };
}
