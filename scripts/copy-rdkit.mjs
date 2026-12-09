// Copies the RDKit.js runtime into public/rdkit so the dev server and
// regular builds can serve it (the single-file build loads it from a CDN).
import { copyFileSync, mkdirSync } from 'node:fs';
mkdirSync('public/rdkit', { recursive: true });
for (const f of ['RDKit_minimal.js', 'RDKit_minimal.wasm']) {
  copyFileSync(`node_modules/@rdkit/rdkit/dist/${f}`, `public/rdkit/${f}`);
}
console.log('RDKit copied to public/rdkit');
