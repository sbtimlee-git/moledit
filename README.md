# MolEdit

ChemDraw-like chemical structure editor for the web, built with TypeScript, SVG and (soon) RDKit.js.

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
- [x] Selection (click / Shift / rubber band, drag to move, Delete) & eraser tool
- [ ] Phase 4 — selection, editing, undo/redo
- [ ] Phase 5 — RDKit: formula, molecular weight
- [ ] Phase 6 — import/export (MOL, SDF, SMILES, SVG, PNG)

## Controls

| Action | Result |
|---|---|
| `V` select tool | Click / Shift-click / drag a rectangle; drag selected to move; `Delete` removes; `Ctrl+A`, `Esc` |
| `E` eraser | Click or drag over atoms/bonds to erase |
| Ring tools | Click empty canvas to place, atom for spiro, bond to fuse (dashed preview) |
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
