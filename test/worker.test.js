import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';

const get = (path, init) => worker.fetch(new Request('https://ddunk.dev' + path, init), {}, {});
const page = async () => (await get('/')).text();

test('home page is the game', async () => {
  const r = await get('/');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-type'), 'text/html; charset=utf-8');
  const html = await r.text();
  assert.match(html, /<title>BACKWALL/);
  assert.match(html, /<canvas/);
});

test('every file the page names is served, and nothing comes from another origin', async () => {
  const html = await page();
  const own = [...html.matchAll(/"(\/[\w.]+\?v=\w+)"/g)].map((m) => m[1]);
  for (const name of ['backwall.wasm', 'shell.js', 'synth.js', 'style.css', 'icon.svg']) {
    assert.ok(own.some((path) => path.startsWith('/' + name)), name);
  }
  for (const path of own) {
    const r = await get(path);
    assert.equal(r.status, 200, path);
    assert.match(r.headers.get('cache-control'), /immutable/, path);
  }
  const elsewhere = [...html.matchAll(/(?:src|href|data-\w+)="(https?:[^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(elsewhere, ['https://ddunk.dev/']);
});

test('the wasm arrives intact, with its type, and exports the game', async () => {
  const r = await get('/backwall.wasm');
  assert.equal(r.headers.get('content-type'), 'application/wasm');
  const module = await WebAssembly.compile(await r.arrayBuffer());
  assert.deepEqual(WebAssembly.Module.imports(module), []);
  const names = WebAssembly.Module.exports(module).map((e) => e.name);
  for (const name of ['memory', 'bw_init', 'bw_frame', 'bw_press', 'bw_synth_render']) assert.ok(names.includes(name), name);
});

test('scripts, styles and pictures have the right types', async () => {
  const types = { '/shell.js': 'text/javascript', '/synth.js': 'text/javascript', '/style.css': 'text/css', '/icon.svg': 'image/svg+xml', '/og.png': 'image/png' };
  for (const [path, type] of Object.entries(types)) {
    assert.ok((await get(path)).headers.get('content-type').startsWith(type), path);
  }
  const png = new Uint8Array(await (await get('/og.png')).arrayBuffer());
  assert.deepEqual([...png.slice(1, 4)], [...Buffer.from('PNG')]);
});

test('an unpinned or stale file is not cached for good', async () => {
  for (const path of ['/shell.js', '/shell.js?v=old']) {
    assert.equal((await get(path)).headers.get('cache-control'), 'public, max-age=300');
  }
});

test('security headers are on the page and its files', async () => {
  for (const path of ['/', '/shell.js', '/backwall.wasm', '/missing.js']) {
    const { headers } = await get(path);
    assert.equal(headers.get('x-content-type-options'), 'nosniff');
    assert.equal(headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
    assert.equal(headers.get('permissions-policy'), 'geolocation=(), microphone=(), camera=()');
  }
  const csp = (await get('/')).headers.get('content-security-policy');
  assert.match(csp, /default-src 'none'/);
  assert.match(csp, /script-src 'self' 'wasm-unsafe-eval'/);
  assert.doesNotMatch(csp, /unsafe-inline|'unsafe-eval'/);
});

test('health checks and robots.txt answer as before', async () => {
  for (const path of ['/health', '/healthz']) {
    const r = await get(path);
    assert.equal(r.status, 200);
    assert.equal(await r.text(), 'ok');
  }
  assert.equal(await (await get('/robots.txt')).text(), 'User-agent: *\nAllow: /\n');
});

test('other addresses show the page, but a missing file is a 404', async () => {
  const r = await get('/anything');
  assert.equal(r.status, 200);
  assert.equal(await r.text(), await page());
  assert.equal((await get('/nope.wasm')).status, 404);
});

test('HEAD has no body and other methods are refused', async () => {
  const head = await get('/', { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  const post = await get('/', { method: 'POST' });
  assert.equal(post.status, 405);
  assert.equal(post.headers.get('allow'), 'GET, HEAD');
});

test('the page has nothing personal in it', async () => {
  assert.doesNotMatch(await page(), /linkedin|discordapp|github\.com|daniel/i);
});
