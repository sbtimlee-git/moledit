import './style.css';
import { Editor } from './editor/editor';
import type { BondTool } from './editor/actions';

const TOOLS: { id: BondTool; title: string; key: string; icon: string }[] = [
  { id: 'single', title: '단일 결합', key: '1', icon: '<line x1="4" y1="20" x2="20" y2="4"/>' },
  { id: 'double', title: '이중 결합', key: '2', icon: '<line x1="2" y1="18" x2="18" y2="2"/><line x1="6" y1="22" x2="22" y2="6"/>' },
  {
    id: 'triple',
    title: '삼중 결합',
    key: '3',
    icon: '<line x1="1" y1="17" x2="17" y2="1"/><line x1="4" y1="20" x2="20" y2="4"/><line x1="7" y1="23" x2="23" y2="7"/>',
  },
  { id: 'wedge', title: '쐐기 결합 (앞쪽)', key: '4', icon: '<polygon class="fill" points="4,20 18,3 21,6"/>' },
  {
    id: 'hash',
    title: '점선 쐐기 결합 (뒤쪽)',
    key: '5',
    icon: '<line x1="6" y1="18" x2="6" y2="18"/><line x1="8" y1="17" x2="9" y2="18"/><line x1="10" y1="14" x2="12" y2="16"/><line x1="12" y1="11" x2="15" y2="14"/><line x1="14" y1="8" x2="18" y2="12"/><line x1="16" y1="5" x2="21" y2="10"/>',
  },
];

document.querySelector<HTMLDivElement>('#app')!.innerHTML = `
  <header class="topbar">
    <span class="brand">MolEdit</span>
    <div class="actions">
      <button id="reset-view" title="화면 맞춤">화면 맞춤</button>
      <button id="clear" title="모두 지우기">모두 지우기</button>
    </div>
  </header>
  <aside class="toolbar">
    ${TOOLS.map(
      (t) => `<button class="tool" data-tool="${t.id}" title="${t.title} (${t.key})">
        <svg viewBox="0 0 24 24">${t.icon}</svg><span class="key">${t.key}</span></button>`,
    ).join('')}
  </aside>
  <main class="canvas-wrap"><svg id="canvas"></svg></main>
  <footer class="statusbar">
    <span id="counts"></span>
    <span class="hint">클릭: 결합 추가 · 드래그: 방향 지정 · 결합 클릭: 종류 변경 · Delete: 지우기 · 휠: 확대/축소 · 우클릭/Space 드래그: 이동</span>
  </footer>
`;

const editor = new Editor(document.querySelector<SVGSVGElement>('#canvas')!);

const toolButtons = document.querySelectorAll<HTMLButtonElement>('.tool');
function selectTool(tool: BondTool) {
  editor.setTool(tool);
  toolButtons.forEach((b) => b.classList.toggle('active', b.dataset.tool === tool));
}
toolButtons.forEach((b) => b.addEventListener('click', () => selectTool(b.dataset.tool as BondTool)));
selectTool('single');

window.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const t = TOOLS.find((x) => x.key === e.key);
  if (t) selectTool(t.id);
});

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
