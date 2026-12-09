// Builds MolEdit and inlines JS/CSS into one self-contained HTML file
// (opens directly from disk, no server needed).
// Usage: node scripts/build-single.mjs [outFile]
import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

execSync('npx vite build', { stdio: 'inherit', env: { ...process.env, VITE_RDKIT_CDN: '1' } });

const dist = 'dist';
const assets = readdirSync(join(dist, 'assets'));
let html = readFileSync(join(dist, 'index.html'), 'utf8');

for (const f of assets) {
  const code = readFileSync(join(dist, 'assets', f), 'utf8');
  if (f.endsWith('.js')) {
    html = html.replace(
      new RegExp(`<script[^>]*src="[^"]*${f}"[^>]*></script>`),
      () => `<script type="module">${code.replace(/<\/script/g, '<\\/script')}</script>`,
    );
  } else if (f.endsWith('.css')) {
    html = html.replace(new RegExp(`<link[^>]*href="[^"]*${f}"[^>]*>`), () => `<style>${code}</style>`);
  }
}
// Favicon lives in public/ and would be a broken link outside the server.
html = html.replace(/<link rel="icon"[^>]*>\s*/, '');

const out = process.argv[2] ?? join(dist, 'moledit.html');
writeFileSync(out, html);
console.log(`Single-file build written to ${out} (${(html.length / 1024).toFixed(1)} kB)`);
