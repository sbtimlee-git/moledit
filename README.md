# MolEdit

**Live:** https://sbtimlee-git.github.io/moledit/

ChemDraw-like chemical structure editor for the web, built with TypeScript, SVG and RDKit.js.

## Run

```bash
npm install
npm run dev          # dev server
npm test             # unit tests
npm run build:single # self-contained dist/moledit.html (open directly, no server)
```

## Status

- [x] Phase 0 — molecule model, valence rules
- [x] Phase 1 — SVG canvas, bond drawing (single/double/triple/wedge/hash), pan/zoom
- [x] Phase 2 — atom & functional group labels, charges, periodic table
- [x] Phase 3 — ring templates (3–8, benzene; spiro & fused with Kekulé fitting)
- [x] Selection (click / rectangle / freehand lasso, Shift toggle, drag to move, rotation handle with attachment-point pivot, Delete) & eraser tool (custom cursor)
- [x] Phase 4 — undo/redo, copy/cut/paste, rotate/flip
- [x] Phase 5 — info panel: formula, MW, exact mass, elemental analysis, fragments, SMILES (RDKit canonical)
- [x] Phase 6 — import/export: MOL (V2000; V3000 read via RDKit), SDF, SMILES (2D layout by RDKit), MolEdit JSON, SVG, PNG; drag & drop; clipboard SMILES/Molfile; stereo from wedges; InChI/InChIKey
- [x] Phase 7 — clean-up (RDKit layout, keeps ids/abbreviations/stereo), reaction & equilibrium arrows, text notes, reaction SMILES, PubChem name lookup, dark mode, autosave (localStorage), GitHub Pages deployment
- [x] Editing polish — linear sp triple bonds, cursor-oriented ring placement, lasso selection, partial-selection attachment pivot

## Controls

| Action | Result |
|---|---|
| `V` select tool | Click / drag a rectangle (`Shift` toggles: adds unselected, deselects already-selected); drag selected (or inside its frame) to move; `Delete` removes; `Ctrl+A`, `Esc` |
| `Q` lasso tool | Drag a freehand outline to select what it encloses (`Shift` toggles) |
| Rotation handle (⟳ above a selection) | Drag to rotate (whole selection: about centre; partial selection: about the attachment atom/bond point; `Shift` snaps to 15°) |
| `Ctrl+Z` / `Ctrl+Shift+Z`, `Ctrl+Y` | Undo / redo |
| `Ctrl+C` / `Ctrl+X` / `Ctrl+V` | Copy / cut / paste under the cursor. Copy also puts SMILES on the system clipboard; pasting SMILES or Molfile text from other apps draws it |
| `Ctrl+O` / 📂 열기, drag & drop | Open `.mol`, `.sdf`, `.smi`, `.json` |
| SMILES 입력 | Type/paste SMILES (one per line) or a Molfile |
| `Ctrl+S` / ⬇ 내보내기 | MOL, SDF (with formula/MW/SMILES/InChIKey fields), SMILES, JSON, SVG, PNG, copy as text |
| ⟲ ⟳ ⇋ ⇵ buttons | Rotate ±15° / flip the selection (or everything) |
| ✨ 정리 / `Ctrl+Shift+K` | Clean up the selected structure (or everything) |
| `7` arrow tool, ⇌ | Drag to draw a reaction arrow (Shift = free angle); click an arrow to toggle → / ⇌ |
| `8` text tool | Click empty canvas to add text; click a text to edit (empty = delete) |
| 🌙 | Dark mode |
| `E` eraser | Click or drag over atoms/bonds to erase |
| Triple bond | Grows straight (linear sp carbon); making a bond triple straightens terminal substituents |
| Ring tools | Click empty canvas to place, atom for spiro, bond to fuse (dashed preview). Press and drag to turn the ring toward the cursor (15° steps, Shift = free; on a bond, picks the side) |
| Click empty canvas | New bond |
| Click atom | Grow bond in automatic (zig-zag) direction |
| Drag | Bond in 30° steps; drop on an atom to connect |
| Click bond | Cycle single → double → triple (wedge: flip) |
| `1`–`5` | Single / double / triple / wedge / hash tool |
| `Delete` | Delete hovered atom/bond |
| Hover atom + `C N O S P F I B H`, `L`=Cl, `R`=Br | Change element |
| Hover atom + `+` / `-` | Change charge |
| Hover atom + `Enter`, or `A` tool (`6`) | Type a label: `NH2`, `O-`, `OMe`, `COOH`, `Ph`, `Boc`, … |
| Atom buttons / `…` periodic table | Click atom to set element, click empty canvas to place, drag to bond |
| Wheel / right-drag / Space-drag | Zoom / pan |

The single-file build loads RDKit.js from unpkg (needs internet for canonical SMILES); formula and masses are computed locally.
