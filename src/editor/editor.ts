/**
 * Interactive SVG editor: maps pointer/keyboard input onto drawing actions,
 * manages pan/zoom and re-renders the molecule.
 */
import { Molecule } from '../model/molecule';
import { angleOf, dist, fromAngle, add, snapAngle, sub } from '../geometry';
import type { Vec } from '../geometry';
import { renderMolecule } from '../render/renderer';
import { ABBREVIATIONS } from '../chem/abbreviations';
import {
  MERGE_RADIUS,
  addBondFromAtom,
  applyLabel,
  applyToolToBond,
  changeCharge,
  drawBond,
  eraseAtom,
  eraseBond,
  findAtomNear,
  findBondNear,
  placeLabel,
  setAtomElement,
  startChain,
} from './actions';
import type { BondTool } from './actions';

/** Bond tools draw bonds; 'atom' stamps `atomElement`; 'label' opens a text box. */
export type Tool = BondTool | 'atom' | 'label' | 'charge+' | 'charge-';

const BOND_TOOLS: readonly string[] = ['single', 'double', 'triple', 'wedge', 'hash'];
const isBondTool = (t: Tool): t is BondTool => BOND_TOOLS.includes(t);

/** Keys that set the element of the hovered atom (ChemDraw-style hotkeys). */
const ELEMENT_KEYS: Record<string, string> = {
  c: 'C', n: 'N', o: 'O', s: 'S', p: 'P', f: 'F', i: 'I', b: 'B', h: 'H', l: 'Cl', r: 'Br',
};

const SVG_NS = 'http://www.w3.org/2000/svg';
/** Hit radii in screen pixels. */
const ATOM_HIT_PX = 10;
const BOND_HIT_PX = 6;
const DRAG_THRESHOLD_PX = 4;

interface Press {
  screen: Vec;
  model: Vec;
  atomId?: number;
  bondId?: number;
  pan: boolean;
  dragging: boolean;
  startView: { tx: number; ty: number };
}

export class Editor {
  mol = new Molecule();
  tool: Tool = 'single';
  /** Element placed by the 'atom' tool. */
  atomElement = 'O';
  /** Called after any structural change. */
  onChange: () => void = () => {};

  private readonly svg: SVGSVGElement;
  private readonly layer: SVGGElement;
  private readonly labelInput: HTMLInputElement;
  /** What the open label box edits: an existing atom, or a new atom at a point. */
  private labelTarget?: { atomId: number } | { point: Vec };
  private view = { tx: 0, ty: 0, k: 1.5 };
  private hoverAtom?: number;
  private hoverBond?: number;
  private press?: Press;
  private preview?: { from: Vec; to: Vec; fromAtom?: number };
  private spaceDown = false;

  constructor(svg: SVGSVGElement) {
    this.svg = svg;
    this.layer = document.createElementNS(SVG_NS, 'g');
    svg.appendChild(this.layer);
    this.labelInput = this.createLabelInput();

    svg.addEventListener('pointerdown', (e) => this.onPointerDown(e));
    svg.addEventListener('pointermove', (e) => this.onPointerMove(e));
    svg.addEventListener('pointerup', (e) => this.onPointerUp(e));
    svg.addEventListener('pointerleave', () => this.setHover(undefined, undefined));
    svg.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
    svg.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('keydown', (e) => this.onKeyDown(e));
    window.addEventListener('keyup', (e) => {
      if (e.code === 'Space') this.spaceDown = false;
    });

    this.resetView();
  }

  // ---------- public API ----------

  setTool(tool: Tool, element?: string): void {
    this.tool = tool;
    if (element) this.atomElement = element;
  }

  clear(): void {
    this.mol = new Molecule();
    this.hoverAtom = this.hoverBond = undefined;
    this.changed();
  }

  /** Centre the structure (or the origin, if empty) in the viewport. */
  resetView(): void {
    const r = this.svg.getBoundingClientRect();
    const atoms = [...this.mol.atoms.values()];
    let cx = 0;
    let cy = 0;
    if (atoms.length) {
      const xs = atoms.map((a) => a.x);
      const ys = atoms.map((a) => a.y);
      cx = (Math.min(...xs) + Math.max(...xs)) / 2;
      cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    }
    this.view.k = 1.5;
    this.view.tx = r.width / 2 - cx * this.view.k;
    this.view.ty = r.height / 2 - cy * this.view.k;
    this.render();
  }

  // ---------- coordinates & hit testing ----------

  private toModel(e: { clientX: number; clientY: number }): Vec {
    const r = this.svg.getBoundingClientRect();
    return { x: (e.clientX - r.left - this.view.tx) / this.view.k, y: (e.clientY - r.top - this.view.ty) / this.view.k };
  }

