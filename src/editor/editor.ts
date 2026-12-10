/**
 * Interactive SVG editor: maps pointer/keyboard input onto drawing actions,
 * manages pan/zoom, selection and re-renders the molecule.
 */
import { Molecule } from '../model/molecule';
import type { ArrowKind, MoleculeJSON } from '../model/molecule';
import { BOND_LEN, angleOf, dist, fromAngle, add, scale, snapAngle, sub } from '../geometry';
import { toSmiles } from '../chem/smiles';
import type { Vec } from '../geometry';
import { renderMolecule, textBox } from '../render/renderer';
import { ABBREVIATIONS } from '../chem/abbreviations';
import {
  MERGE_RADIUS,
  addBondFromAtom,
  applyLabel,
  applyToolToBond,
  atomsInPolygon,
  atomsInRect,
  changeCharge,
  copyFragment,
  flipAtoms,
  fragmentCenter,
  pasteFragment,
  rotateAbout,
  rotateAtoms,
  rotationPivot,
  drawBond,
  eraseAtom,
  eraseAtoms,
  eraseBond,
  findAtomNear,
  findBondNear,
  findArrowNear,
  moveAtoms,
  placeLabel,
  selectionBounds,
  setAtomElement,
  startChain,
  toggleSelection,
} from './actions';
import type { BondTool } from './actions';
import { RING_TOOLS, addRing, ringSpec, ringVertices } from './rings';
import type { RingOrient, RingTarget, RingTool } from './rings';

/** Bond tools draw bonds; 'atom' stamps `atomElement`; 'label' opens a text box. */
export type Tool =
  | BondTool
  | RingTool
  | 'atom'
  | 'label'
  | 'charge+'
  | 'charge-'
  | 'select'
  | 'lasso'
  | 'eraser'
  | 'arrow'
  | 'text';

/** What is under the pointer. itemId = an arrow or text note. */
interface Hit {
  atomId?: number;
  bondId?: number;
  itemId?: number;
}

type LabelTarget = { atomId: number } | { point: Vec } | { textId: number } | { textPoint: Vec };

const BOND_TOOLS: readonly string[] = ['single', 'double', 'triple', 'wedge', 'hash'];
const isBondTool = (t: Tool): t is BondTool => BOND_TOOLS.includes(t);
const isRingTool = (t: Tool): t is RingTool => (RING_TOOLS as readonly string[]).includes(t);
const isSelectTool = (t: Tool) => t === 'select' || t === 'lasso';

/** Keys that set the element of the hovered atom (ChemDraw-style hotkeys). */
const ELEMENT_KEYS: Record<string, string> = {
  c: 'C', n: 'N', o: 'O', s: 'S', p: 'P', f: 'F', i: 'I', b: 'B', h: 'H', l: 'Cl', r: 'Br',
};

const SVG_NS = 'http://www.w3.org/2000/svg';
/** Hit radii in screen pixels. */
const ATOM_HIT_PX = 10;
const BOND_HIT_PX = 6;
const DRAG_THRESHOLD_PX = 4;
/** Rotation handle: distance above the selection frame and hit radius (px). */
const HANDLE_OFFSET_PX = 30;
const HANDLE_HIT_PX = 10;
const HISTORY_LIMIT = 200;
/** Clipboard flavour carrying the exact drawing between MolEdit windows. */
const CLIP_MIME = 'application/x-moledit+json';

const isTextField = (t: EventTarget | null) =>
  t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || (t instanceof HTMLElement && t.isContentEditable);

/** What the current press gesture does. */
type Mode = 'pan' | 'draw' | 'move' | 'rubber' | 'lasso' | 'rotate' | 'erase';

interface Press {
  mode: Mode;
  screen: Vec;
  model: Vec;
  last: Vec;
  atomId?: number;
  bondId?: number;
  itemId?: number;
  dragging: boolean;
  shift: boolean;
  startView: { tx: number; ty: number };
  /** Rotation gesture: pivot, starting pointer angle, angle applied so far. */
  pivot?: Vec;
  startAngle?: number;
  applied?: number;
}

