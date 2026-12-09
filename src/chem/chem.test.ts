import { describe, expect, it } from 'vitest';
import { ABBREVIATIONS, resolveLabel } from './abbreviations';
import { ELEMENTS, isElement, tablePosition } from './elements';

describe('resolveLabel', () => {
  it.each([
    ['N', { element: 'N', charge: 0 }],
    ['Cl', { element: 'Cl', charge: 0 }],
    ['OH', { element: 'O', charge: 0 }],
    ['NH2', { element: 'N', charge: 0 }],
    ['H2N', { element: 'N', charge: 0 }],
    ['NH4+', { element: 'N', charge: 1 }],
    ['O-', { element: 'O', charge: -1 }],
    ['Fe2+', { element: 'Fe', charge: 2 }],
    ['N+2', { element: 'N', charge: 2 }],
    ['H', { element: 'H', charge: 0 }],
  ])('%s', (text, expected) => {
    expect(resolveLabel(text)).toEqual(expected);
  });

  it('resolves abbreviations in either orientation', () => {
    expect(resolveLabel('OMe')).toEqual({ element: 'O', label: 'OMe', charge: 0 });
    expect(resolveLabel('MeO')).toEqual({ element: 'O', label: 'OMe', charge: 0 });
    expect(resolveLabel('NO2')?.element).toBe('N');
    expect(resolveLabel('Ph')?.element).toBe('C');
    expect(resolveLabel('TMS')?.element).toBe('Si');
  });

  it('rejects nonsense', () => {
    expect(resolveLabel('Xx')).toBeUndefined();
    expect(resolveLabel('')).toBeUndefined();
    expect(resolveLabel('hello')).toBeUndefined();
  });

  it('every abbreviation has a valid attachment element', () => {
    for (const a of ABBREVIATIONS.values()) expect(isElement(a.element)).toBe(true);
  });
});

describe('periodic table layout', () => {
  it('has 118 elements on unique cells in the right places', () => {
    expect(ELEMENTS).toHaveLength(118);
    const cells = new Set(ELEMENTS.map((_, i) => JSON.stringify(tablePosition(i + 1))));
    expect(cells.size).toBe(118);
    const pos = (s: string) => tablePosition(ELEMENTS.indexOf(s as (typeof ELEMENTS)[number]) + 1);
    expect(pos('He')).toEqual({ row: 1, col: 18 });
    expect(pos('B')).toEqual({ row: 2, col: 13 });
    expect(pos('Fe')).toEqual({ row: 4, col: 8 });
    expect(pos('La')).toEqual({ row: 6, col: 3 });
    expect(pos('Hf')).toEqual({ row: 6, col: 4 });
    expect(pos('Ce')).toEqual({ row: 9, col: 3 });
    expect(pos('Lr')).toEqual({ row: 10, col: 16 });
    expect(pos('Og')).toEqual({ row: 7, col: 18 });
  });
});
