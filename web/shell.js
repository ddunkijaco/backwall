// The thin layer between the browser and the game. The game itself (rules, drawing, sound) is the
// Blood module; this file loads it, shows its pixels, and hands it input. It stays in JavaScript
// because WebAssembly can't reach the canvas, input events, WebAudio or localStorage by itself.
const $ = (id) => document.getElementById(id);
const W = 384, H = 224, PIXELS = W * H;
const canvas = $('screen');
const PLAY = 2, PAUSED = 3, OVER = 4;
const VIEWS = ['off', 'red/cyan', 'side by side', 'cross-eyed'];

const store = {
  get(key) { try { return localStorage.getItem('backwall.' + key); } catch { return null; } },
  set(key, value) { try { localStorage.setItem('backwall.' + key, value); } catch { /* private mode: play on without saving */ } },
};

function fail(why) {
  $('why').textContent = why;
  $('fail').hidden = false;
  document.body.classList.remove('playing');
}
$('reload').onclick = () => location.reload();

async function start() {
  if (typeof WebAssembly !== 'object') throw new Error('no wasm');
  const reply = await fetch(document.body.dataset.wasm);
  if (!reply.ok) throw new Error('HTTP ' + reply.status);
  const bytes = await reply.arrayBuffer();
  const { instance } = await WebAssembly.instantiate(bytes, {});
  run(instance.exports, bytes);
}

