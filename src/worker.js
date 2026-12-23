// Serves the game. `../build/site.js` is made by `npm run build`: it holds every file as text or
// base64, so the Worker needs no asset binding and the tests can import it as it ships.
import { files } from '../build/site.js';

const SECURITY = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'geolocation=(), microphone=(), camera=()',
};
// Everything comes from this origin. 'wasm-unsafe-eval' allows compiling WebAssembly, not eval().
const CSP = [
  "default-src 'none'", "script-src 'self' 'wasm-unsafe-eval'", "style-src 'self'", "img-src 'self'",
  "connect-src 'self'", "worker-src 'self'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
].join('; ');

const bodies = new Map(Object.entries(files).map(([path, { text, base64 }]) => [
  path, text ?? Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)),
]));

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const plain = { headers: { 'content-type': 'text/plain' } };
    if (url.pathname === '/health' || url.pathname === '/healthz') return new Response('ok', plain);
    if (url.pathname === '/robots.txt') return new Response('User-agent: *\nAllow: /\n', plain);
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method Not Allowed', { status: 405, headers: { allow: 'GET, HEAD' } });
    }
    // Any other address without a file extension shows the page, as this site always has.
    const path = files[url.pathname] ? url.pathname : /\.\w+$/.test(url.pathname) ? null : '/';
    if (path === null) return new Response('Not Found', { status: 404, headers: { ...SECURITY, 'content-type': 'text/plain' } });
    const { type, version } = files[path];
    const headers = { ...SECURITY, 'content-type': type };
    if (path === '/') {
      headers['content-security-policy'] = CSP;
      headers['cache-control'] = url.pathname === '/' ? 'public, max-age=300, s-maxage=600' : 'public, max-age=60';
    } else {
      // The page asks for `?v=<hash>`, so that exact copy can be kept for good.
      const pinned = url.searchParams.get('v') === version;
      headers['cache-control'] = pinned ? 'public, max-age=31536000, immutable' : 'public, max-age=300';
    }
    return new Response(request.method === 'HEAD' ? null : bodies.get(path), { headers });
  },
};
