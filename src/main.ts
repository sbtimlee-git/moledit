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

const EDIT_TOOLS: ToolDef[] = [
  {
    tool: 'select',
    title: '선택 — 클릭/드래그 영역 선택, Shift로 추가, 선택한 것 드래그로 이동, Delete로 삭제',
    key: 'V',
    icon: svgIcon('<rect x="3" y="3" width="18" height="18" rx="1" stroke-dasharray="3 2.5"/><path class="fill" d="M9 8 L9 19 L12 16 L14.5 20.5 L16 19.7 L13.6 15.3 L17.5 15 Z"/>'),
  },
  {
    tool: 'eraser',
    title: '지우개 — 클릭하거나 드래그해서 지우기',
    key: 'E',
    icon: svgIcon('<path d="M14 4 L21 11 L11 21 L6 21 L3 18 Z"/><line x1="8.5" y1="9.5" x2="15.5" y2="16.5"/><line x1="11" y1="21" x2="21" y2="21"/>'),
  },
];

/** Regular polygon icon; benzene gets an inner aromatic circle. */
function ringIcon(n: number, aromatic = false): string {
  const r = 9;
  const start = -Math.PI / 2 + (n % 4 === 0 ? Math.PI / n : 0);
  const pts = Array.from({ length: n }, (_, k) => {
    const a = start + (2 * Math.PI * k) / n;
    return `${(12 + r * Math.cos(a)).toFixed(1)},${(12 + r * Math.sin(a)).toFixed(1)}`;
  }).join(' ');
  return svgIcon(`<polygon points="${pts}"/>${aromatic ? '<circle cx="12" cy="12" r="5"/>' : ''}`);
}

const RING_NAMES: Record<number, string> = {
  3: '사이클로프로판', 4: '사이클로뷰테인', 5: '사이클로펜테인', 6: '사이클로헥세인', 7: '사이클로헵테인', 8: '사이클로옥테인',
};
const RING_TOOL_DEFS: ToolDef[] = [
  { tool: 'benzene' as Tool, title: '벤젠', icon: ringIcon(6, true) },
  ...[3, 4, 5, 6, 7, 8].map((n) => ({ tool: `ring${n}` as Tool, title: RING_NAMES[n], icon: ringIcon(n) })),
].map((t) => ({ ...t, title: `${t.title} — 빈 곳: 놓기 · 원자: spiro · 결합: 고리 융합` }));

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
    <div class="group">${EDIT_TOOLS.map(toolButton).join('')}</div>
    <div class="group">${BOND_TOOLS.map(toolButton).join('')}</div>
    <div class="group">${RING_TOOL_DEFS.map(toolButton).join('')}</div>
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
    <span class="hint">V 선택 · E 지우개 · 원자 위에서 키 입력: C N O S P F I B H · L=Cl · R=Br · +/− 전하 · Enter 라벨 입력 · Delete 지우기 | 휠: 확대 · 우클릭/Space 드래그: 이동</span>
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

const KEYED = [...EDIT_TOOLS, ...BOND_TOOLS, ...OTHER_TOOLS].filter((t) => t.key);
window.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || e.target instanceof HTMLInputElement) return;
  const t = KEYED.find((x) => x.key!.toLowerCase() === e.key.toLowerCase());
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
