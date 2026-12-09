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
- [ ] Phase 2 — atom & functional group labels
- [ ] Phase 3 — ring templates
- [ ] Phase 4 — selection, editing, undo/redo
- [ ] Phase 5 — RDKit: formula, molecular weight
- [ ] Phase 6 — import/export (MOL, SDF, SMILES, SVG, PNG)

## Controls

| Action | Result |
|---|---|
| Click empty canvas | New bond |
| Click atom | Grow bond in automatic (zig-zag) direction |
| Drag | Bond in 30° steps; drop on an atom to connect |
| Click bond | Cycle single → double → triple (wedge: flip) |
| `1`–`5` | Single / double / triple / wedge / hash tool |
| `Delete` | Delete hovered atom/bond |
| Wheel / right-drag / Space-drag | Zoom / pan |
