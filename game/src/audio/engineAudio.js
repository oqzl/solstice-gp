// SOLSTICE GP — procedural Web Audio.
// Every sound is synthesized: the engine is two detuned oscillators
// through a low-pass filter tracking rpm, tyre squeal is band-passed
// noise, and the beeps, chimes and fanfare are scheduled oscillator
// envelopes. No audio files, no network.

export class EngineAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.started = false;
  }

  start() {
    if (this.started) return;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    this.ctx = new Ctx();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.5;
    this.master.connect(this.ctx.destination);

    // Engine: saw + square oscillators, low-pass follows rpm.
    this.engineOscA = this.ctx.createOscillator();
    this.engineOscA.type = 'sawtooth';
    this.engineOscB = this.ctx.createOscillator();
    this.engineOscB.type = 'square';
    this.engineFilter = this.ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 420;
    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0.0;
    this.engineOscA.connect(this.engineFilter);
    this.engineOscB.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.master);
    this.engineOscA.start();
    this.engineOscB.start();

    // Tyre squeal: looped noise buffer through a band-pass.
    const noiseLen = this.ctx.sampleRate * 1.2;
    const noiseBuf = this.ctx.createBuffer(1, noiseLen, this.ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < noiseLen; i += 1) data[i] = Math.random() * 2 - 1;
    this.noiseSource = this.ctx.createBufferSource();
    this.noiseSource.buffer = noiseBuf;
    this.noiseSource.loop = true;
    this.skidFilter = this.ctx.createBiquadFilter();
    this.skidFilter.type = 'bandpass';
    this.skidFilter.frequency.value = 880;
    this.skidFilter.Q.value = 6;
    this.skidGain = this.ctx.createGain();
    this.skidGain.gain.value = 0;
    this.noiseSource.connect(this.skidFilter);
    this.skidFilter.connect(this.skidGain);
    this.skidGain.connect(this.master);
    this.noiseSource.start();
    this.noiseBuffer = noiseBuf;
    this.started = true;
  }

  setEngine(rpmRatio, throttle, speedRatio) {
    if (!this.started || this.muted) return;
    const t = this.ctx.currentTime;
    const freq = 52 + rpmRatio * 218;
    this.engineOscA.frequency.setTargetAtTime(freq, t, 0.03);
    this.engineOscB.frequency.setTargetAtTime(freq * 0.5 + 3, t, 0.03);
    this.engineFilter.frequency.setTargetAtTime(360 + rpmRatio * 2100 + throttle * 500, t, 0.05);
    this.engineGain.gain.setTargetAtTime(0.05 + throttle * 0.075 + speedRatio * 0.03, t, 0.06);
  }

  setSkid(amount) {
    if (!this.started || this.muted) return;
    const t = this.ctx.currentTime;
    this.skidGain.gain.setTargetAtTime(Math.min(0.16, amount * 0.16), t, 0.05);
    this.skidFilter.frequency.setTargetAtTime(760 + amount * 420, t, 0.05);
  }

  blip(freq, dur, type = 'square', gain = 0.12, when = 0) {
    if (!this.started || this.muted) return;
    const t = this.ctx.currentTime + when;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g);
    g.connect(this.master);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  beep(final) {
    this.blip(final ? 880 : 440, final ? 0.42 : 0.16, 'square', 0.14);
  }

  lapChime() {
    this.blip(660, 0.14, 'sine', 0.12);
    this.blip(990, 0.22, 'sine', 0.12, 0.1);
  }

  scrape() {
    if (!this.started || this.muted) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 1800;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.16, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.master);
    src.start(t);
    src.stop(t + 0.25);
  }

  boostWhoosh() {
    this.blip(220, 0.5, 'sawtooth', 0.05);
    this.blip(440, 0.5, 'sawtooth', 0.04, 0.05);
  }

  fanfare() {
    const notes = [523, 659, 784, 1046, 784, 1046];
    notes.forEach((freq, i) => {
      this.blip(freq, 0.34, 'triangle', 0.14, i * 0.13);
    });
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.5;
    return this.muted;
  }
}
