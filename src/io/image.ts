/**
 * Standalone SVG / PNG export of the drawing (no editor overlays).
 */
import type { Molecule } from '../model/molecule';
import { isLabeled, renderMolecule, textBox } from '../render/renderer';
import { layoutLabel } from '../render/labels';

const STYLE = `
.bond, .hash { stroke: #111; stroke-width: 1.6; stroke-linecap: round; }
.hash { stroke-width: 1.2; }
.wedge { fill: #111; stroke: #111; stroke-width: 0.6; stroke-linejoin: round; }
.atom-label { font: 14px Arial, Helvetica, sans-serif; dominant-baseline: central; fill: #111; }
.atom-label .sub, .atom-label .sup { font-size: 10px; }
.note { font: 14px Arial, Helvetica, sans-serif; dominant-baseline: central; fill: #111; }
.arrow .shaft, .arrow .barb { stroke: #111; stroke-width: 1.6; fill: none; stroke-linecap: round; }
.arrow .head { fill: #111; }
`;

const PAD = 24;

/** SVG document of the structure, cropped to its bounding box (model units). */
export function exportSvg(mol: Molecule, opts: { background?: string } = {}): { svg: string; width: number; height: number } {
  const atoms = [...mol.atoms.values()];
  const xs: number[] = [];
  const ys = atoms.map((a) => a.y);
  for (const r of mol.arrows.values()) {
    xs.push(r.x1, r.x2);
    ys.push(r.y1 - 6, r.y2 + 6);
  }
  for (const t of mol.texts.values()) {
    const b = textBox(t);
    xs.push(b.x, b.x + b.w);
    ys.push(b.y, b.y + b.h);
  }
  const any = xs.length > 0 || atoms.length > 0;
  for (const a of atoms) {
    if (isLabeled(mol, a)) {
      const l = layoutLabel(mol, a);
      xs.push(a.x + l.left, a.x + l.right);
    } else xs.push(a.x);
  }
  const minX = (any ? Math.min(...xs) : 0) - PAD;
  const minY = (any ? Math.min(...ys) : 0) - PAD;
  const width = Math.ceil((any ? Math.max(...xs) : 0) + PAD - minX);
  const height = Math.ceil((any ? Math.max(...ys) : 0) + PAD - minY);
  const bg = opts.background
    ? `<rect x="${minX}" y="${minY}" width="${width}" height="${height}" fill="${opts.background}"/>`
    : '';
  const body = renderMolecule(mol, { showErrors: false });
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" ` +
    `viewBox="${minX.toFixed(2)} ${minY.toFixed(2)} ${width} ${height}">` +
    `<style>${STYLE}</style>${bg}${body}</svg>`;
  return { svg, width, height };
}

/** Rasterize the SVG export to a PNG blob (browser only). */
export async function exportPng(mol: Molecule, scale = 4): Promise<Blob> {
  const { svg, width, height } = exportSvg(mol, { background: '#ffffff' });
  const img = new Image();
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG 생성 실패'))), 'image/png'),
  );
}
