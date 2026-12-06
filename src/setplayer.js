// Plays the rendered mix (one AudioBuffer) with seek, pause and a live
// spectrum feed for the visuals. The set is a single track — that's the point.

export class SetPlayer {
  constructor(ctx) {
    this.ctx = ctx;
    this.buffer = null;
    this.source = null;
    this.offset = 0;
    this.startedAt = 0;
    this.playing = false;
    this.onended = null;
    this.token = 0;

    this.gain = ctx.createGain();
    this.gain.gain.value = 0.95;
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.analyser.smoothingTimeConstant = 0.55; // quick enough to see kicks
    this.gain.connect(this.analyser);
    this.analyser.connect(ctx.destination);
    this.data = new Uint8Array(this.analyser.frequencyBinCount);
    this.timeData = new Uint8Array(this.analyser.fftSize);
  }

  load(buffer) {
    this.stop();
    this.buffer = buffer;
    this.offset = 0;
  }

  get duration() { return this.buffer ? this.buffer.duration : 0; }

  get time() {
    if (!this.buffer) return 0;
    if (!this.playing) return this.offset;
    return Math.min(this.duration, this.offset + (this.ctx.currentTime - this.startedAt));
  }

  play(from = this.offset) {
    if (!this.buffer) return false;
    this.stop();
    if (this.ctx.state === 'suspended') this.ctx.resume();

    const start = Math.max(0, Math.min(this.duration - 0.02, from));
    const src = this.ctx.createBufferSource();
    src.buffer = this.buffer;
    src.connect(this.gain);

    const token = ++this.token;
    src.onended = () => {
      if (token !== this.token) return;
      this.playing = false;
      this.offset = this.duration;
      this.source = null;
      if (this.onended) this.onended();
    };

    this.source = src;
    this.offset = start;
    this.startedAt = this.ctx.currentTime + 0.02;
    src.start(this.startedAt, start);
    this.playing = true;
    return true;
  }

  pause() {
    if (!this.playing) return;
    this.offset = this.time;
    this.stopSource();
    this.playing = false;
  }

  toggle() {
    if (this.playing) { this.pause(); return false; }
    if (this.offset >= this.duration - 0.05) this.offset = 0;
    return this.play();
  }

  seek(seconds) {
    const target = Math.max(0, Math.min(this.duration, seconds));
    const wasPlaying = this.playing;
    this.stopSource();
    this.playing = false;
    this.offset = target;
    if (wasPlaying) this.play(target);
  }

  stop() {
    this.stopSource();
    this.playing = false;
    this.offset = 0;
  }

  stopSource() {
    this.token++;
    if (this.source) {
      try { this.source.onended = null; this.source.stop(); } catch { /* already stopped */ }
      try { this.source.disconnect(); } catch { /* ignore */ }
      this.source = null;
    }
  }

  visual() {
    if (!this.ctx) return { spectrum: this.data, time: this.timeData };
    this.analyser.getByteFrequencyData(this.data);
    this.analyser.getByteTimeDomainData(this.timeData);
    return { spectrum: this.data, time: this.timeData };
  }

  // 0..1 low-band energy — drives the club glow.
  bass() {
    if (!this.analyser) return 0;
    this.analyser.getByteFrequencyData(this.data);
    // bins 1..6 ≈ 40–260 Hz at 44.1 kHz: kick and sub, without the DC bin.
    // Unclamped 0..1, so the UI can tell a kick from a held bassline.
    let sum = 0;
    const n = Math.min(7, this.data.length);
    for (let i = 1; i < n; i++) sum += this.data[i];
    return sum / ((n - 1) * 255);
  }

  setVolume(v) {
    this.gain.gain.value = Math.max(0, Math.min(1.5, v));
  }
}

export default SetPlayer;