export class Editor {
  mol = new Molecule();
  tool: Tool = 'single';
  /** Element placed by the 'atom' tool. */
  atomElement = 'O';
  /** Kind of arrow the arrow tool draws. */
  arrowKind: ArrowKind = 'forward';
  /** Selected atom ids (bonds are selected when both ends are). */
  readonly selection = new Set<number>();
  /** Called after any structural change (and after undo/redo). */
  onChange: () => void = () => {};
  /** Called when the editor switches tool by itself (e.g. to 'select' after paste). */
  onToolChange: (tool: Tool) => void = () => {};
  /** Shows a short message to the user (e.g. a paste that could not be read). */
  onMessage: (msg: string) => void = () => {};
  /** Plain-text clipboard flavour of a copied fragment (SMILES by default). */
  clipboardText: (frag: Molecule) => string = (frag) => toSmiles(frag);
  /** Turns pasted text (SMILES, molfile…) into a fragment; undefined = not a structure. */
  parseText: (text: string) => MoleculeJSON | undefined = () => undefined;

  /** Undo history as JSON snapshots; `committed` is the current state. */
  private undoStack: string[] = [];
  private redoStack: string[] = [];
  private committed: string;
  private clipboard?: MoleculeJSON;
  private lastCopiedText?: string;

  private readonly svg: SVGSVGElement;
  private readonly layer: SVGGElement;
  private readonly labelInput: HTMLInputElement;
  /** What the open label box edits: an existing atom, or a new atom at a point. */
  private labelTarget?: LabelTarget;
  private view = { tx: 0, ty: 0, k: 1.5 };
  private hoverAtom?: number;
  private hoverBond?: number;
  private hoverItem?: number;
  private arrowPreview?: { x1: number; y1: number; x2: number; y2: number; kind: ArrowKind };
  private hoverPoint?: Vec;
  private press?: Press;
  private preview?: { from: Vec; to: Vec; fromAtom?: number };
  private rubber?: { a: Vec; b: Vec };
  private lasso?: Vec[];
  /** Ring placed by press-and-drag: target and cursor-driven orientation. */
  private ringDrag?: { target: RingTarget; orient: RingOrient };
  /** Degrees shown next to the rotation handle while rotating. */
  private rotateText?: string;
  private handleHot = false;
  private spaceDown = false;

  constructor(svg: SVGSVGElement) {
    this.svg = svg;
    this.layer = document.createElementNS(SVG_NS, 'g');
    svg.appendChild(this.layer);
    this.labelInput = this.createLabelInput();
    this.committed = JSON.stringify(this.mol.toJSON());

    svg.addEventListener('pointerdown', (e) => this.onPointerDown(e));
    svg.addEventListener('pointermove', (e) => this.onPointerMove(e));
    svg.addEventListener('pointerup', (e) => this.onPointerUp(e));
    svg.addEventListener('pointerleave', () => {
      this.hoverPoint = undefined;
      this.setHover(undefined, undefined, true);
    });
    svg.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
    svg.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('keydown', (e) => this.onKeyDown(e));
    document.addEventListener('copy', (e) => this.onCopy(e, false));
    document.addEventListener('cut', (e) => this.onCopy(e, true));
    document.addEventListener('paste', (e) => this.onPaste(e));
    window.addEventListener('keyup', (e) => {
      if (e.code === 'Space') this.spaceDown = false;
    });

    this.resetView();
  }

  // ---------- public API ----------

  setTool(tool: Tool, element?: string): void {
    this.tool = tool;
    if (element) this.atomElement = element;
    this.svg.classList.toggle('tool-select', tool === 'select');
    this.svg.classList.toggle('tool-lasso', tool === 'lasso');
    this.svg.classList.toggle('tool-eraser', tool === 'eraser');
    this.handleHot = false;
    this.svg.classList.remove('on-handle');
    this.render();
  }

