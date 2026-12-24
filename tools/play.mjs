// Plays the built site in a real browser: a full run on desktop keys, desktop mouse, and phone touch
// in both orientations. Needs Playwright (not a dependency of this repo) and a running server:
//   npx wrangler dev --port 8799 &  node tools/play.mjs http://127.0.0.1:8799/ OUT_DIR
// Set PLAYWRIGHT to the module's path if it isn't installed here, BROWSER to firefox or webkit
// (default chromium), and ONLY to a comma-separated list of the runs below.
import { mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';

const playwright = await import(process.env.PLAYWRIGHT ?? 'playwright').then((m) => m.default ?? m);
const engine = process.env.BROWSER ?? 'chromium';
const [url = 'http://127.0.0.1:8799/', out = 'dist/play'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const [MODE, SCORE, BEST, FLOOR, LIVES] = [0, 1, 2, 3, 4], PAUSED = 3;
const browser = await playwright[engine].launch({
  args: engine === 'chromium' ? ['--autoplay-policy=user-gesture-required'] : [],
  firefoxUserPrefs: { 'media.autoplay.default': 1, 'media.autoplay.blocking_policy': 0 },
});

// Firefox sometimes says this as it shuts the audio thread of a page being left. During play it would be a fault.
const notTeardown = (text) => !/Script terminated by timeout/.test(text);

async function open(name, options) {
  const context = await browser.newContext(options);
  const page = await context.newPage();
  const problems = [];
  let shooting = false;
  page.on('console', (m) => {
    // Playwright adds a style tag for each WebKit screenshot, and the page's CSP rightly refuses it.
    if (shooting && /^Refused to apply a stylesheet/.test(m.text())) return;
    if (m.type() === 'error' || m.type() === 'warning') problems.push(m.text());
  });
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('requestfailed', (r) => problems.push('failed ' + r.url()));
  page.on('request', (r) => { if (/^https?:/.test(r.url()) && new URL(r.url()).origin !== new URL(url).origin) problems.push('third party ' + r.url()); });
  await page.goto(url);
  await page.waitForFunction(() => globalThis.backwall?.read(0) === 1, null, { timeout: 15000 });
  const read = (n) => page.evaluate((k) => backwall.read(k), n);
  const shot = async (tag) => {
    shooting = true;
    await page.screenshot({ path: `${out}/${name}-${tag}.png` });
    shooting = false;
  };
  return { page, read, shot, problems, name };
}

/** Follows the ball inside the page, steering through real DOM events, for `secs` seconds. */
const follow = (page, how, secs) => page.evaluate(([how, secs]) => new Promise((done) => {
  const box = document.getElementById('screen').getBoundingClientRect(), scale = box.height / 224;
  const fire = (type, x, y, id) => (document.elementFromPoint(x, y) ?? document.body).dispatchEvent(new PointerEvent(type, {
    bubbles: true, clientX: x, clientY: y, movementX: 1, pointerId: id, pointerType: how === 'touch' ? 'touch' : 'mouse', button: 0,
  }));
  const key = (type, code) => dispatchEvent(new KeyboardEvent(type, { code, bubbles: true, cancelable: true }));
  const down = new Set();
  const want = (code, on) => { if (on !== down.has(code)) { key(on ? 'keydown' : 'keyup', code); on ? down.add(code) : down.delete(code); } };
  let fx = innerWidth * 0.35, fy = innerHeight * 0.75, armed = true, n = 0, frames = 0, worst = 0, last = performance.now();
  const from = last;
  if (how === 'touch') fire('pointerdown', fx, fy, 1);
  requestAnimationFrame(function go(now) {
    frames++;
    if (frames > 20) worst = Math.max(worst, now - last);
    last = now;
    const b = globalThis.backwall, ms = b.read(12), x = b.read(6) - 1000, y = b.read(7) - 1000;
    const tx = ms < 9e4 ? b.read(10) - 1000 + Math.sin(n * 2.1) * 14 : 0, ty = ms < 9e4 ? b.read(11) - 1000 + Math.cos(n * 1.7) * 9 : 0;
    if (how === 'keys') {
      want('ArrowRight', tx - x > 9); want('ArrowLeft', tx - x < -9); want('ArrowDown', ty - y > 7); want('ArrowUp', ty - y < -7);
    } else if (how === 'mouse') {
      fire('pointermove', box.left + (192 + tx) * scale, box.top + (112 + ty) * scale, 1);
    } else {
      fx += (tx - x) * scale / 1.5 * 0.5; fy += (ty - y) * scale / 1.5 * 0.5;
      document.body.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: fx, clientY: fy, pointerId: 1, pointerType: 'touch' }));
    }
    if (ms > 250) armed = true;
    if ((ms < 60 && armed) || (b.read(13) === 0 && frames % 40 === 0)) {
      armed = false; n++;
      if (how === 'keys') { key('keydown', 'Space'); key('keyup', 'Space'); }
      else if (how === 'mouse') fire('pointerdown', box.left + 9, box.top + 9, 1);
      else { const s = document.getElementById('swing').getBoundingClientRect(); fire('pointerdown', s.x + 40, s.y + 40, 2); fire('pointerup', s.x + 40, s.y + 40, 2); }
    }
    if (now - from < secs * 1000 && b.read(0) === 2) return requestAnimationFrame(go);
    for (const code of [...down]) want(code, false);
    if (how === 'touch') fire('pointerup', fx, fy, 1);
    done({ fps: Math.round(frames / (now - from) * 1000), worstMs: Math.round(worst) });
  });
}), [how, secs]);

