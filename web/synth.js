// Runs the Blood synth in the audio thread. It only copies samples: every one is computed in Blood.
class BackwallSynth extends AudioWorkletProcessor {
  constructor({ processorOptions }) {
    super();
    const game = new WebAssembly.Instance(new WebAssembly.Module(processorOptions.bytes), {}).exports;
    game.__wasm_call_ctors?.();
    this.game = game;
    this.frames = 0;
    this.synth = game.blood_alloc(game.bw_synth_size(), 16) >>> 0;
    game.bw_synth_init(this.synth, 1, sampleRate);
    this.port.onmessage = ({ data }) => {
      for (const code of data.codes) game.bw_synth_play(this.synth, 1, code);
      game.bw_synth_mix(this.synth, 1, data.level, data.floor, data.volume);
    };
  }

  process(_inputs, [[left, right]]) {
    const { game } = this, n = left.length;
    if (n > this.frames) {
      this.l = game.blood_alloc(n * 4, 16) >>> 0;
      this.r = game.blood_alloc(n * 4, 16) >>> 0;
      this.frames = n;
    }
    game.bw_synth_render(this.synth, 1, this.l, n, this.r, n);
    left.set(new Float32Array(game.memory.buffer, this.l, n));
    right?.set(new Float32Array(game.memory.buffer, this.r, n));
    return true;
  }
}
registerProcessor('backwall-synth', BackwallSynth);
