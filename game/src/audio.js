// Ember Cirrus Flight — all sound synthesized live with WebAudio.
// Engine putter (two detuned saws through a lowpass), wind (filtered noise
// that swells with airspeed), ring chimes, a touchdown thump and a small
// victory arpeggio. No audio files, no network.

export class FlightAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.engine = null;
    this.windGain = null;
  }

  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return true;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.9;
    this.master.connect(ctx.destination);

    // Engine: fundamental + octave, lowpassed, putter LFO on the gain.
    const oscA = ctx.createOscillator(); oscA.type = 'sawtooth';
    const oscB = ctx.createOscillator(); oscB.type = 'square';
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass'; filter.frequency.value = 420; filter.Q.value = 2;
    const gain = ctx.createGain(); gain.gain.value = 0;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 11;
    const lfoGain = ctx.createGain(); lfoGain.gain.value = 0.012;
    lfo.connect(lfoGain); lfoGain.connect(gain.gain);
    oscA.connect(filter); oscB.connect(filter);
    filter.connect(gain); gain.connect(this.master);
    oscA.start(); oscB.start(); lfo.start();
    this.engine = { oscA, oscB, filter, gain, lfo };

    // Wind: looping white noise through a bandpass.
    const len = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource();
    noise.buffer = buffer; noise.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass'; band.frequency.value = 700; band.Q.value = 0.6;
    this.windGain = ctx.createGain(); this.windGain.gain.value = 0;
    noise.connect(band); band.connect(this.windGain); this.windGain.connect(this.master);
    noise.start();
    return true;
  }

  update(state) {
    if (!this.ctx || !this.engine) return;
    const t = this.ctx.currentTime;
    const flying = state.mode === 'flying';
    const rpm = 52 + state.throttle * 74 + (state.boost ? 26 : 0);
    this.engine.oscA.frequency.setTargetAtTime(rpm, t, 0.08);
    this.engine.oscB.frequency.setTargetAtTime(rpm * 2.02, t, 0.08);
    this.engine.lfo.frequency.setTargetAtTime(7 + state.throttle * 9, t, 0.1);
    this.engine.filter.frequency.setTargetAtTime(300 + state.throttle * 620, t, 0.1);
    this.engine.gain.gain.setTargetAtTime(flying && state.fuel > 0 ? 0.045 + state.throttle * 0.035 : 0, t, 0.12);
    this.windGain.gain.setTargetAtTime(flying ? Math.min(0.09, state.speed / 1400) : 0, t, 0.2);
  }

  tone(freq, dur, type = 'sine', vol = 0.16, when = 0, slideTo = null) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + when;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, t0);
    gain.gain.linearRampToValueAtTime(vol, t0 + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain); gain.connect(this.master);
    osc.start(t0); osc.stop(t0 + dur + 0.05);
  }

  ring(centre) {
    this.tone(880, 0.5, 'sine', 0.18);
    this.tone(1318, 0.6, 'sine', 0.14, 0.07);
    if (centre) this.tone(1760, 0.8, 'triangle', 0.16, 0.14);
  }

  miss() { this.tone(220, 0.4, 'triangle', 0.14, 0, 164); }

  thump(hard) {
    this.tone(hard ? 70 : 92, 0.35, 'sine', 0.3, 0, 42);
    if (hard) this.tone(180, 0.5, 'sawtooth', 0.08, 0, 60);
  }

  victory() {
    [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.7, 'triangle', 0.16, i * 0.13));
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.9;
    return this.muted;
  }
}