async function wholeRun(session, how, begin) {
  const { page, read, shot, problems, name } = session;
  await shot('title');
  await begin();
  await page.waitForFunction(() => backwall.read(0) === 2);
  const early = await follow(page, how, 6);
  await shot('play1');
  await follow(page, how, 14);
  await shot('play2');
  const rate = await follow(page, how, 14);
  await shot('play3');
  const reached = { score: await read(SCORE), floor: await read(FLOOR), lives: await read(LIVES) };
  assert.ok(reached.score > 100, name + ' scored');
  // Pause, resume, then let go of the controls and lose.
  await page.keyboard.press('KeyP');
  await page.waitForFunction(() => backwall.read(0) === 3);
  await shot('paused');
  await page.keyboard.press('KeyP');
  await page.waitForFunction(() => backwall.read(0) === 2);
  // Park the paddle in a corner.
  await page.keyboard.down('ArrowLeft'); await page.keyboard.down('ArrowUp');
  await page.waitForFunction(() => backwall.read(0) === 4, null, { timeout: 180000 });
  await page.keyboard.up('ArrowLeft'); await page.keyboard.up('ArrowUp');
  await page.waitForTimeout(900);
  await shot('over');
  const final = await read(SCORE);
  assert.equal(await read(BEST), final);
  assert.equal(await page.evaluate(() => Number(localStorage.getItem('backwall.best'))), final);
  await begin();
  await page.waitForFunction(() => backwall.read(0) === 2);
  assert.equal(await read(SCORE), 0);
  assert.equal(await read(LIVES), 3);
  assert.deepEqual(problems, []);
  await page.reload();
  await page.waitForFunction(() => globalThis.backwall?.read(0) === 1);
  assert.equal(await read(BEST), final, 'best score survives a reload');
  assert.deepEqual(problems.filter(notTeardown), []);
  console.log(name, 'ok', JSON.stringify({ ...reached, final, early, rate }));
}

