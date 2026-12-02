// Ember Apex Circuit — synthesized sound: engine hum, skid, countdown beeps.
// No audio files; everything is generated with WebAudio. Original code.
export class SoundBank {
  constructor() {
    this.ctx = null;
    this.engineOsc = null;
    this.engineGain = null;
    this.skidSrc = null;
    this.skidGain = null;
    this.muted = false;
    this.enabled = false;
  }

  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC();
      // Engine: two detuned sawtooths through a lowpass.
      this.engineOsc = this.ctx.createOscillator();
      this.engineOsc.type = 'sawtooth';
      this.engineOsc.frequency.value = 60;
      const osc2 = this.ctx.createOscillator();
      osc2.type = 'sawtooth';
      osc2.frequency.value = 91;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 700;
      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0;
      this.engineOsc.connect(filter);
      osc2.connect(filter);
      filter.connect(this.engineGain);
      this.engineGain.connect(this.ctx.destination);
      this.engineOsc.start();
      osc2.start();
      this.engineOsc2 = osc2;
      // Skid: looped noise through a bandpass.
      const len = this.ctx.sampleRate * 1;
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.skidSrc = this.ctx.createBufferSource();
      this.skidSrc.buffer = buf;
      this.skidSrc.loop = true;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 900;
      bp.Q.value = 1.2;
      this.skidGain = this.ctx.createGain();
      this.skidGain.gain.value = 0;
      this.skidSrc.connect(bp);
      bp.connect(this.skidGain);
      this.skidGain.connect(this.ctx.destination);
      this.skidSrc.start();
      this.enabled = true;
    } catch {
      this.enabled = false;
    }
  }

  // speedN 0..1, skidding bool. Call every frame while racing.
  update(speedN, skidding, racing) {
    if (!this.enabled || !this.ctx) return;
    const t = this.ctx.currentTime;
    const rpm = 55 + speedN * 165;
    this.engineOsc.frequency.setTargetAtTime(rpm, t, 0.08);
    this.engineOsc2.frequency.setTargetAtTime(rpm * 1.494, t, 0.08);
    const vol = this.muted || !racing ? 0 : 0.028 + speedN * 0.05;
    this.engineGain.gain.setTargetAtTime(vol, t, 0.1);
    this.skidGain.gain.setTargetAtTime(
      this.muted || !skidding ? 0 : 0.05, t, 0.06);
  }

  beep(freq = 660, dur = 0.12, vol = 0.12) {
    if (!this.enabled || !this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'square';
    o.frequency.value = freq;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(this.ctx.destination);
    o.start(t); o.stop(t + dur + 0.02);
  }

  go() { this.beep(990, 0.35, 0.16); }
  count() { this.beep(520, 0.14, 0.12); }

  toggleMute() {
    this.muted = !this.muted;
    return this.muted;
  }
}
