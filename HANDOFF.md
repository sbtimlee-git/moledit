# MolEdit Handoff Guide

웹 기반 ChemDraw 스타일 화학 구조 에디터 **MolEdit**의 현재 상태 및 후속 개발 가이드입니다.

- **Repository:** https://github.com/sbtimlee-git/moledit (`main` branch)
- **Live (GitHub Pages):** https://sbtimlee-git.github.io/moledit/
- **Stack:** TypeScript (~7.0) + Vite 8 + SVG + RDKit.js (`@rdkit/rdkit`), Vitest 5

---

## 1. 아키텍처 & 모듈 맵

```
src/
├── geometry.ts              # 2D 벡터/각도/스냅/선분 거리 (BOND_LEN = 40, 화면 좌표 y↓)
├── model/
│   ├── molecule.ts          # Molecule (atoms, bonds, arrows, texts), JSON 직렬화
│   └── valence.ts           # 암시적 수소(implicit H), 원자가 오류 검사
├── editor/
│   ├── actions.ts           # 순수 편집 연산 (결합, 지우개, 선택/토글, 이동/회전/반전, 피벗, 클립보드)
│   ├── rings.ts             # 고리 템플릿(3~8원/벤젠), fused/spiro, 드래그 방향, Kekulé 위상 선택
│   └── editor.ts            # SVG 포인터/키보드 인터랙션, Undo/Redo, 팬/줌, 인라인 라벨 입력
├── render/
│   ├── renderer.ts          # SVG 렌더링 (결합, 쐐기/점선, 고리 이중결합, 선택 프레임/회전 핸들/피벗, 올가미)
│   └── labels.ts            # 원자/작용기 라벨 레이아웃 및 결합선 클리핑
├── chem/
│   ├── elements.ts          # 원소 데이터(원자량, 정확 질량, 원자가) 및 주기율표 배치
│   ├── abbreviations.ts     # 작용기 약어(Ph, Me, OMe, COOH, Boc 등) 확장 정의
│   ├── formula.ts           # 분자식, MW, 정확 질량, 원소 분석(EA), 조각 분리
│   ├── smiles.ts            # 로컬 SMILES 생성 (약어 링 라벨 %50부터 인스턴스별 재번호)
│   └── rdkit.ts             # RDKit.js WASM 지연 로더 (단일 HTML 빌드 시 unpkg CDN)
├── io/
│   ├── molfile.ts           # V2000 MOL/SDF 읽기·쓰기
│   ├── convert.ts           # 약어 확장, MOL/SMILES/InChI/InChIKey, 반응 SMILES, import 자동 판별
│   ├── cleanup.ts           # RDKit CoordGen 기반 구조 자동 정리(Clean-up)
│   └── image.ts             # SVG / PNG 내보내기
├── main.ts                  # 앱 셸 (툴바, 상단 바, 정보 패널, PubChem 조회, 다크 모드, localStorage 자동 저장)
└── style.css                # 테마 변수(--bg, --canvas, --accent 등), 도구별 커서, 오버레이 스타일
```

## 2. 명령어 & 배포

```bash
npm run dev            # Vite 개발 서버 (predev에서 public/rdkit 복사)
npm run typecheck      # tsc --noEmit
npm test               # vitest run (현재 11개 파일, 104개 테스트)
npm run build          # 프로덕션 빌드 (dist/)
npm run build:single   # 단일 HTML 빌드 (기본 dist/moledit.html, 인자로 출력 경로 지정 가능)
```

- `main` 브랜치에 push하면 `.github/workflows/pages.yml`이 자동으로 `npm ci` → `npm test` → `npm run build` → GitHub Pages 배포를 수행합니다.

## 3. 작업 시 주의사항 (Gotchas)

- **TypeScript 설정 (`tsconfig.json`):**
  - `verbatimModuleSyntax: true` → 타입 전용 import는 반드시 `import type`.
  - `erasableSyntaxOnly: true` → `enum`, parameter properties 등 사용 금지.
  - `noUnusedLocals`, `noUnusedParameters` 활성화.
- **CSS `[hidden]`:** `display: flex` 등이 있는 오버레이/모달은 `[hidden] { display: none; }` 규칙이 명시되어 있어야 합니다.
- **RDKit.js 동작:**
  - `get_mol(input, JSON.stringify(opts))`, molblock의 `R`은 dummy atom.
  - `set_new_coords(true)`가 CoordGen; `get_molblock()`이 쐐기를 재계산하며 narrow 끝 원자를 바꿀 수 있음.
  - Node(Vitest)에서도 `@rdkit/rdkit`가 직접 동작합니다 (`vite.config.ts`에서 `testTimeout: 20000`).
- **PubChem API:** 단일 조각일 때만 InChIKey로 이름 조회 (`https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/inchikey/<KEY>/property/Title,IUPACName/JSON`). 오프라인 환경에서는 `"조회 실패 (오프라인?)"` 표시.

## 4. 완료된 기능 요약

- Phase 0~7 전체 완료 (모델, 결합 그리기, 원자/약어/주기율표, 고리 템플릿, Undo/Redo, 클립보드, 분자 정보/RDKit, MOL/SDF/SMILES/JSON/SVG/PNG 입출력, Clean-up, 반응 화살표/텍스트/반응 SMILES, PubChem, 다크 모드, 자동 저장, GitHub Pages).
- 최근 추가/개선된 편집 UX:
  - 자유형 올가미 선택(`Q`) + 사각형 선택(`V`), Shift 클릭/드래그 토글(이미 선택된 항목은 해제, 미선택 항목은 추가).
  - 선택 프레임 및 회전 핸들(Shift 15° 스냅, 각도 표시); 부분 선택 시 연결 지점(`rotationPivot`)을 중심으로 회전 + 피벗 십자 표시.
  - 삼중결합 자동 직선 연장(sp 탄소) 및 기존 결합을 삼중결합으로 변경 시 말단 치환기 직선 정렬.
  - 고리 도구 프레스-드래그로 커서 방향 회전(15° 스냅, Shift 자유; 결합 위에서는 커서 쪽 면 선택), spiro 미리보기 겹침 방지.
  - 지우개 도구 활성화 시 커스텀 지우개 SVG 커서.

## 5. 알려진 한계 & 추천 후속 작업

- **알려진 소소한 한계:**
  - Clean-up(`src/io/cleanup.ts`): RDKit이 실제 입체중심이 아닌 결합의 쐐기(wedge/hash)를 제거할 수 있음.
  - 선택 회전 핸들: 현재 `selection.size >= 2`일 때만 표시됨 (단일 텍스트/화살표 회전 필요 시 `selectionBounds` 기반으로 확장 가능).
- **추천 후속 작업 후보:**
  1. **고리/구조 템플릿 확장:** 사이클로헥산 의자형(chair), 나프탈렌, 아미노산/보호기/당류 프리셋 팔레트.
  2. **화학 표시 보강:** 괄호(폴리머/반복단위 `[]n`), 라디칼 점(`•`), 고립전자쌍(`:`), 곡선 전자 이동 화살표(메커니즘용 curved arrow).
  3. **결합/편집 UX:** 결합 길이 유지 드래그(단일 원자 이동 시 스냅), 사슬 연속 드래그 그리기(chain tool — 드래그 거리만큼 지그재그 탄소 사슬 한 번에 그리기), 다중 원자 정렬/분배.
  4. **호환성:** CDXML 가져오기/내보내기, 모바일/터치 제스처(핀치 줌) 최적화.
  5. **UI 테스트 자동화:** Playwright 기반 E2E 테스트 스크립트를 레포에 포함해 CI에서도 인터랙션 회귀 검증.
