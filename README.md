# BACKWALL

An original arcade game in the style of early-90s red-and-black stereo handhelds, written in
[Blood](https://blood-lang.org). Play it at https://ddunk.dev/.

You hold a paddle at the mouth of a shaft. Return the ball, swing as it lands to smash it through the
bricks, break the core on the back wall and fall through to the next floor. Each floor is built from
the run's seed, and you steer to one of two upgrades on every drop.

![Floor 2: a paddle, the ball, floating bricks and the core](docs/gameplay.png)

| | Move | Swing | Other |
|---|---|---|---|
| Keyboard and mouse | arrows, WASD or mouse | space, Enter, Z, X or click | P pause, V 3D view, M sound, F full screen |
| Touch | drag anywhere | tap with another finger, or the SWING button | buttons on the page |
| Gamepad | stick or D-pad | A (any face button) | Start pause, Select 3D view |

3D views: off, red/cyan glasses, side by side, cross-eyed. All but "off" draw a true left and right
picture, with each object shifted by its own depth.

## Where things are

- `game/`: the game in [Blood](https://blood-lang.org), compiled to WebAssembly. `sim` has the rules,
  `chamber` builds floors, `perk` lists upgrades, `gfx`/`font`/`view`/`fx` draw, `synth` makes all the
  sound, `bot` plays the title-screen demo, `app` runs the screens and the clock, and `page` lists the
  functions the page can call. `*_tests.blood` are the tests.
- `web/`: the page. `shell.js` loads the wasm, copies pixels to the canvas and passes input in;
  `synth.js` copies samples in the audio thread. WebAssembly can't reach those browser APIs itself.
- `src/worker.js`: the HTTP side. `/health`, `/healthz` and `/robots.txt` are plain text; any other
  address without a file extension shows the page.
- `tools/pack.mjs` turns `web/` and the wasm into `build/site.js` (what the Worker serves) and
  `build/backwall.html` (the whole game in one file you can open directly).

## Build and test

Needs Linux x86-64 with AVX2, Node 22+, and LLVM 19+ (`tools/install-llvm.sh`). Clang 18
fails on Blood's WebAssembly output.

```sh
tools/install-toolchain.sh ~/blood-0.0.20 && export PATH="$HOME/blood-0.0.20:$PATH"
npm run build    # Blood check, lint, tests and compile, then pack
npm test         # the Worker's responses
npx wrangler@4.157.0 dev
```

`build/` is not committed. The build is pinned to Blood 0.0.20, because Blood is pre-alpha and new
versions can break old code. `tools/play.mjs` plays full runs with keys, mouse,
touch and a simulated gamepad, in Chromium or, with `BROWSER=firefox` or `BROWSER=webkit`, in those. It
needs Playwright.

## Deploy

`src/worker.js` runs as a Cloudflare Worker: `npx wrangler@4.157.0 deploy` publishes `build/` under the
name in `wrangler.toml`. This repo has no CI and doesn't publish https://ddunk.dev/.

## License

[MIT](LICENSE)