  private toScreen(p: Vec): Vec {
    return { x: this.view.tx + p.x * this.view.k, y: this.view.ty + p.y * this.view.k };
  }

  private hit(p: Vec): { atomId?: number; bondId?: number } {
    const atom = findAtomNear(this.mol, p, ATOM_HIT_PX / this.view.k);
    if (atom) return { atomId: atom.id };
    const bond = findBondNear(this.mol, p, BOND_HIT_PX / this.view.k);
    return { bondId: bond?.id };
  }

  // ---------- pointer handling ----------

  private onPointerDown(e: PointerEvent): void {
    if (this.labelTarget) this.commitLabel();
    this.svg.setPointerCapture(e.pointerId);
    const model = this.toModel(e);
    const pan = e.button === 1 || e.button === 2 || this.spaceDown;
    this.press = {
      screen: { x: e.clientX, y: e.clientY },
      model,
      ...(pan ? {} : this.hit(model)),
      pan,
      dragging: false,
      startView: { tx: this.view.tx, ty: this.view.ty },
    };
  }

  private onPointerMove(e: PointerEvent): void {
    const p = this.press;
    if (!p) {
      const h = this.hit(this.toModel(e));
      this.setHover(h.atomId, h.bondId);
      return;
    }
    const moved = dist(p.screen, { x: e.clientX, y: e.clientY });
    if (p.pan) {
      this.view.tx = p.startView.tx + e.clientX - p.screen.x;
      this.view.ty = p.startView.ty + e.clientY - p.screen.y;
      this.render();
      return;
    }
    // Only bond and atom tools draw by dragging.
    if (!isBondTool(this.tool) && this.tool !== 'atom') return;
    if (!p.dragging && moved < DRAG_THRESHOLD_PX) return;
    p.dragging = true;
    this.preview = this.computePreview(p, this.toModel(e));
    this.hoverAtom = this.hoverBond = undefined;
    this.render();
  }

  /** Ghost bond: fixed length, snapped to 30°, or snapped onto a nearby atom. */
  private computePreview(p: Press, cursor: Vec): { from: Vec; to: Vec; fromAtom?: number } {
    const startAtom =
      p.atomId !== undefined ? this.mol.atoms.get(p.atomId) : findAtomNear(this.mol, p.model, MERGE_RADIUS);
    const from = startAtom ? { x: startAtom.x, y: startAtom.y } : p.model;
    const target = findAtomNear(this.mol, cursor, MERGE_RADIUS, startAtom?.id);
    const to = target ? { x: target.x, y: target.y } : add(from, fromAngle(snapAngle(angleOf(sub(cursor, from)))));
    return { from, to, fromAtom: startAtom?.id };
  }

  private onPointerUp(e: PointerEvent): void {
    const p = this.press;
    this.press = undefined;
    if (!p || p.pan) return;

    const tool = this.tool;
    if (p.dragging && this.preview) {
      const { from, to, fromAtom } = this.preview;
      const startId = fromAtom ?? this.mol.addAtom('C', from.x, from.y).id;
      const before = new Set(this.mol.atoms.keys());
      const bond = drawBond(this.mol, startId, to, isBondTool(tool) ? tool : 'single');
      // Atom tool: the newly created end atom gets the selected element.
      if (bond && tool === 'atom' && !before.has(bond.a2)) setAtomElement(this.mol, bond.a2, this.atomElement);
    } else if (isBondTool(tool)) {
      if (p.atomId !== undefined) addBondFromAtom(this.mol, p.atomId, tool);
      else if (p.bondId !== undefined) applyToolToBond(this.mol, p.bondId, tool);
      else startChain(this.mol, p.model, tool);
    } else if (tool === 'atom') {
      if (p.atomId !== undefined) setAtomElement(this.mol, p.atomId, this.atomElement);
      else if (p.bondId === undefined) placeLabel(this.mol, p.model, this.atomElement);
    } else if (tool === 'label') {
      if (p.atomId !== undefined) this.openLabel({ atomId: p.atomId });
      else if (p.bondId === undefined) this.openLabel({ point: p.model });
    } else if (p.atomId !== undefined) {
      changeCharge(this.mol, p.atomId, tool === 'charge+' ? 1 : -1);
    }

    this.preview = undefined;
    const h = this.hit(this.toModel(e));
    this.hoverAtom = h.atomId;
    this.hoverBond = h.bondId;
    this.changed();
  }

