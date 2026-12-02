// SOLSTICE GP — procedural Web Audio.
// No audio files: the engine is two detuned oscillators through a low-pass
// filter tracking rpm, tyre squeal is band-passed noise tracking lateral
// slip, and every beep, chime and fanfare is scheduled oscillator notes.
// The context is created lazily on the first user gesture (browser policy).

export class EngineAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.master = null;
    this.engineOscA = null;
    this.engineOscB = null;
    this.engineFilter = null;
    this.engineGain = null;
    this.noiseSource = null;
    this.noiseFilter = null;
    this.noiseGain = null;
  }

  ensureContext() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return this.ctx;
    }
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return null;
    const ctx = new AudioCtor();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.5;
    this.master.connect(ctx.destination);

    // Engine voice.
    this.engineOscA = ctx.createOscillator();
    this.engineOscA.type = 'sawtooth';
    this.engineOscB = ctx.createOscillator();
    this.engineOscB.type = 'square';
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.Q.value = 2.5;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineOscA.connect(this.engineFilter);
    this.engineOscB.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.master);
    this.engineOscA.start();
    this.engineOscB.start();

    // Tyre / wind noise voice.
    const buffer = ctx.createBuffer(1, ctx.sampleRate * 1.2, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    this.noiseSource = ctx.createBufferSource();
    this.noiseSource.buffer = buffer;
    this.noiseSource.loop = true;
    this.noiseFilter = ctx.createBiquadFilter();
    this.noiseFilter.type = 'bandpass';
    this.noiseFilter.frequency.value = 900;
    this.noiseFilter.Q.value = 1.6;
    this.noiseGain = ctx.createGain();
    this.noiseGain.gain.value = 0;
    this.noiseSource.connect(this.noiseFilter);
    this.noiseFilter.connect(this.noiseGain);
    this.noiseGain.connect(this.master);
    this.noiseSource.start();
    return ctx;
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(muted ? 0 : 0.5, this.ctx.currentTime, 0.05);
    }
    return this.muted;
  }

  // Continuous voices, called every frame while racing.
  updateEngine(state, tone = 1) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const rpmFrac = Math.min(1, Math.max(0, (state.rpm - 1100) / 7100));
    const base = (55 + rpmFrac * 165) * tone;
    this.engineOscA.frequency.setTargetAtTime(base, t, 0.03);
    this.engineOscB.frequency.setTargetAtTime(base * 1.5 + 3, t, 0.03);
    this.engineFilter.frequency.setTargetAtTime(320 + rpmFrac * 2100 + (state.boosting ? 700 : 0), t, 0.05);
    const throttleGlow = Math.abs(state.speed) > 0.5 ? 0.05 + rpmFrac * 0.075 : 0.028;
    this.engineGain.gain.setTargetAtTime(throttleGlow, t, 0.06);

    const slip = Math.abs(state.lateralSpeed);
    const squeal = state.drifting || slip > 2.6 ? Math.min(0.11, 0.03 + slip * 0.014) : 0;
    const gravel = state.surface === 'gravel' && Math.abs(state.speed) > 4 ? 0.05 : 0;
    this.noiseFilter.frequency.setTargetAtTime(state.surface === 'gravel' ? 420 : 850 + slip * 60, t, 0.05);
    this.noiseGain.gain.setTargetAtTime(Math.max(squeal, gravel), t, 0.05);
  }

  stopEngine() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.engineGain.gain.setTargetAtTime(0, t, 0.05);
    this.noiseGain.gain.setTargetAtTime(0, t, 0.05);
  }

  beep(freq = 440, durMs = 160, type = 'square', gain = 0.16, whenMs = 0) {
    const ctx = this.ensureContext();
    if (!ctx || this.muted) return;
    const t = ctx.currentTime + whenMs / 1000;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + durMs / 1000);
    osc.connect(g);
    g.connect(this.master);
    osc.start(t);
    osc.stop(t + durMs / 1000 + 0.02);
  }

  startLampBeep() { this.beep(392, 180, 'square', 0.15); }
  goBeep() { this.beep(784, 420, 'square', 0.18); }
  lapChime() { this.beep(660, 120, 'sine', 0.14); this.beep(990, 200, 'sine', 0.12, 110); }
  contactScrape() { this.beep(140, 90, 'sawtooth', 0.1); }
  boostWhoosh() { this.beep(220, 300, 'sawtooth', 0.05); this.beep(440, 300, 'sawtooth', 0.04, 60); }

  finishFanfare() {
    const notes = [523, 659, 784, 1047];
    notes.forEach((freq, i) => this.beep(freq, 260, 'triangle', 0.16, i * 150));
    this.beep(1319, 520, 'triangle', 0.14, 640);
  }
}
