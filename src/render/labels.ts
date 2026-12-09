/**
 * Atom label layout: decides text (e.g. 'NH2' vs 'H2N', 'OMe' vs 'MeO'),
 * positions each text segment so the attachment atom's symbol is centred
 * on the atom, and reports the label's bounding box for bond trimming.
 */
import type { Atom, Molecule } from '../model/molecule';
import { implicitHydrogens } from '../model/valence';
import { getAbbreviation } from '../chem/abbreviations';

export const FONT_SIZE = 14;
const SMALL_SIZE = 10;
const LABEL_HALF_HEIGHT = 7;

export type SegmentKind = 'main' | 'sub' | 'sup';

export interface Segment {
  text: string;
  kind: SegmentKind;
  /** x offset of the segment's left edge relative to the atom. */
  dx: number;
  width: number;
}

export interface LabelLayout {
  segments: Segment[];
  /** Horizontal extent relative to the atom position. */
  left: number;
  right: number;
  halfHeight: number;
}

/** Approximate Arial advance widths (em) — fallback when no DOM (unit tests). */
function charWidth(ch: string, size: number): number {
  let em = 0.556;
  if (/[A-Z]/.test(ch)) em = ch === 'I' ? 0.28 : 'MW'.includes(ch) ? 0.85 : 'OQCGDHNU'.includes(ch) ? 0.75 : 0.67;
  else if (ch === '+' || ch === '−') em = 0.584;
  else if (/[iljf]/.test(ch)) em = 0.24;
  return em * size;
}

let ctx: CanvasRenderingContext2D | null | undefined;
const widthCache = new Map<string, number>();

/** Real font metrics via canvas when running in a browser. */
function measure(text: string, size: number): number {
  const key = `${size}|${text}`;
  const cached = widthCache.get(key);
  if (cached !== undefined) return cached;
  if (ctx === undefined) ctx = typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null;
  let w: number;
  if (ctx) {
    ctx.font = `${size}px Arial, Helvetica, sans-serif`;
    w = ctx.measureText(text).width;
  } else {
    w = [...text].reduce((s, c) => s + charWidth(c, size), 0);
  }
  widthCache.set(key, w);
  return w;
}

export function textWidth(text: string, kind: SegmentKind): number {
  return measure(text, kind === 'main' ? FONT_SIZE : SMALL_SIZE);
}

/** Split abbreviation text into element/nickname tokens and subscript digits. */
function tokenize(text: string): { text: string; kind: SegmentKind }[] {
  return (text.match(/[a-z]*[A-Z][a-z]*|\d+/g) ?? [text]).map((t) => ({
    text: t,
    kind: /^\d+$/.test(t) ? 'sub' : 'main',
  }));
}

/** H and the rest of the label go on the left when bonds arrive from the right. */
function pointsLeft(mol: Molecule, atom: Atom): boolean {
  const nbrs = mol.neighbors(atom.id);
  if (nbrs.length === 0) return ['O', 'S', 'Se', 'F', 'Cl', 'Br', 'I'].includes(atom.element); // H2O, HCl
  const dx = nbrs.reduce((s, n) => s + (n.x - atom.x), 0) / nbrs.length;
  return dx > 1;
}

export function layoutLabel(mol: Molecule, atom: Atom): LabelLayout {
  const left = pointsLeft(mol, atom);
  let parts: { text: string; kind: SegmentKind }[];
  let head: number; // index of the part centred on the atom

  const abbr = getAbbreviation(atom.label);
  if (abbr) {
    if (abbr.label === abbr.leftLabel) {
      parts = [{ text: abbr.label, kind: 'main' }]; // nickname: Ph, Boc, TMS…
      head = 0;
    } else {
      parts = tokenize(left ? abbr.leftLabel : abbr.label);
      head = left ? parts.map((p) => p.kind).lastIndexOf('main') : 0;
    }
  } else {
    const h = implicitHydrogens(mol, atom.id);
    const hParts: { text: string; kind: SegmentKind }[] = [];
    if (h > 0) hParts.push({ text: 'H', kind: 'main' });
    if (h > 1) hParts.push({ text: String(h), kind: 'sub' });
    const el = { text: atom.element, kind: 'main' as const };
    parts = left ? [...hParts, el] : [el, ...hParts];
    head = left ? hParts.length : 0;
    if (atom.charge !== 0) {
      const mag = Math.abs(atom.charge) > 1 ? String(Math.abs(atom.charge)) : '';
      parts.push({ text: mag + (atom.charge > 0 ? '+' : '−'), kind: 'sup' });
    }
  }

  const widths = parts.map((p) => textWidth(p.text, p.kind));
  const before = widths.slice(0, head).reduce((a, b) => a + b, 0);
  let x = -before - widths[head] / 2;
  const segments = parts.map((p, i) => {
    const s = { ...p, dx: x, width: widths[i] };
    x += widths[i];
    return s;
  });
  return { segments, left: segments[0].dx, right: x, halfHeight: LABEL_HALF_HEIGHT };
}

export function labelSvg(layout: LabelLayout, ax: number, ay: number, error = false): string {
  const f = (n: number) => n.toFixed(2);
  const spans = layout.segments.map((s) => {
    const y = s.kind === 'sub' ? ay + 4 : s.kind === 'sup' ? ay - 5 : ay;
    const cls = s.kind === 'main' ? '' : ` class="${s.kind}"`;
    return `<tspan${cls} x="${f(ax + s.dx)}" y="${f(y)}">${s.text}</tspan>`;
  });
  return `<text class="atom-label${error ? ' error' : ''}">${spans.join('')}</text>`;
}

/**
 * Distance from the atom centre along unit direction d at which a bond
 * leaves the label's bounding box (plus padding).
 */
export function labelExit(layout: LabelLayout, d: { x: number; y: number }, pad = 2): number {
  const tx = d.x > 1e-9 ? (layout.right + pad) / d.x : d.x < -1e-9 ? (layout.left - pad) / d.x : Infinity;
  const ty = Math.abs(d.y) > 1e-9 ? (layout.halfHeight + pad) / Math.abs(d.y) : Infinity;
  return Math.min(tx, ty);
}