  clear(): void {
    this.mol = new Molecule();
    this.selection.clear();
    this.hoverAtom = this.hoverBond = undefined;
    this.changed();
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  undo(): void {
    const prev = this.undoStack.pop();
    if (prev === undefined) return;
    this.redoStack.push(this.committed);
    this.restore(prev);
  }

  redo(): void {
    const next = this.redoStack.pop();
    if (next === undefined) return;
    this.undoStack.push(this.committed);
    this.restore(next);
  }

  private restore(snapshot: string): void {
    this.committed = snapshot;
    this.mol = Molecule.fromJSON(JSON.parse(snapshot));
    this.selection.clear();
    this.hoverAtom = this.hoverBond = undefined;
    this.render();
    this.onChange();
  }

  /** Selected atoms, or every atom when nothing is selected. */
  private targetAtoms(): number[] {
    return this.selection.size ? [...this.selection] : this.mol.itemIds();
  }

  rotate(degrees: number): void {
    const rad = (degrees * Math.PI) / 180;
    const pivot = this.selection.size ? rotationPivot(this.mol, this.selection) : undefined;
    if (pivot) rotateAbout(this.mol, this.selection, pivot, rad);
    else rotateAtoms(this.mol, this.targetAtoms(), rad);
    this.changed();
  }

  flip(axis: 'h' | 'v'): void {
    flipAtoms(this.mol, this.targetAtoms(), axis);
    this.changed();
  }

  copy(): boolean {
    if (!this.selection.size) return false;
    this.clipboard = copyFragment(this.mol, this.selection);
    return true;
  }

  cut(): void {
    if (this.copy()) this.deleteSelection();
  }

  /** Paste the internal clipboard under the cursor (or offset) and select it. */
  paste(): void {
    if (this.clipboard) this.insertFragment(this.clipboard, this.hoverPoint ?? 'offset');
  }

  /**
   * Add a fragment and select it. `at`: model point for its centre, 'offset' (next
   * to the original), or omitted → right of the existing drawing (or the origin).
   */
  insertFragment(frag: MoleculeJSON, at?: Vec | 'offset'): void {
    if (!frag.atoms.length) return;
    const c = fragmentCenter(frag);
    let target: Vec;
    if (at === 'offset') target = { x: c.x + 30, y: c.y + 30 };
    else if (at) target = at;
    else if (this.mol.itemIds().length) {
      const pts = this.drawingPoints();
      const atomYs = this.mol.atoms.size ? [...this.mol.atoms.values()].map((a) => a.y) : pts.map((a) => a.y);
      const fx = frag.atoms.map((a) => a.x);
      const halfW = (Math.max(...fx) - Math.min(...fx)) / 2;
      target = { x: Math.max(...pts.map((a) => a.x)) + BOND_LEN * 2 + halfW, y: (Math.min(...atomYs) + Math.max(...atomYs)) / 2 };
    } else target = { x: 0, y: 0 };
    const ids = pasteFragment(this.mol, frag, sub(target, c));
    this.selection.clear();
    ids.forEach((id) => this.selection.add(id));
    if (!isSelectTool(this.tool)) {
      this.setTool('select');
      this.onToolChange('select');
    }
    this.changed();
    if (at === undefined) this.fitIfOffscreen();
  }

  /** Record the current state as an undo step after an external edit of `mol`. */
  commit(): void {
    this.changed();
  }

  /** Load a document as the new starting point (clears undo history). */
  loadDocument(json: MoleculeJSON): void {
    this.mol = Molecule.fromJSON(json);
    this.selection.clear();
    this.hoverAtom = this.hoverBond = this.hoverItem = undefined;
    this.undoStack = [];
    this.redoStack = [];
    this.committed = JSON.stringify(this.mol.toJSON());
    this.resetView();
    this.onChange();
  }

  /** Replace the whole drawing (undoable), e.g. when opening a file. */
  replaceAll(frag: MoleculeJSON): void {
    this.mol = new Molecule();
    this.selection.clear();
    this.hoverAtom = this.hoverBond = undefined;
    pasteFragment(this.mol, frag, scale(fragmentCenter(frag), -1));
    this.changed();
    this.resetView();
  }

  /** Model coordinates of a client (screen) point. */
  clientToModel(clientX: number, clientY: number): Vec {
    return this.toModel({ clientX, clientY });
  }

  /** Re-centre if some atoms are outside the viewport. */
  private fitIfOffscreen(): void {
    const r = this.svg.getBoundingClientRect();
    const off = [...this.mol.atoms.values()].some((a) => {
      const p = this.toScreen(a);
      return p.x < 0 || p.y < 0 || p.x > r.width || p.y > r.height;
    });
    if (off) this.resetView();
  }

  private onCopy(e: ClipboardEvent, cut: boolean): void {
    if (isTextField(e.target) || !this.copy()) return;
    e.preventDefault();
    const frag = this.clipboard!;
    e.clipboardData?.setData(CLIP_MIME, JSON.stringify(frag));
    try {
      this.lastCopiedText = this.clipboardText(Molecule.fromJSON(frag));
      e.clipboardData?.setData('text/plain', this.lastCopiedText);
    } catch {
      /* plain text is a bonus */
    }
    if (cut) this.deleteSelection();
  }

  private onPaste(e: ClipboardEvent): void {
    if (isTextField(e.target)) return;
    e.preventDefault();
    const own = e.clipboardData?.getData(CLIP_MIME);
    if (own) {
      this.insertFragment(JSON.parse(own) as MoleculeJSON, this.hoverPoint ?? 'offset');
      return;
    }
    const text = e.clipboardData?.getData('text/plain')?.trim();
    if (text && text !== this.lastCopiedText?.trim()) {
      try {
        const frag = this.parseText(text);
        if (frag) {
          this.insertFragment(frag, this.hoverPoint);
          return;
        }
      } catch (err) {
        this.onMessage(err instanceof Error ? err.message : String(err));
        return;
      }
    }
    this.paste();
  }

  selectAll(): void {
    for (const id of this.mol.itemIds()) this.selection.add(id);
    this.render();
  }

  deleteSelection(): boolean {
    if (!this.selection.size) return false;
    eraseAtoms(this.mol, this.selection);
    this.selection.clear();
    this.hoverAtom = this.hoverBond = undefined;
    this.changed();
    return true;
  }

  /** Every point of the drawing: atoms, text anchors/ends, arrow ends. */
  private drawingPoints(): Vec[] {
    const pts: Vec[] = [...this.mol.atoms.values()];
    for (const t of this.mol.texts.values()) {
      const b = textBox(t);
      pts.push({ x: b.x, y: b.y }, { x: b.x + b.w, y: b.y + b.h });
    }
    for (const r of this.mol.arrows.values()) pts.push({ x: r.x1, y: r.y1 }, { x: r.x2, y: r.y2 });
    return pts;
  }

  /** Centre the drawing in the viewport, zooming out if needed so it all fits. */
  resetView(): void {
    const r = this.svg.getBoundingClientRect();
    const pts = this.drawingPoints();
    let cx = 0;
    let cy = 0;
    let k = 1.5;
    if (pts.length) {
      const xs = pts.map((a) => a.x);
      const ys = pts.map((a) => a.y);
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      cx = (x0 + x1) / 2;
      cy = (y0 + y1) / 2;
      const margin = 60;
      const fit = Math.min((r.width - 2 * margin) / Math.max(x1 - x0, 1), (r.height - 2 * margin) / Math.max(y1 - y0, 1));
      if (r.width > 0 && r.height > 0) k = Math.max(0.3, Math.min(1.5, fit));
    }
    this.view.k = k;
    this.view.tx = r.width / 2 - cx * k;
    this.view.ty = r.height / 2 - cy * k;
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

  private hit(p: Vec): Hit {
    const atom = findAtomNear(this.mol, p, ATOM_HIT_PX / this.view.k);
    if (atom) return { atomId: atom.id };
    const bond = findBondNear(this.mol, p, BOND_HIT_PX / this.view.k);
    if (bond) return { bondId: bond.id };
    const arrow = findArrowNear(this.mol, p, BOND_HIT_PX / this.view.k);
    if (arrow) return { itemId: arrow.id };
    const pad = 3 / this.view.k;
    for (const t of this.mol.texts.values()) {
      const b = textBox(t);
      if (p.x >= b.x - pad && p.x <= b.x + b.w + pad && p.y >= b.y - pad && p.y <= b.y + b.h + pad) return { itemId: t.id };
    }
    return {};
  }

  /** Selectable ids covered by a hit (a bond covers both its atoms). */
  private hitAtoms(h: Hit): number[] {
    if (h.itemId !== undefined) return [h.itemId];
    if (h.atomId !== undefined) return [h.atomId];
    const b = h.bondId !== undefined ? this.mol.bonds.get(h.bondId) : undefined;
    return b ? [b.a1, b.a2] : [];
  }

  /** Erase whatever is under the pointer; true if something was removed. */
  private eraseAt(p: Vec): boolean {
    const h = this.hit(p);
    if (h.atomId !== undefined) eraseAtom(this.mol, h.atomId);
    else if (h.bondId !== undefined) eraseBond(this.mol, h.bondId);
    else if (h.itemId !== undefined) this.mol.removeItem(h.itemId);
    else return false;
    this.pruneSelection();
    return true;
  }

  private pruneSelection(): void {
    for (const id of this.selection) if (!this.mol.hasItem(id)) this.selection.delete(id);
  }

  // ---------- pointer handling ----------

  private onPointerDown(e: PointerEvent): void {
    if (this.labelTarget) this.commitLabel();
    this.svg.setPointerCapture(e.pointerId);
    const model = this.toModel(e);
    const pan = e.button === 1 || e.button === 2 || this.spaceDown;
    const h = pan ? {} : this.hit(model);
    let mode: Mode = 'draw';
    let rot: Pick<Press, 'pivot' | 'startAngle' | 'applied'> = {};

    if (pan) {
      mode = 'pan';
    } else if (isSelectTool(this.tool) && this.onHandle(model)) {
      const pivot = rotationPivot(this.mol, this.selection)!;
      mode = 'rotate';
      rot = { pivot, startAngle: angleOf(sub(model, pivot)), applied: 0 };
      this.rotateText = '0°';
    } else if (isSelectTool(this.tool)) {
      if (e.shiftKey) {
        // Shift+click toggles the clicked item on release; Shift+drag toggles the region.
        mode = this.tool === 'lasso' ? 'lasso' : 'rubber';
        if (mode === 'lasso') this.lasso = [model];
      } else {
        const ids = this.hitAtoms(h);
        if (ids.length) {
          const already = ids.every((id) => this.selection.has(id));
          if (!already) this.selection.clear();
          ids.forEach((id) => this.selection.add(id));
          mode = 'move';
        } else if (this.insideFrame(model)) {
          mode = 'move'; // drag anywhere inside the selection frame moves it
        } else {
          this.selection.clear();
          mode = this.tool === 'lasso' ? 'lasso' : 'rubber';
          if (mode === 'lasso') this.lasso = [model];
        }
      }
      this.render();
    } else if (this.tool === 'eraser') {
      mode = 'erase';
      if (this.eraseAt(model)) this.changed();
    }

    this.press = {
      mode,
      screen: { x: e.clientX, y: e.clientY },
      model,
      last: model,
      ...h,
      dragging: false,
      shift: e.shiftKey,
      startView: { tx: this.view.tx, ty: this.view.ty },
      ...rot,
    };
  }

  /** Selection frame and rotation handle position (model units), if shown. */
  private frame(): { x0: number; y0: number; x1: number; y1: number; handle: Vec; px: number } | undefined {
    if (!isSelectTool(this.tool) || this.selection.size < 2) return undefined;
    const b = selectionBounds(this.mol, this.selection);
    if (!b) return undefined;
    const px = 1 / this.view.k;
    return { ...b, px, handle: { x: (b.x0 + b.x1) / 2, y: b.y0 - (8 + HANDLE_OFFSET_PX) * px } };
  }

  private onHandle(p: Vec): boolean {
    const f = this.frame();
    return !!f && dist(p, f.handle) <= HANDLE_HIT_PX / this.view.k;
  }

  private insideFrame(p: Vec): boolean {
    const f = this.frame();
    if (!f) return false;
    const pad = 8 * f.px;
    return p.x >= f.x0 - pad && p.x <= f.x1 + pad && p.y >= f.y0 - pad && p.y <= f.y1 + pad;
  }

  private onPointerMove(e: PointerEvent): void {
    const p = this.press;
    const cur = this.toModel(e);
    if (!p) {
      this.hoverPoint = cur;
      const hot = this.onHandle(cur);
      if (hot !== this.handleHot) {
        this.handleHot = hot;
        this.svg.classList.toggle('on-handle', hot);
      }
      const h = hot ? {} : this.hit(cur);
      this.setHover(h.atomId, h.bondId, isRingTool(this.tool) || hot, h.itemId);
      return;
    }
    const moved = dist(p.screen, { x: e.clientX, y: e.clientY });
    if (!p.dragging && moved < DRAG_THRESHOLD_PX) return;
    p.dragging = true;

    switch (p.mode) {
      case 'pan':
        this.view.tx = p.startView.tx + e.clientX - p.screen.x;
        this.view.ty = p.startView.ty + e.clientY - p.screen.y;
        break;
      case 'move':
        moveAtoms(this.mol, this.selection, sub(cur, p.last));
        p.last = cur;
        break;
      case 'rubber':
        this.rubber = { a: p.model, b: cur };
        break;
      case 'lasso': {
        const pts = (this.lasso ??= [p.model]);
        if (dist(pts[pts.length - 1], cur) * this.view.k >= 3) pts.push(cur);
        break;
      }
      case 'rotate': {
        // Free rotation; Shift snaps the total angle to 15° steps.
        let total = angleOf(sub(cur, p.pivot!)) - p.startAngle!;
        total = Math.atan2(Math.sin(total), Math.cos(total));
        if (e.shiftKey) total = snapAngle(total, 15);
        rotateAbout(this.mol, this.selection, p.pivot!, total - p.applied!);
        p.applied = total;
        p.last = cur;
        // Clockwise on screen = positive (y points down).
        this.rotateText = `${Math.round((total * 180) / Math.PI)}°`;
        break;
      }
      case 'erase':
        this.eraseAt(cur);
        break;
      case 'draw':
        if (this.tool === 'arrow') {
          this.arrowPreview = this.computeArrow(p.model, cur, e.shiftKey);
          this.hoverItem = undefined;
          break;
        }
        if (isRingTool(this.tool)) {
          this.ringDrag = this.computeRingDrag(p, cur, e.shiftKey);
          break;
        }
        // Only bond and atom tools draw by dragging.
        if (!isBondTool(this.tool) && this.tool !== 'atom') return;
        this.preview = this.computePreview(p, cur);
        this.hoverAtom = this.hoverBond = undefined;
        break;
    }
    this.render();
  }

  /**
   * Ring press-and-drag: the ring turns to follow the cursor (15° steps,
   * Shift = free). Free rings rotate about the press point; on an atom the
   * ring grows toward the cursor; on a bond it goes to the cursor's side.
   */
  private computeRingDrag(p: Press, cursor: Vec, free: boolean): { target: RingTarget; orient: RingOrient } {
    const target = this.ringTarget(p, p.model);
    const origin = 'atomId' in target ? this.mol.atoms.get(target.atomId)! : p.model;
    const raw = angleOf(sub(cursor, origin));
    return { target, orient: { angle: free ? raw : snapAngle(raw, 15), toward: cursor } };
  }

  /** Arrow from `from` towards the cursor, snapped to 15° steps unless Shift is held. */
  private computeArrow(from: Vec, cursor: Vec, free: boolean): { x1: number; y1: number; x2: number; y2: number; kind: ArrowKind } {
    const len = Math.max(BOND_LEN * 0.75, dist(from, cursor));
    const ang = free ? angleOf(sub(cursor, from)) : snapAngle(angleOf(sub(cursor, from)), 15);
    const to = add(from, fromAngle(ang, len));
    return { x1: from.x, y1: from.y, x2: to.x, y2: to.y, kind: this.arrowKind };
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
    if (!p || p.mode === 'pan') return;

    if (p.mode === 'move') {
      if (p.dragging) this.changed();
    } else if (p.mode === 'rotate') {
      this.rotateText = undefined;
      this.changed();
    } else if (p.mode === 'lasso' || p.mode === 'rubber') {
      if (p.dragging) {
        const ids =
          p.mode === 'lasso' && this.lasso
            ? atomsInPolygon(this.mol, this.lasso)
            : p.mode === 'rubber' && this.rubber
              ? atomsInRect(this.mol, this.rubber.a, this.rubber.b)
              : [];
        if (p.shift) toggleSelection(this.selection, ids);
        else ids.forEach((id) => this.selection.add(id));
      } else if (p.shift) {
        const ids = this.hitAtoms(p);
        if (ids.length) {
          const already = ids.every((id) => this.selection.has(id));
          if (already) ids.forEach((id) => this.selection.delete(id));
          else ids.forEach((id) => this.selection.add(id));
        }
      }
      this.lasso = undefined;
      this.rubber = undefined;
      this.render();
    } else if (p.mode === 'erase') {
      this.changed();
    } else {
      this.applyDraw(p);
      this.pruneSelection();
      this.changed();
    }
    this.preview = undefined;
    this.arrowPreview = undefined;
    this.ringDrag = undefined;
    const h = this.hit(this.toModel(e));
    this.setHover(h.atomId, h.bondId, true, h.itemId);
  }

  /** Click or drag completed with a drawing tool. */
  private applyDraw(p: Press): void {
    const tool = this.tool;
    if (tool === 'arrow') {
      const r = this.arrowPreview;
      const hitArrow = p.itemId !== undefined ? this.mol.arrows.get(p.itemId) : undefined;
      if (p.dragging && r) this.mol.addArrow(r.x1, r.y1, r.x2, r.y2, r.kind);
      else if (!p.dragging && hitArrow) hitArrow.kind = hitArrow.kind === 'forward' ? 'equilibrium' : 'forward';
      else if (!p.dragging) this.mol.addArrow(p.model.x, p.model.y, p.model.x + BOND_LEN * 2.5, p.model.y, this.arrowKind);
      return;
    }
    if (tool === 'text' || (tool === 'label' && p.itemId !== undefined && this.mol.texts.has(p.itemId))) {
      if (p.dragging) return;
      if (p.itemId !== undefined && this.mol.texts.has(p.itemId)) this.openLabel({ textId: p.itemId });
      else if (p.itemId === undefined && p.atomId === undefined && p.bondId === undefined) this.openLabel({ textPoint: p.model });
      return;
    }
    // Other tools ignore clicks on arrows/texts.
    if (!p.dragging && p.itemId !== undefined) return;
    if (p.dragging && this.preview) {
      const { from, to, fromAtom } = this.preview;
      const startId = fromAtom ?? this.mol.addAtom('C', from.x, from.y).id;
      const before = new Set(this.mol.atoms.keys());
      const bond = drawBond(this.mol, startId, to, isBondTool(tool) ? tool : 'single');
      // Atom tool: the newly created end atom gets the selected element.
      if (bond && tool === 'atom' && !before.has(bond.a2)) setAtomElement(this.mol, bond.a2, this.atomElement);
    } else if (p.dragging && isRingTool(tool) && this.ringDrag) {
      addRing(this.mol, this.ringDrag.target, tool, this.ringDrag.orient);
    } else if (p.dragging) {
      return; // drags with click-only tools do nothing
    } else if (isBondTool(tool)) {
      if (p.atomId !== undefined) addBondFromAtom(this.mol, p.atomId, tool);
      else if (p.bondId !== undefined) applyToolToBond(this.mol, p.bondId, tool);
      else startChain(this.mol, p.model, tool);
    } else if (isRingTool(tool)) {
      addRing(this.mol, this.ringTarget(p, p.model), tool);
    } else if (tool === 'atom') {
      if (p.atomId !== undefined) setAtomElement(this.mol, p.atomId, this.atomElement);
      else if (p.bondId === undefined) placeLabel(this.mol, p.model, this.atomElement);
    } else if (tool === 'label') {
      if (p.atomId !== undefined) this.openLabel({ atomId: p.atomId });
      else if (p.bondId === undefined) this.openLabel({ point: p.model });
    } else if ((tool === 'charge+' || tool === 'charge-') && p.atomId !== undefined) {
      changeCharge(this.mol, p.atomId, tool === 'charge+' ? 1 : -1);
    }
  }

  private ringTarget(h: { atomId?: number; bondId?: number }, point: Vec): RingTarget {
    if (h.atomId !== undefined) return { atomId: h.atomId };
    if (h.bondId !== undefined) return { bondId: h.bondId };
    return { point };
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
    if (isTextField(e.target)) return;
    if (e.code === 'Space') {
      this.spaceDown = true;
      e.preventDefault();
      return;
    }
    if (e.ctrlKey || e.metaKey) {
      const k = e.key.toLowerCase();
      // c / x / v are handled by the copy / cut / paste DOM events.
      const actions: Record<string, () => void> = {
        a: () => this.selectAll(),
        z: () => (e.shiftKey ? this.redo() : this.undo()),
        y: () => this.redo(),
      };
      if (actions[k]) {
        e.preventDefault();
        actions[k]();
      }
      return;
    }
    if (e.key === 'Escape' && this.selection.size) {
      this.selection.clear();
      this.render();
      return;
    }
    const atomId = this.hoverAtom;
    if (e.key === 'Delete' || e.key === 'Backspace') {
      if (this.deleteSelection()) return;
      if (atomId !== undefined) eraseAtom(this.mol, atomId);
      else if (this.hoverBond !== undefined) eraseBond(this.mol, this.hoverBond);
      else if (this.hoverItem !== undefined) this.mol.removeItem(this.hoverItem);
      else return;
      this.hoverAtom = this.hoverBond = this.hoverItem = undefined;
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

  private openLabel(target: LabelTarget): void {
    this.labelTarget = target;
    let pos: Vec;
    let text = '';
    const textMode = 'textId' in target || 'textPoint' in target;
    if ('textId' in target) {
      const n = this.mol.texts.get(target.textId)!;
      pos = n;
      text = n.text;
    } else if ('textPoint' in target) {
      pos = target.textPoint;
    } else if ('atomId' in target) {
      const a = this.mol.atoms.get(target.atomId)!;
      pos = a;
      const ch = a.charge === 0 ? '' : (Math.abs(a.charge) > 1 ? Math.abs(a.charge) : '') + (a.charge > 0 ? '+' : '-');
      text = a.label ?? (a.element === 'C' && !ch ? '' : a.element + ch);
    } else {
      pos = target.point;
    }
    const s = this.toScreen(pos);
    const input = this.labelInput;
    input.classList.toggle('text-mode', textMode);
    if (textMode) input.removeAttribute('list');
    else input.setAttribute('list', 'abbreviation-list');
    input.placeholder = textMode ? '텍스트 (예: H2SO4, 가열, rt, 2 h)' : 'N, OH, OMe…';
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
    if ('textId' in target) {
      const n = this.mol.texts.get(target.textId);
      if (n && text) n.text = text;
      else if (n) this.mol.removeItem(n.id);
      this.closeLabel();
      this.changed();
      return;
    }
    if ('textPoint' in target) {
      if (text) this.mol.addText(target.textPoint.x, target.textPoint.y, text);
      this.closeLabel();
      this.changed();
      return;
    }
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

  private setHover(atomId?: number, bondId?: number, force = false, itemId?: number): void {
    if (!force && atomId === this.hoverAtom && bondId === this.hoverBond && itemId === this.hoverItem) return;
    this.hoverAtom = atomId;
    this.hoverBond = bondId;
    this.hoverItem = itemId;
    this.render();
  }

  /** Re-render and record an undo step if the structure actually changed. */
  private changed(): void {
    const now = JSON.stringify(this.mol.toJSON());
    if (now !== this.committed) {
      this.undoStack.push(this.committed);
      if (this.undoStack.length > HISTORY_LIMIT) this.undoStack.shift();
      this.redoStack = [];
      this.committed = now;
    }
    this.pruneSelection();
    this.render();
    this.onChange();
  }

  render(): void {
    const { tx, ty, k } = this.view;
    this.layer.setAttribute('transform', `translate(${tx} ${ty}) scale(${k})`);
    // Ring tools preview where the ring would go instead of a hover highlight.
    const ringTool = isRingTool(this.tool) && !this.press && this.hoverPoint;
    const size = isRingTool(this.tool) ? ringSpec(this.tool).size : 0;
    const ghostRing = this.ringDrag
      ? ringVertices(this.mol, this.ringDrag.target, size, this.ringDrag.orient)
      : ringTool
        ? ringVertices(this.mol, this.ringTarget({ atomId: this.hoverAtom, bondId: this.hoverBond }, this.hoverPoint!), size)
        : undefined;
    const frame = this.frame();
    const rotating = this.press?.mode === 'rotate';
    this.layer.innerHTML = renderMolecule(this.mol, {
      hoverAtom: ringTool ? undefined : this.hoverAtom,
      hoverBond: ringTool ? undefined : this.hoverBond,
      hoverItem: ringTool ? undefined : this.hoverItem,
      arrowPreview: this.arrowPreview,
      hoverStyle: this.tool === 'eraser' ? 'erase' : 'normal',
      preview: this.preview,
      selection: this.selection,
      rubber: this.rubber,
      lasso: this.lasso,
      ghostRing,
      selectionFrame: frame && {
        ...frame,
        // While rotating, the handle follows the pointer around the pivot.
        handle: rotating ? this.press!.last : frame.handle,
        angleText: rotating ? this.rotateText : undefined,
        hot: this.handleHot || rotating,
        pivot: rotating ? this.press!.pivot : this.handleHot ? rotationPivot(this.mol, this.selection) : undefined,
      },
    });
  }
}