function run(game, bytes) {
  game.__wasm_call_ctors?.();
  const room = (size) => {
    const at = game.blood_alloc(size, 16) >>> 0;
    if (!at) throw new Error('out of memory');
    return at;
  };
  const app = room(game.bw_app_size()), left = room(PIXELS), right = room(PIXELS), out = room(PIXELS * 2 * 4);
  const seed = crypto.getRandomValues(new Uint32Array(1))[0];
  game.bw_init(app, 1, seed, Math.min(Number(store.get('best')) || 0, 0xffffffff));
  const read = (what) => game.bw_read(app, 1, what) >>> 0;

  // ---- options
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  let device = matchMedia('(pointer: coarse)').matches ? 1 : 0;
  let view = Math.min(Number(store.get('view')) || 0, VIEWS.length - 1);
  let muted = store.get('muted') === '1';
  function applyOptions() {
    game.bw_options(app, 1, view, device, calm.matches ? 1 : 0);
    document.body.classList.toggle('touch', device === 1);
    $('view').textContent = '3D: ' + VIEWS[view];
    $('mute').textContent = 'Sound: ' + (muted ? 'off' : 'on');
    $('mute').setAttribute('aria-pressed', String(muted));
    fit();
  }
  function use(next) { if (device !== next) { device = next; applyOptions(); } }
  function nextView() { view = (view + 1) % VIEWS.length; store.set('view', view); applyOptions(); }
  function toggleMute() { muted = !muted; store.set('muted', muted ? '1' : '0'); applyOptions(); }
  function togglePause() { if (read(0) === PAUSED) press(); else game.bw_pause(app, 1); }
  function toggleFull() {
    if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.().catch(() => {});
  }

  // ---- picture
  const pen = canvas.getContext('2d', { alpha: false });
  let scale = 1; // CSS pixels per game pixel
  function fit() {
    const wide = view >= 2 ? W * 2 : W;
    const landscape = innerWidth > innerHeight;
    const side = device === 1 && landscape && view < 2 ? 184 : 0;
    const below = device === 1 ? (landscape ? 0 : 210) : 60;
    const ratio = devicePixelRatio || 1;
    let zoom = Math.min((innerWidth - side) * ratio / wide, (innerHeight - below) * ratio / H);
    // Whole multiples keep pixels square. On dense screens the unevenness can't be seen, so fill.
    if (ratio < 2 && zoom >= 1) zoom = Math.floor(zoom);
    scale = zoom / ratio;
    canvas.style.width = wide * scale + 'px';
    canvas.style.height = H * scale + 'px';
  }
  addEventListener('resize', fit);

  // ---- sound: a second copy of the module, running in the audio thread
  let audio = null, synth = null;
  function wakeSound() {
    if (!audio) {
      const Context = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!Context) return;
      audio = new Context({ latencyHint: 'interactive' });
      audio.audioWorklet?.addModule(document.body.dataset.synth).then(() => {
        synth = new AudioWorkletNode(audio, 'backwall-synth', { numberOfInputs: 0, outputChannelCount: [2], processorOptions: { bytes } });
        synth.connect(audio.destination);
      }).catch(() => { /* the game is fine without sound */ });
    }
    if (audio.state !== 'running' && !document.hidden) audio.resume().catch(() => {});
  }
  let mix = '';
  function sendSound() {
    const codes = [];
    for (let code; (code = game.bw_next_sound(app, 1) >>> 0);) codes.push(code);
    if (!synth) return;
    const level = read(5), floor = read(3), volume = muted ? 0 : 1;
    const now = `${level},${floor},${volume}`;
    if (codes.length || now !== mix) synth.port.postMessage({ codes, level, floor, volume });
    mix = now;
  }

  // ---- input
  function press() { wakeSound(); game.bw_press(app, 1); }
  const held = new Set();
  const KEYS = {
    ArrowLeft: 'l', KeyA: 'l', ArrowRight: 'r', KeyD: 'r', ArrowUp: 'u', KeyW: 'u', ArrowDown: 'd', KeyS: 'd',
    Space: 'swing', Enter: 'swing', KeyZ: 'swing', KeyX: 'swing',
    KeyP: togglePause, Escape: togglePause, KeyM: toggleMute, KeyV: nextView, KeyF: toggleFull,
  };
  let pointing = false, aimX = 0, aimY = 0;
  addEventListener('keydown', (event) => {
    const key = KEYS[event.code];
    if (!key || event.ctrlKey || event.metaKey || event.altKey) return;
    if (key === 'swing' && event.target instanceof HTMLButtonElement) return; // let it work the button
    event.preventDefault();
    if (event.repeat) return;
    wakeSound();
    if (typeof key === 'function') return key();
    use(0);
    if (key === 'swing') return press();
    held.add(event.code);
    pointing = false;
  });
  addEventListener('keyup', (event) => held.delete(event.code));

  let thumb = null, lastX = 0, lastY = 0;
  function clampAim() {
    aimX = Math.max(-150, Math.min(150, aimX));
    aimY = Math.max(-84, Math.min(84, aimY));
  }
  addEventListener('pointerdown', (event) => {
    wakeSound();
    if (event.target.closest('nav, #fail')) return;
    const touch = event.pointerType !== 'mouse';
    if (!touch && event.button !== 0) return;
    use(touch ? 1 : 0);
    if (touch && thumb === null && event.target !== $('swing')) {
      thumb = event.pointerId;
      [lastX, lastY] = [event.clientX, event.clientY];
      [aimX, aimY] = [read(6) - 1000, read(7) - 1000];
      pointing = true;
    }
    if (event.target === $('swing')) $('swing').classList.add('down');
    press();
  });
  addEventListener('pointermove', (event) => {
    if (event.pointerType === 'mouse') {
      if (!event.movementX && !event.movementY) return;
      // The paddle's plane is drawn one unit to the pixel, so the paddle sits under the cursor.
      const box = canvas.getBoundingClientRect();
      const x = (event.clientX - box.left) / scale;
      [aimX, aimY] = [(view >= 2 ? x % W : x) - W / 2, (event.clientY - box.top) / scale - H / 2];
      pointing = true;
    } else if (event.pointerId === thumb) {
      // A finger drags the paddle from wherever it is, so it never covers the ball.
      aimX += (event.clientX - lastX) / scale * 1.5;
      aimY += (event.clientY - lastY) / scale * 1.5;
      [lastX, lastY] = [event.clientX, event.clientY];
    }
    clampAim();
  });
  const lift = (event) => {
    if (event.pointerId === thumb) thumb = null;
    $('swing').classList.remove('down');
    wakeSound(); // iOS only allows sound from here
  };
  addEventListener('pointerup', lift);
  addEventListener('pointercancel', lift);
  addEventListener('contextmenu', (event) => event.preventDefault());

  let padWas = {};
  function readPad() {
    const pad = [...(navigator.getGamepads?.() ?? [])].find((p) => p?.connected);
    if (!pad) return null;
    const down = (n) => !!pad.buttons[n]?.pressed;
    const now = { swing: [0, 1, 2, 3, 5, 7].some(down), pause: down(9), view: down(8) };
    let x = pad.axes[0] || 0, y = pad.axes[1] || 0;
    if (Math.hypot(x, y) < 0.18) x = y = 0;
    x += down(15) - down(14);
    y += down(13) - down(12);
    if (x || y || now.swing) { use(2); pointing = false; }
    if (now.swing && !padWas.swing) press();
    if (now.pause && !padWas.pause) togglePause();
    if (now.view && !padWas.view) nextView();
    padWas = now;
    return { x, y };
  }

  for (const [id, act] of [['pause', togglePause], ['view', nextView], ['mute', toggleMute], ['full', toggleFull]]) {
    $(id).onclick = (event) => { act(); if (event.detail) $(id).blur(); };
  }
  $('full').hidden = !document.fullscreenEnabled;

  function rest() {
    // Leaving mid-run still counts toward the best score.
    if ([PLAY, PAUSED].includes(read(0)) && read(1) > read(2)) store.set('best', read(1));
    held.clear();
    thumb = null;
    game.bw_pause(app, 1);
  }
  addEventListener('blur', rest);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { rest(); audio?.suspend().catch(() => {}); } else if (audio) audio.resume().catch(() => {});
  });
  calm.addEventListener?.('change', applyOptions);

  // ---- the loop
  let last = performance.now(), mode = 0;
  function frame(now) {
    const pad = readPad();
    const has = (way) => [...held].some((code) => KEYS[code] === way);
    const x = has('r') - has('l') + (pad?.x ?? 0), y = has('d') - has('u') + (pad?.y ?? 0);
    game.bw_steer(app, 1, x, y, pointing ? 1 : 0, aimX, aimY);
    let width;
    try {
      width = game.bw_frame(app, 1, left, PIXELS, right, PIXELS, out, PIXELS * 2, now - last);
    } catch (error) {
      console.error(error);
      audio?.suspend().catch(() => {});
      return fail('The game hit a fault and stopped. Your best score is safe.');
    }
    last = now;
    if (canvas.width !== width) canvas.width = width;
    pen.putImageData(new ImageData(new Uint8ClampedArray(game.memory.buffer, out, width * H * 4), width, H), 0, 0);
    sendSound();
    const was = mode;
    mode = read(0);
    if (mode !== was) {
      document.body.classList.toggle('playing', mode === PLAY);
      $('pause').textContent = mode === PAUSED ? 'Resume' : 'Pause';
      if (mode === OVER) {
        store.set('best', read(2));
        $('status').textContent = `Game over. Score ${read(1)}, floor ${read(3)}. Best ${read(2)}.`;
      }
    }
    requestAnimationFrame(frame);
  }
  applyOptions();
  requestAnimationFrame(frame);
  // For the browser test, which plays the game through the same calls.
  globalThis.backwall = { read, press };
}

start().catch((error) => {
  console.error(error);
  fail(typeof WebAssembly === 'object'
    ? "The game didn't load. Check your connection and try again. If that doesn't help, this browser may be too old to run it."
    : "This browser can't run WebAssembly, which the game is built on. A current version of Chrome, Firefox or Safari will work.");
});
