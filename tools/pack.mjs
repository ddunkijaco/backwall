// Packs web/ and the built wasm into build/site.js (what the Worker serves) and
// build/backwall.html (the whole game in one file, for trying it without a server).
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const root = new URL('..', import.meta.url);
const read = (path) => readFileSync(new URL(path, root));
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex').slice(0, 12);

const assets = {
  '/backwall.wasm': ['build/backwall.wasm', 'application/wasm'],
  '/shell.js': ['web/shell.js', 'text/javascript; charset=utf-8'],
  '/synth.js': ['web/synth.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['web/style.css', 'text/css; charset=utf-8'],
  '/icon.svg': ['web/icon.svg', 'image/svg+xml'],
  '/og.png': ['web/og.png', 'image/png'],
};

const files = {};
let page = read('web/index.html').toString();
let single = page;
for (const [path, [file, type]] of Object.entries(assets)) {
  const bytes = read(file);
  const version = hash(bytes);
  files[path] = /^text|svg/.test(type) ? { type, version, text: bytes.toString() } : { type, version, base64: bytes.toString('base64') };
  page = page.replaceAll(`"${path}"`, `"${path}?v=${version}"`);
  single = single.replaceAll(`"${path}"`, () => `"data:${type.replace('; ', ';')};base64,${bytes.toString('base64')}"`);
}
files['/'] = { type: 'text/html; charset=utf-8', version: hash(page), text: page };

writeFileSync(new URL('build/site.js', root), `export const files = ${JSON.stringify(files)};\n`);
writeFileSync(new URL('build/backwall.html', root), single);
console.log(`wasm ${read('build/backwall.wasm').length} bytes, site.js and backwall.html written`);
