// SOLSTICE GP — procedural Web Audio.
// Every sound is synthesized: the engine is two detuned oscillators
// through a low-pass filter tracking rpm, tyre squeal is band-passed
// noise, the beeps, chimes and fanfare are scheduled oscillator
// envelopes, and the music is two composed loops (garage and race)
// played by a lookahead scheduler. No audio files, no network.

export class EngineAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.started = false;
    this.musicMode = null;
    this.musicStep = 0;
    this.musicNextTime = 0;
    this.musicTimer = null;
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

    // Wind rush: a second pass over the same noise buffer, low-passed,
    // swelling with road speed. Faded inside setEngine.
    this.windSource = this.ctx.createBufferSource();
    this.windSource.buffer = noiseBuf;
    this.windSource.loop = true;
    this.windSource.playbackRate.value = 0.7;
    this.windFilter = this.ctx.createBiquadFilter();
    this.windFilter.type = 'lowpass';
    this.windFilter.frequency.value = 480;
    this.windGain = this.ctx.createGain();
    this.windGain.gain.value = 0;
    this.windSource.connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.master);
    this.windSource.start();

    // Music bus: the scheduler fades this in and out per mode.
    this.musicGain = this.ctx.createGain();
    this.musicGain.gain.value = 0;
    this.musicGain.connect(this.master);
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
    this.windGain.gain.setTargetAtTime(speedRatio * speedRatio * 0.11, t, 0.09);
    this.windFilter.frequency.setTargetAtTime(320 + speedRatio * 700, t, 0.09);
  }

  setSkid(amount, drifting = false) {
    if (!this.started || this.muted) return;
    const t = this.ctx.currentTime;
    // A held drift screams higher than a momentary slide.
    this.skidGain.gain.setTargetAtTime(Math.min(drifting ? 0.19 : 0.16, amount * 0.16), t, 0.05);
    this.skidFilter.frequency.setTargetAtTime(760 + amount * 420 + (drifting ? 520 : 0), t, 0.05);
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

  // Rising sting for a place gained: three notes climbing, the last
  // one held a beat longer.
  positionUp() {
    this.blip(587, 0.1, 'triangle', 0.13);
    this.blip(740, 0.1, 'triangle', 0.13, 0.07);
    this.blip(880, 0.24, 'triangle', 0.15, 0.14);
    this.blip(1175, 0.2, 'sine', 0.07, 0.14);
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

  // Menu feedback: a tick for any button or card, a two-note chirp
  // when a race actually starts.
  uiClick() {
    this.blip(1250, 0.05, 'square', 0.045);
  }

  uiConfirm() {
    this.blip(880, 0.07, 'square', 0.06);
    this.blip(1318, 0.12, 'square', 0.06, 0.06);
  }

  // Air rushing past as cars swap places: the band sweep runs up
  // when the player passes a rival, down when the player is passed.
  whoosh(passed = false) {
    if (!this.started || this.muted) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 1.1;
    filter.frequency.setValueAtTime(passed ? 2400 : 480, t);
    filter.frequency.exponentialRampToValueAtTime(passed ? 480 : 2400, t + 0.3);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(passed ? 0.1 : 0.2, t + 0.09);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.master);
    src.start(t);
    src.stop(t + 0.4);
  }

  // A real impact: low sine drop plus a dull noise burst, throttled
  // so a grinding contact does not machine-gun it.
  thud() {
    if (!this.started || this.muted) return;
    const t = this.ctx.currentTime;
    if (this.lastThud && t - this.lastThud < 0.25) return;
    this.lastThud = t;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(96, t);
    osc.frequency.exponentialRampToValueAtTime(34, t + 0.18);
    const og = this.ctx.createGain();
    og.gain.setValueAtTime(0.5, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
    osc.connect(og);
    og.connect(this.master);
    osc.start(t);
    osc.stop(t + 0.22);
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 320;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.3, t);
    ng.gain.exponentialRampToValueAtTime(0.001, t + 0.13);
    src.connect(filter);
    filter.connect(ng);
    ng.connect(this.master);
    src.start(t);
    src.stop(t + 0.16);
  }

  fanfare() {
    const notes = [523, 659, 784, 1046, 784, 1046];
    notes.forEach((freq, i) => {
      this.blip(freq, 0.34, 'triangle', 0.14, i * 0.13);
    });
  }

  // --- Music ------------------------------------------------------------
  // Two composed loops in A minor, one scheduler. A bar is 16 steps;
  // each loop is 4 bars (64 steps) over the roots A, A, F, G.
  // Garage: 92 BPM pads and a soft triangle arp. Race: 132 BPM
  // four-on-the-floor kick, hats, claps, an 8th-note bass that hops
  // the octave, and a square arp that only speaks in bars 2 and 4.

  setMusic(mode) {
    if (!this.started) return;
    if (mode === this.musicMode) return;
    this.musicMode = mode;
    const t = this.ctx.currentTime;
    if (!mode) {
      this.musicGain.gain.setTargetAtTime(0, t, 0.15);
      if (this.musicTimer) { clearInterval(this.musicTimer); this.musicTimer = null; }
      return;
    }
    this.musicStep = 0;
    this.musicNextTime = t + 0.08;
    this.musicGain.gain.setTargetAtTime(mode === 'race' ? 0.30 : 0.20, t, 0.4);
    if (!this.musicTimer) {
      this.musicTimer = setInterval(() => this.scheduleMusic(), 30);
    }
  }

  scheduleMusic() {
    if (!this.musicMode || !this.ctx) return;
    const bpm = this.musicMode === 'race' ? 132 : 92;
    const stepDur = 60 / bpm / 4;
    while (this.musicNextTime < this.ctx.currentTime + 0.18) {
      this.playStep(this.musicStep, this.musicNextTime, stepDur);
      this.musicStep = (this.musicStep + 1) % 64;
      this.musicNextTime += stepDur;
    }
  }

  tone(freq, t, dur, type, gain, glideTo = null) {
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (glideTo) osc.frequency.exponentialRampToValueAtTime(glideTo, t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g);
    g.connect(this.musicGain);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  noiseHit(t, dur, freq, type, gain, q = 1) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.playbackRate.value = 0.9 + Math.random() * 0.2;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    filter.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.musicGain);
    src.start(t);
    src.stop(t + dur + 0.05);
  }

  playStep(step, t, stepDur) {
    const bar = Math.floor(step / 16);
    const s16 = step % 16;
    const roots = [55, 55, 43.65, 49]; // A1 A1 F1 G1
    const root = roots[bar];
    if (this.musicMode === 'race') {
      // Kick on the quarters, clap on 2 and 4, hats offbeat + ghosts.
      if (s16 % 4 === 0) this.tone(120, t, 0.14, 'sine', 0.50, 38);
      if (s16 === 4 || s16 === 12) this.noiseHit(t, 0.12, 1700, 'bandpass', 0.20, 1.2);
      if (s16 % 4 === 2) this.noiseHit(t, 0.05, 7000, 'highpass', 0.10);
      else if (s16 % 2 === 1) this.noiseHit(t, 0.03, 8000, 'highpass', 0.035);
      // Bass on the 8ths, octave hop on the off 8ths.
      if (s16 % 2 === 0) {
        const hop = s16 % 4 === 2;
        this.tone(root * (hop ? 4 : 2), t, stepDur * 1.8, 'sawtooth', 0.16);
      }
      // Arp in bars 2 and 4: A minor pentatonic climbing.
      if (bar % 2 === 1) {
        const arp = [220, 261.63, 329.63, 392, 440, 392, 329.63, 261.63];
        this.tone(arp[s16 % 8], t, stepDur * 1.4, 'square', 0.045);
      }
    } else {
      // Garage: a soft pad at the bar's head and a triangle arp on 8ths.
      const chords = [
        [110, 220, 261.63, 329.63], // Am
        [110, 220, 261.63, 329.63],
        [87.31, 174.61, 220, 261.63], // F
        [98, 196, 246.94, 293.66], // G
      ];
      const chord = chords[bar];
      if (s16 === 0) {
        for (const f of chord) this.tone(f, t, stepDur * 15, 'triangle', 0.035);
        this.tone(chord[0] / 2, t, stepDur * 15, 'sine', 0.06);
      }
      if (s16 % 2 === 0) {
        const seq = [1, 2, 3, 2, 1, 2, 3, 3];
        this.tone(chord[seq[s16 / 2]] * 2, t, stepDur * 1.7, 'triangle', 0.05);
      }
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.5;
    return this.muted;
  }
}