  private onWheel(e: WheelEvent): void {
    e.preventDefault();
    const before = this.toModel(e);
    const k = Math.min(6, Math.max(0.3, this.view.k * Math.exp(-e.deltaY * 0.0015)));
    const r = this.svg.getBoundingClientRect();
    // Keep the model point under the cursor fixed while zooming.
    this.view.k = k;
    this.view.tx = e.clientX - r.left - before.x * k;
    this.view.ty = e.clientY - r.top - before.y * k;
    this.render();
  }

  private onKeyDown(e: KeyboardEvent): void {
    if (e.target instanceof HTMLInputElement) return;
    if (e.code === 'Space') {
      this.spaceDown = true;
      e.preventDefault();
      return;
    }
    const atomId = this.hoverAtom;
    if (e.key === 'Delete' || e.key === 'Backspace') {
      if (atomId !== undefined) eraseAtom(this.mol, atomId);
      else if (this.hoverBond !== undefined) eraseBond(this.mol, this.hoverBond);
      else return;
      this.hoverAtom = this.hoverBond = undefined;
      this.changed();
      return;
    }
    // Remaining hotkeys act on the hovered atom.
    if (atomId === undefined || e.ctrlKey || e.metaKey || e.altKey) return;
    const el = ELEMENT_KEYS[e.key.toLowerCase()];
    if (el) {
      setAtomElement(this.mol, atomId, el);
    } else if (e.key === '+' || e.key === '=') {
      changeCharge(this.mol, atomId, 1);
    } else if (e.key === '-') {
      changeCharge(this.mol, atomId, -1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      this.openLabel({ atomId });
      return;
    } else {
      return;
    }
    this.changed();
  }

  // ---------- label text box ----------

  private createLabelInput(): HTMLInputElement {
    const list = document.createElement('datalist');
    list.id = 'abbreviation-list';
    list.innerHTML = [...ABBREVIATIONS.keys()].map((k) => `<option value="${k}">`).join('');
    const input = document.createElement('input');
    input.className = 'label-input';
    input.setAttribute('list', list.id);
    input.spellcheck = false;
    input.autocomplete = 'off';
    input.placeholder = 'N, OH, OMe…';
    input.hidden = true;
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') this.commitLabel();
      else if (e.key === 'Escape') this.closeLabel();
    });
    input.addEventListener('input', () => input.classList.remove('invalid'));
    input.addEventListener('blur', () => this.closeLabel());
    const host = this.svg.parentElement!;
    host.append(list, input);
    return input;
  }

  private openLabel(target: { atomId: number } | { point: Vec }): void {
    this.labelTarget = target;
    let pos: Vec;
    let text = '';
    if ('atomId' in target) {
      const a = this.mol.atoms.get(target.atomId)!;
      pos = a;
      const ch = a.charge === 0 ? '' : (Math.abs(a.charge) > 1 ? Math.abs(a.charge) : '') + (a.charge > 0 ? '+' : '-');
      text = a.label ?? (a.element === 'C' && !ch ? '' : a.element + ch);
    } else {
      pos = target.point;
    }
    const s = this.toScreen(pos);
    const input = this.labelInput;
    input.hidden = false;
    input.value = text;
    input.classList.remove('invalid');
    input.style.left = `${s.x}px`;
    input.style.top = `${s.y}px`;
    // Defer focus so the pointerup that opened the box doesn't steal it.
    requestAnimationFrame(() => {
      input.focus();
      input.select();
    });
  }

  private commitLabel(): void {
    const target = this.labelTarget;
    if (!target) return;
    const text = this.labelInput.value.trim();
    if (text) {
      const ok = 'atomId' in target ? applyLabel(this.mol, target.atomId, text) : !!placeLabel(this.mol, target.point, text);
      if (!ok) {
        this.labelInput.classList.add('invalid');
        return;
      }
      this.changed();
    }
    this.closeLabel();
  }

  private closeLabel(): void {
    if (!this.labelTarget) return;
    this.labelTarget = undefined;
    this.labelInput.hidden = true;
  }

  // ---------- rendering ----------

  private setHover(atomId?: number, bondId?: number): void {
    if (atomId === this.hoverAtom && bondId === this.hoverBond) return;
    this.hoverAtom = atomId;
    this.hoverBond = bondId;
    this.render();
  }

  private changed(): void {
    this.render();
    this.onChange();
  }

  render(): void {
    const { tx, ty, k } = this.view;
    this.layer.setAttribute('transform', `translate(${tx} ${ty}) scale(${k})`);
    this.layer.innerHTML = renderMolecule(this.mol, {
      hoverAtom: this.hoverAtom,
      hoverBond: this.hoverBond,
      preview: this.preview,
    });
  }
}