const desktop = { viewport: { width: 1280, height: 800 } };
const phone = { viewport: { width: 390, height: 780 }, deviceScaleFactor: 3, hasTouch: true, ...(engine !== 'firefox' && { isMobile: true }) }; // Firefox can't pose as a phone
const only = process.env.ONLY?.split(',');
const runs = {
  async keys() { const s = await open('keys', desktop); await wholeRun(s, 'keys', () => s.page.keyboard.press('Space')); },
  async mouse() { const s = await open('mouse', desktop); await wholeRun(s, 'mouse', () => s.page.mouse.click(640, 300)); },
  async portrait() { const s = await open('portrait', phone); await wholeRun(s, 'touch', () => s.page.touchscreen.tap(190, 600)); },
  async landscape() {
    const s = await open('landscape', { ...phone, viewport: { width: 844, height: 390 } });
    await wholeRun(s, 'touch', () => s.page.touchscreen.tap(400, 300));
  },
  async views() {
    const s = await open('views', desktop);
    await s.page.keyboard.press('Space');
    for (const tag of ['anaglyph', 'side-by-side', 'cross-eyed']) {
      await follow(s.page, 'mouse', 4);
      await s.page.keyboard.press('KeyV');
      await s.page.waitForTimeout(100);
      await s.shot(tag);
    }
    assert.deepEqual(s.problems, []);
    console.log('views ok');
  },
  async sound() {
    const context = await browser.newContext(desktop);
    // Listen in on whatever the page sends to the speakers.
    await context.addInitScript(() => {
      const connect = AudioNode.prototype.connect;
      AudioNode.prototype.connect = function (to, ...rest) {
        if (to instanceof AudioDestinationNode) {
          globalThis.ear = this.context.createAnalyser();
          connect.call(this, globalThis.ear);
        }
        return connect.call(this, to, ...rest);
      };
    });
    const page = await context.newPage();
    await page.goto(url);
    await page.waitForFunction(() => globalThis.backwall?.read(0) === 1);
    assert.equal(await page.evaluate(() => typeof ear), 'undefined', 'no sound before a gesture');
    const peak = () => page.evaluate(async () => {
      let top = 0;
      const data = new Float32Array(ear.fftSize);
      for (let n = 0; n < 40; n++) {
        ear.getFloatTimeDomainData(data);
        for (const v of data) top = Math.max(top, Math.abs(v));
        await new Promise((done) => setTimeout(done, 25));
      }
      return top;
    });
    await page.keyboard.press('Space');
    await page.waitForFunction(() => globalThis.ear);
    const loud = await peak();
    await page.keyboard.press('KeyM');
    await page.waitForTimeout(300);
    const quiet = await peak();
    assert.ok(loud > 0.05 && loud <= 1, 'music plays: ' + loud);
    assert.equal(quiet, 0);
    console.log('sound: peak', loud.toFixed(2), 'muted', quiet);
  },
  async gamepad() {
    const s = await open('gamepad', desktop);
    await s.page.evaluate(() => {
      globalThis.pad = { connected: true, axes: [0, 0], buttons: Array.from({ length: 16 }, () => ({ pressed: false })) };
      navigator.getGamepads = () => [pad];
    });
    const button = (n, pressed) => s.page.evaluate(([n, pressed]) => { pad.buttons[n].pressed = pressed; }, [n, pressed]);
    await button(0, true);
    await s.page.waitForFunction(() => backwall.read(0) === 2);
    await button(0, false);
    await s.page.evaluate(() => { pad.axes[0] = 1; });
    await s.page.waitForFunction(() => backwall.read(6) > 1100);
    await s.shot('serve');
    await button(9, true);
    await s.page.waitForFunction(() => backwall.read(0) === 3);
    console.log('simulated gamepad: ok');
  },
  async calm() {
    const s = await open('calm', { ...desktop, reducedMotion: 'reduce' });
    await s.page.keyboard.press('Space');
    await follow(s.page, 'mouse', 5);
    await s.shot('play');
    assert.deepEqual(s.problems, []);
    console.log('reduced motion: ok');
  },
  async hidden() {
    const s = await open('hidden', desktop);
    await s.page.keyboard.press('Space');
    await s.page.waitForFunction(() => backwall.read(0) === 2);
    await s.page.evaluate(() => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
    assert.equal(await s.read(MODE), PAUSED);
    await s.page.keyboard.press('Space');
    await s.page.waitForFunction(() => backwall.read(0) === 2);
    await follow(s.page, 'mouse', 9);
    await s.page.evaluate(() => dispatchEvent(new Event('blur')));
    const score = await s.read(SCORE);
    assert.ok(score > 0);
    assert.equal(await s.page.evaluate(() => Number(localStorage.getItem('backwall.best'))), score);
    console.log('hidden tab pauses and keeps the best score: ok');
  },
  async full() {
    const s = await open('full', desktop);
    await s.page.keyboard.press('Space');
    await s.page.waitForFunction(() => backwall.read(0) === 2);
    await s.page.keyboard.press('KeyF');
    await s.page.waitForFunction(() => document.fullscreenElement);
    await s.shot('on');
    await s.page.locator('#full').click();
    await s.page.waitForFunction(() => !document.fullscreenElement);
    assert.equal(await s.read(MODE), 2, 'full screen does not interrupt the run');
    assert.deepEqual(s.problems, []);
    console.log('full screen on and off: ok');
  },
  async away() {
    const s = await open('away', desktop);
    await s.page.mouse.click(640, 300);
    await s.page.waitForFunction(() => backwall.read(0) === 2);
    await follow(s.page, 'mouse', 3);
    await s.page.goto(new URL('/robots.txt', url).href);
    await s.page.goBack();
    await s.page.waitForFunction(() => globalThis.backwall?.read(0) >= 1);
    await s.page.keyboard.press('Space');
    await s.page.waitForFunction(() => backwall.read(0) === 2);
    assert.deepEqual(s.problems.filter(notTeardown), []);
    console.log('leaving the page and coming back: ok');
  },
  async broken() {
    const page = await browser.newPage();
    await page.route('**/backwall.wasm*', (route) => route.abort());
    await page.goto(url);
    await page.waitForSelector('#fail:not([hidden])');
    assert.match(await page.textContent('#why'), /didn't load/);
    await page.screenshot({ path: `${out}/broken.png` });
    console.log('message when the wasm is missing: ok');
  },
};
for (const [name, go] of Object.entries(runs)) if (!only || only.includes(name)) await go();
await browser.close();
