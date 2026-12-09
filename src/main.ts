import './style.css';
import { Editor } from './editor/editor';
import type { Tool } from './editor/editor';
import { ELEMENTS, tablePosition } from './chem/elements';

interface ToolDef {
  tool: Tool;
  title: string;
  key?: string;
  icon: string;
  element?: string;
}

const svgIcon = (body: string) => `<svg viewBox="0 0 24 24">${body}</svg>`;

const BOND_TOOLS: ToolDef[] = [
  { tool: 'single', title: '단일 결합', key: '1', icon: svgIcon('<line x1="4" y1="20" x2="20" y2="4"/>') },
  { tool: 'double', title: '이중 결합', key: '2', icon: svgIcon('<line x1="2" y1="18" x2="18" y2="2"/><line x1="6" y1="22" x2="22" y2="6"/>') },
  {
    tool: 'triple',
    title: '삼중 결합',
    key: '3',
    icon: svgIcon('<line x1="1" y1="17" x2="17" y2="1"/><line x1="4" y1="20" x2="20" y2="4"/><line x1="7" y1="23" x2="23" y2="7"/>'),
  },
  { tool: 'wedge', title: '쐐기 결합 (앞쪽)', key: '4', icon: svgIcon('<polygon class="fill" points="4,20 18,3 21,6"/>') },
  {
    tool: 'hash',
    title: '점선 쐐기 결합 (뒤쪽)',
    key: '5',
    icon: svgIcon(
      '<line x1="8" y1="17" x2="9" y2="18"/><line x1="10" y1="14" x2="12" y2="16"/><line x1="12" y1="11" x2="15" y2="14"/><line x1="14" y1="8" x2="18" y2="12"/><line x1="16" y1="5" x2="21" y2="10"/>',
    ),
  },
];

const QUICK_ELEMENTS = ['C', 'H', 'N', 'O', 'S', 'P', 'F', 'Cl', 'Br', 'I'];
const ATOM_TOOLS: ToolDef[] = QUICK_ELEMENTS.map((el) => ({
  tool: 'atom',
  element: el,
  title: `${el} 원자 (원자 위에서 클릭하면 바뀜)`,
  icon: `<span class="el">${el}</span>`,
}));

const OTHER_TOOLS: ToolDef[] = [
  { tool: 'label', title: '라벨 입력 — 원자 클릭 후 N, OH, OMe, COOH, Ph… 입력', key: '6', icon: '<span class="el">A</span>' },
  { tool: 'charge+', title: '양전하 (+)', icon: '<span class="el">⊕</span>' },
  { tool: 'charge-', title: '음전하 (−)', icon: '<span class="el">⊖</span>' },
];

const toolButton = (t: ToolDef) =>
  `<button class="tool" data-tool="${t.tool}" ${t.element ? `data-element="${t.element}"` : ''}
     title="${t.title}${t.key ? ` (${t.key})` : ''}">${t.icon}${t.key ? `<span class="key">${t.key}</span>` : ''}</button>`;

document.querySelector<HTMLDivElement>('#app')!.innerHTML = `
  <header class="topbar">
    <span class="brand">MolEdit</span>
    <div class="actions">
      <button id="reset-view" title="화면 맞춤">화면 맞춤</button>
      <button id="clear" title="모두 지우기">모두 지우기</button>
    </div>
  </header>
  <aside class="toolbar">
    <div class="group">${BOND_TOOLS.map(toolButton).join('')}</div>
    <div class="group">${ATOM_TOOLS.map(toolButton).join('')}
      <button class="tool" id="ptable-btn" data-tool="atom" title="주기율표에서 원소 선택"><span class="el" id="ptable-el">…</span></button>
    </div>
    <div class="group">${OTHER_TOOLS.map(toolButton).join('')}</div>
  </aside>
  <main class="canvas-wrap">
    <svg id="canvas"></svg>
    <div id="ptable" class="ptable" hidden></div>
  </main>
  <footer class="statusbar">
    <span id="counts"></span>
    <span class="hint">원자 위에서 키 입력: C N O S P F I B H · L=Cl · R=Br · +/− 전하 · Enter 라벨 입력 · Delete 지우기 | 휠: 확대 · 우클릭/Space 드래그: 이동</span>
  </footer>
`;

const editor = new Editor(document.querySelector<SVGSVGElement>('#canvas')!);

// ---------- tool selection ----------

const toolButtons = document.querySelectorAll<HTMLButtonElement>('.tool');
const ptableBtn = document.querySelector<HTMLButtonElement>('#ptable-btn')!;
const ptableEl = document.querySelector<HTMLSpanElement>('#ptable-el')!;

function selectTool(tool: Tool, element?: string) {
  editor.setTool(tool, element);
  const quick = tool === 'atom' && QUICK_ELEMENTS.includes(editor.atomElement);
  toolButtons.forEach((b) => {
    let active = b.dataset.tool === tool;
    if (tool === 'atom') active = b === ptableBtn ? !quick : quick && b.dataset.element === editor.atomElement;
    b.classList.toggle('active', active);
  });
  ptableEl.textContent = tool === 'atom' && !quick ? editor.atomElement : '…';
}

toolButtons.forEach((b) => {
  if (b === ptableBtn) return;
  b.addEventListener('click', () => selectTool(b.dataset.tool as Tool, b.dataset.element));
});
selectTool('single');

const KEYED = [...BOND_TOOLS, ...OTHER_TOOLS].filter((t) => t.key);
window.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || e.target instanceof HTMLInputElement) return;
  const t = KEYED.find((x) => x.key === e.key);
  if (t) selectTool(t.tool);
  if (e.key === 'Escape') ptable.hidden = true;
});

// ---------- periodic table popup ----------

const ptable = document.querySelector<HTMLDivElement>('#ptable')!;
ptable.innerHTML = ELEMENTS.map((el, i) => {
  const { row, col } = tablePosition(i + 1);
  return `<button data-el="${el}" style="grid-row:${row};grid-column:${col}" title="${el} (${i + 1})">${el}</button>`;
}).join('');
ptableBtn.addEventListener('click', () => (ptable.hidden = !ptable.hidden));
ptable.addEventListener('click', (e) => {
  const el = (e.target as HTMLElement).dataset.el;
  if (!el) return;
  selectTool('atom', el);
  ptable.hidden = true;
});

// ---------- misc ----------

const counts = document.querySelector<HTMLSpanElement>('#counts')!;
editor.onChange = () => {
  counts.textContent = `원자 ${editor.mol.atomCount} · 결합 ${editor.mol.bondCount}`;
};
editor.onChange();

document.querySelector('#clear')!.addEventListener('click', () => editor.clear());
document.querySelector('#reset-view')!.addEventListener('click', () => editor.resetView());
window.addEventListener('resize', () => editor.render());

// Exposed for debugging / automated UI checks.
(window as unknown as { editor: Editor }).editor = editor;
