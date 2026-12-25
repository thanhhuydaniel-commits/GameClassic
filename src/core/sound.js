// Web Audio API procedural sound engine (0 KB external audio assets)

class SoundEngine {
  constructor() {
    this.muted = false;
    this.ctx = null;
    this.master = null;
    this._whiteNoise = null;
    this._warmNoise = null;
    this._lastPlayed = new Map();
  }

  _ensureContext() {
    if (this.muted || typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 16;
      comp.ratio.value = 6;
      comp.attack.value = 0.004;
      comp.release.value = 0.14;

      const outGain = this.ctx.createGain();
      outGain.gain.value = 0.85;

      comp.connect(outGain);
      outGain.connect(this.ctx.destination);
      this.master = comp;
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  _getNoiseBuffer(warm = false) {
    if (warm && this._warmNoise) return this._warmNoise;
    if (!warm && this._whiteNoise) return this._whiteNoise;

    const ctx = this.ctx;
    const length = Math.floor(ctx.sampleRate * 1.5);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);

    if (warm) {
      let last = 0;
      let maxAbs = 0.001;
      for (let i = 0; i < length; i += 1) {
        const white = Math.random() * 2 - 1;
        last = (last + 0.045 * white) / 1.045;
        data[i] = last;
        if (Math.abs(last) > maxAbs) maxAbs = Math.abs(last);
      }
      const norm = 0.9 / maxAbs;
      for (let i = 0; i < length; i += 1) data[i] *= norm;
      this._warmNoise = buffer;
    } else {
      for (let i = 0; i < length; i += 1) {
        data[i] = Math.random() * 2 - 1;
      }
      this._whiteNoise = buffer;
    }
    return buffer;
  }

  _allow(key, minGapMs = 35) {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const prev = this._lastPlayed.get(key) || 0;
    if (now - prev < minGapMs) return false;
    this._lastPlayed.set(key, now);
    return true;
  }

  _jitter(freq, pct = 0.04) {
    return freq * (1 + (Math.random() * 2 - 1) * pct);
  }

  _tone({
    type = 'triangle',
    freq,
    endFreq,
    start,
    dur,
    peak = 0.12,
    attack = 0.005,
    filterType,
    filterFreq,
    filterEndFreq,
    q = 1,
  }) {
    const ctx = this.ctx;
    const t0 = start ?? ctx.currentTime;
    const safeDur = Math.max(0.015, dur);
    const safePeak = Math.max(0.0002, peak);
    const safeAtk = Math.min(attack, safeDur * 0.45);

    const osc = ctx.createOscillator();
    osc.type = type;
    const f0 = Math.max(20, freq);
    osc.frequency.setValueAtTime(f0, t0);
    if (endFreq != null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + safeDur);
    }

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(safePeak, t0 + safeAtk);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + safeDur);

    if (filterType) {
      const filter = ctx.createBiquadFilter();
      filter.type = filterType;
      filter.Q.value = q;
      const ff0 = Math.max(30, filterFreq || 1200);
      filter.frequency.setValueAtTime(ff0, t0);
      if (filterEndFreq != null) {
        filter.frequency.exponentialRampToValueAtTime(Math.max(30, filterEndFreq), t0 + safeDur);
      }
      osc.connect(filter);
      filter.connect(gain);
    } else {
      osc.connect(gain);
    }

    gain.connect(this.master);
    osc.start(t0);
    osc.stop(t0 + safeDur + 0.02);
    return osc;
  }

  _noise({
    start,
    dur,
    peak = 0.12,
    attack = 0.004,
    filterType = 'bandpass',
    filterFreq = 1200,
    filterEndFreq,
    q = 1.2,
    warm = false,
  }) {
    const ctx = this.ctx;
    const buf = this._getNoiseBuffer(warm);
    const t0 = start ?? ctx.currentTime;
    const safeDur = Math.max(0.01, dur);
    const safePeak = Math.max(0.0002, peak);
    const safeAtk = Math.min(attack, safeDur * 0.45);

    const src = ctx.createBufferSource();
    src.buffer = buf;

    const maxOffset = Math.max(0, buf.duration - safeDur - 0.02);
    const offset = maxOffset > 0 ? Math.random() * maxOffset : 0;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.value = q;
    const ff0 = Math.max(30, filterFreq);
    filter.frequency.setValueAtTime(ff0, t0);
    if (filterEndFreq != null) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(30, filterEndFreq), t0 + safeDur);
    }

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(safePeak, t0 + safeAtk);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + safeDur);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    src.start(t0, offset, safeDur + 0.02);
    src.stop(t0 + safeDur + 0.03);
  }

  _bell({ freq, start, dur = 0.22, peak = 0.1, overtone = 2, overtoneGain = 0.28 }) {
    const t0 = start ?? this.ctx.currentTime;
    this._tone({
      type: 'sine',
      freq,
      start: t0,
      dur,
      peak,
      attack: 0.005,
    });
    this._tone({
      type: 'triangle',
      freq: freq * overtone,
      start: t0,
      dur: dur * 0.48,
      peak: peak * overtoneGain,
      attack: 0.003,
    });
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
  }

  isMuted() {
    return this.muted;
  }

  // ==================== GLOBAL / UI & OUTCOMES ====================

  playUiTap() {
    const ctx = this._ensureContext();
    if (!ctx || !this._allow('ui', 25)) return;
    const now = ctx.currentTime;
    this._noise({
      start: now,
      dur: 0.014,
      peak: 0.05,
      attack: 0.002,
      filterType: 'bandpass',
      filterFreq: this._jitter(2400, 0.05),
      q: 2.5,
    });
    this._tone({
      type: 'sine',
      freq: this._jitter(560, 0.03),
      endFreq: 700,
      start: now,
      dur: 0.036,
      peak: 0.065,
      attack: 0.003,
    });
  }

  playWin() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const arp = [523.25, 659.25, 783.99];
    arp.forEach((freq, i) => {
      this._bell({ freq, start: now + i * 0.075, dur: 0.22, peak: 0.11 });
    });
    const chordStart = now + 0.225;
    this._bell({ freq: 783.99, start: chordStart, dur: 0.42, peak: 0.08 });
    this._bell({ freq: 1046.5, start: chordStart, dur: 0.46, peak: 0.11 });
    this._bell({ freq: 1318.5, start: chordStart, dur: 0.44, peak: 0.07 });
  }

  playDraw() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this._bell({ freq: 392.0, start: now, dur: 0.24, peak: 0.09, overtoneGain: 0.18 });
    this._bell({ freq: 329.63, start: now + 0.14, dur: 0.34, peak: 0.09, overtoneGain: 0.16 });
  }

  playLose() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [329.63, 293.66, 261.63];
    notes.forEach((freq, i) => {
      this._tone({
        type: 'triangle',
        freq,
        endFreq: freq * 0.96,
        start: now + i * 0.11,
        dur: i === 2 ? 0.32 : 0.18,
        peak: 0.1,
        attack: 0.01,
        filterType: 'lowpass',
        filterFreq: 900,
      });
    });
  }

  // ==================== CỜ CARO (wooden stone thock) ====================

  playCaroPlace(player = 'X') {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const isX = player === 'X';

    this._noise({
      start: now,
      dur: isX ? 0.016 : 0.018,
      peak: isX ? 0.14 : 0.13,
      attack: 0.002,
      filterType: 'bandpass',
      filterFreq: this._jitter(isX ? 2150 : 1550, 0.04),
      q: isX ? 2.2 : 2.0,
    });
    this._tone({
      type: 'triangle',
      freq: this._jitter(isX ? 320 : 245, 0.04),
      endFreq: isX ? 145 : 115,
      start: now,
      dur: isX ? 0.058 : 0.065,
      peak: 0.14,
      attack: 0.003,
      filterType: 'lowpass',
      filterFreq: isX ? 980 : 780,
    });
  }

  playMove(player = 'X') {
    this.playCaroPlace(player);
  }

  // ==================== CỜ VUA (heavy carved wood & royal steel) ====================

  playChessMove(color = 'w') {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const isWhite = color === 'w';

    this._noise({
      start: now,
      dur: 0.02,
      peak: 0.16,
      attack: 0.002,
      filterType: 'bandpass',
      filterFreq: this._jitter(isWhite ? 1050 : 860, 0.04),
      q: 1.8,
    });
    this._tone({
      type: 'triangle',
      freq: this._jitter(isWhite ? 190 : 160, 0.03),
      endFreq: isWhite ? 88 : 74,
      start: now,
      dur: 0.072,
      peak: 0.19,
      attack: 0.003,
      filterType: 'lowpass',
      filterFreq: 650,
    });
  }

  playChessCapture() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // First quick piece knock
    this._noise({
      start: now,
      dur: 0.018,
      peak: 0.16,
      attack: 0.002,
      filterType: 'bandpass',
      filterFreq: this._jitter(2200, 0.05),
      q: 2.0,
    });
    this._tone({
      type: 'triangle',
      freq: 340,
      endFreq: 160,
      start: now,
      dur: 0.04,
      peak: 0.15,
      attack: 0.002,
      filterType: 'lowpass',
      filterFreq: 1200,
    });
    // Heavy board slam
    const t2 = now + 0.028;
    this._noise({
      start: t2,
      dur: 0.028,
      peak: 0.19,
      attack: 0.002,
      filterType: 'bandpass',
      filterFreq: this._jitter(1200, 0.05),
      q: 1.6,
    });
    this._tone({
      type: 'triangle',
      freq: 150,
      endFreq: 62,
      start: t2,
      dur: 0.09,
      peak: 0.22,
      attack: 0.003,
      filterType: 'lowpass',
      filterFreq: 620,
    });
  }

  playChessCastle() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // King knock
    this._noise({ start: now, dur: 0.018, peak: 0.15, filterType: 'bandpass', filterFreq: 980, q: 1.8 });
    this._tone({ type: 'triangle', freq: 185, endFreq: 86, start: now, dur: 0.068, peak: 0.17, filterType: 'lowpass', filterFreq: 640 });

    // Soft wooden slide brush
    this._noise({ start: now + 0.03, dur: 0.045, peak: 0.05, attack: 0.01, filterType: 'bandpass', filterFreq: 900, q: 1.4 });

    // Brighter rook knock
    const t2 = now + 0.09;
    this._noise({ start: t2, dur: 0.018, peak: 0.16, filterType: 'bandpass', filterFreq: 1220, q: 1.8 });
    this._tone({ type: 'triangle', freq: 215, endFreq: 98, start: t2, dur: 0.068, peak: 0.18, filterType: 'lowpass', filterFreq: 700 });
  }

  playChessCheck() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const ping = (base, t, dur, peak) => {
      this._tone({ type: 'sine', freq: base, start: t, dur, peak, attack: 0.003 });
      this._tone({ type: 'triangle', freq: base * 1.414, start: t, dur: dur * 0.65, peak: peak * 0.45, attack: 0.002 });
    };
    ping(880, now, 0.16, 0.1);
    ping(1318.5, now + 0.075, 0.22, 0.11);
  }

  playChessPromote() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [783.99, 987.77, 1174.66, 1567.98];
    notes.forEach((freq, i) => {
      this._bell({ freq, start: now + i * 0.055, dur: 0.26 + i * 0.04, peak: 0.095, overtone: 2, overtoneGain: 0.34 });
    });
  }

  playChessCheckmate() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Royal bass fifth
    this._tone({ type: 'triangle', freq: 261.63, start: now, dur: 0.62, peak: 0.12, attack: 0.015, filterType: 'lowpass', filterFreq: 720 });
    this._tone({ type: 'triangle', freq: 392.0, start: now, dur: 0.62, peak: 0.09, attack: 0.015, filterType: 'lowpass', filterFreq: 820 });
    // Ascending bells
    const arp = [523.25, 659.25, 783.99, 1046.5];
    arp.forEach((freq, i) => {
      this._bell({ freq, start: now + i * 0.085, dur: i === 3 ? 0.58 : 0.26, peak: 0.11 });
    });
    this._bell({ freq: 1318.5, start: now + 0.255, dur: 0.55, peak: 0.08 });
    this._bell({ freq: 1567.98, start: now + 0.255, dur: 0.52, peak: 0.065 });
  }

  // ==================== BẮN BIA (carnival arcade pop) ====================

  playTargetHit(points = 1) {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Punchy bullseye snap
    this._noise({
      start: now,
      dur: 0.02,
      peak: 0.12,
      attack: 0.002,
      filterType: 'bandpass',
      filterFreq: 3000,
      filterEndFreq: 900,
      q: 1.5,
    });
    this._tone({
      type: 'triangle',
      freq: 260,
      endFreq: 85,
      start: now,
      dur: 0.055,
      peak: 0.14,
      attack: 0.002,
    });

    if (points >= 3) {
      // Gold triple sparkle
      this._bell({ freq: 880, start: now, dur: 0.16, peak: 0.1, overtoneGain: 0.3 });
      this._bell({ freq: 1108.73, start: now + 0.042, dur: 0.18, peak: 0.1, overtoneGain: 0.3 });
      this._bell({ freq: 1318.5, start: now + 0.084, dur: 0.26, peak: 0.12, overtoneGain: 0.35 });
    } else if (points === 2) {
      // Silver double chime
      this._bell({ freq: 739.99, start: now, dur: 0.16, peak: 0.1, overtoneGain: 0.28 });
      this._bell({ freq: 1108.73, start: now + 0.048, dur: 0.22, peak: 0.11, overtoneGain: 0.3 });
    } else {
      // Bronze crisp pop-chime
      this._bell({ freq: 587.33, start: now, dur: 0.13, peak: 0.095, overtoneGain: 0.24 });
      this._bell({ freq: 880, start: now + 0.036, dur: 0.16, peak: 0.085, overtoneGain: 0.24 });
    }
  }

  playBombHit() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    this._tone({
      type: 'sine',
      freq: 145,
      endFreq: 38,
      start: now,
      dur: 0.24,
      peak: 0.24,
      attack: 0.004,
    });
    this._noise({
      start: now,
      dur: 0.26,
      peak: 0.2,
      attack: 0.004,
      filterType: 'lowpass',
      filterFreq: 950,
      filterEndFreq: 130,
      q: 0.9,
      warm: true,
    });
    this._tone({
      type: 'sawtooth',
      freq: 115,
      endFreq: 52,
      start: now,
      dur: 0.18,
      peak: 0.09,
      attack: 0.006,
      filterType: 'lowpass',
      filterFreq: 320,
    });
  }

  // ==================== ĐẶT BOM (chunky retro-modern action) ====================

  playBombPlace() {
    const ctx = this._ensureContext();
    if (!ctx || !this._allow('bplace', 40)) return;
    const now = ctx.currentTime;

    this._tone({
      type: 'triangle',
      freq: this._jitter(165, 0.04),
      endFreq: 72,
      start: now,
      dur: 0.085,
      peak: 0.18,
      attack: 0.003,
      filterType: 'lowpass',
      filterFreq: 560,
    });
    this._noise({
      start: now + 0.015,
      dur: 0.048,
      peak: 0.055,
      attack: 0.006,
      filterType: 'highpass',
      filterFreq: 4600,
      q: 0.8,
    });
  }

  playExplosion(isPierce = false) {
    const ctx = this._ensureContext();
    if (!ctx || !this._allow('bexp', 45)) return;
    const now = ctx.currentTime;

    this._tone({
      type: 'sine',
      freq: this._jitter(130, 0.05),
      endFreq: 28,
      start: now,
      dur: 0.28,
      peak: 0.26,
      attack: 0.004,
    });
    this._noise({
      start: now,
      dur: 0.34,
      peak: 0.22,
      attack: 0.005,
      filterType: 'lowpass',
      filterFreq: 1500,
      filterEndFreq: 110,
      q: 0.8,
      warm: true,
    });

    if (isPierce) {
      this._noise({
        start: now,
        dur: 0.18,
        peak: 0.14,
        attack: 0.003,
        filterType: 'bandpass',
        filterFreq: 2800,
        filterEndFreq: 1100,
        q: 1.4,
      });
      this._tone({
        type: 'triangle',
        freq: 980,
        endFreq: 320,
        start: now,
        dur: 0.16,
        peak: 0.09,
        attack: 0.003,
      });
    }
  }

  playBrickBreak() {
    const ctx = this._ensureContext();
    if (!ctx || !this._allow('brick', 45)) return;
    const now = ctx.currentTime;

    this._noise({
      start: now,
      dur: 0.042,
      peak: 0.11,
      attack: 0.002,
      filterType: 'bandpass',
      filterFreq: this._jitter(1250, 0.08),
      q: 1.5,
      warm: true,
    });
    this._noise({
      start: now + 0.025,
      dur: 0.058,
      peak: 0.1,
      attack: 0.003,
      filterType: 'bandpass',
      filterFreq: this._jitter(760, 0.08),
      q: 1.3,
      warm: true,
    });
  }

  playPowerup(isSkill = false) {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    if (isSkill) {
      const notes = [659.25, 830.61, 987.77, 1318.5];
      notes.forEach((freq, i) => {
        this._bell({ freq, start: now + i * 0.048, dur: 0.24, peak: 0.1, overtoneGain: 0.34 });
      });
      this._noise({ start: now + 0.08, dur: 0.14, peak: 0.04, attack: 0.02, filterType: 'highpass', filterFreq: 5200 });
    } else {
      const notes = [659.25, 830.61, 987.77];
      notes.forEach((freq, i) => {
        this._bell({ freq, start: now + i * 0.045, dur: 0.19, peak: 0.095, overtoneGain: 0.28 });
      });
    }
  }

  playBombKick() {
    const ctx = this._ensureContext();
    if (!ctx || !this._allow('kick', 50)) return;
    const now = ctx.currentTime;

    this._tone({
      type: 'triangle',
      freq: 120,
      endFreq: 330,
      start: now,
      dur: 0.095,
      peak: 0.18,
      attack: 0.003,
      filterType: 'lowpass',
      filterFreq: 1100,
    });
    this._noise({
      start: now,
      dur: 0.065,
      peak: 0.07,
      attack: 0.004,
      filterType: 'bandpass',
      filterFreq: 1100,
      filterEndFreq: 2200,
      q: 1.4,
    });
  }

  playShieldBreak() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    [2400, 1720, 1180].forEach((freq, i) => {
      this._tone({
        type: 'sine',
        freq: this._jitter(freq, 0.03),
        endFreq: freq * 0.85,
        start: now + i * 0.026,
        dur: 0.09,
        peak: 0.09,
        attack: 0.002,
      });
    });
    this._noise({
      start: now,
      dur: 0.16,
      peak: 0.12,
      attack: 0.002,
      filterType: 'highpass',
      filterFreq: 3500,
      q: 0.9,
    });
  }

  playPlayerEliminated() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    this._tone({
      type: 'triangle',
      freq: 150,
      endFreq: 50,
      start: now,
      dur: 0.14,
      peak: 0.2,
      attack: 0.003,
    });
    this._tone({
      type: 'sine',
      freq: 540,
      endFreq: 175,
      start: now + 0.03,
      dur: 0.24,
      peak: 0.11,
      attack: 0.006,
    });
  }

  // ==================== BẮN THUYỀN (naval steel, ocean splash & cannons) ====================

  playShipPlace() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    this._tone({ type: 'triangle', freq: 310, endFreq: 295, start: now, dur: 0.09, peak: 0.09, attack: 0.003 });
    this._tone({ type: 'sine', freq: 468, start: now, dur: 0.09, peak: 0.075, attack: 0.003 });
    this._noise({
      start: now + 0.015,
      dur: 0.085,
      peak: 0.08,
      attack: 0.008,
      filterType: 'lowpass',
      filterFreq: 900,
      filterEndFreq: 350,
      q: 1.0,
    });
  }

  playWaterSplash() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Falling droplet + rising bubble bloop
    this._tone({ type: 'sine', freq: this._jitter(410, 0.05), endFreq: 175, start: now, dur: 0.048, peak: 0.11, attack: 0.003 });
    this._tone({ type: 'sine', freq: this._jitter(210, 0.05), endFreq: 490, start: now + 0.035, dur: 0.072, peak: 0.095, attack: 0.006 });

    // Ocean spray
    this._noise({
      start: now + 0.01,
      dur: 0.24,
      peak: 0.15,
      attack: 0.012,
      filterType: 'bandpass',
      filterFreq: 1700,
      filterEndFreq: 480,
      q: 0.9,
    });
  }

  playShipHit() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    this._noise({ start: now, dur: 0.025, peak: 0.16, attack: 0.002, filterType: 'bandpass', filterFreq: 2400, q: 1.6 });
    this._tone({ type: 'sine', freq: 155, endFreq: 42, start: now, dur: 0.21, peak: 0.24, attack: 0.003 });
    // Metallic hull clang
    this._tone({ type: 'triangle', freq: 610, endFreq: 560, start: now, dur: 0.11, peak: 0.08, attack: 0.002 });
    this._tone({ type: 'sine', freq: 915, start: now, dur: 0.1, peak: 0.055, attack: 0.002 });
    // Fiery roar
    this._noise({
      start: now,
      dur: 0.26,
      peak: 0.18,
      attack: 0.005,
      filterType: 'lowpass',
      filterFreq: 1300,
      filterEndFreq: 180,
      q: 0.85,
      warm: true,
    });
  }

  playShipSunk() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Big double boom
    this._tone({ type: 'sine', freq: 115, endFreq: 28, start: now, dur: 0.26, peak: 0.25, attack: 0.004 });
    this._tone({ type: 'sine', freq: 95, endFreq: 24, start: now + 0.11, dur: 0.32, peak: 0.24, attack: 0.005 });

    // Dark rumbling explosion
    this._noise({
      start: now,
      dur: 0.48,
      peak: 0.22,
      attack: 0.006,
      filterType: 'lowpass',
      filterFreq: 1100,
      filterEndFreq: 95,
      q: 0.8,
      warm: true,
    });

    // Sinking gurgle bubbles
    [
      [360, 480, 0.2],
      [270, 370, 0.29],
      [190, 260, 0.38],
    ].forEach(([f0, f1, delay]) => {
      this._tone({ type: 'sine', freq: f0, endFreq: f1, start: now + delay, dur: 0.08, peak: 0.09, attack: 0.008 });
    });
  }

  // ==================== MINI GOLF (crisp club tock, bumpers, cup rattle) ====================

  playGolfPutt(power01 = 0.5) {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const p = Math.max(0.15, Math.min(1, Number(power01) || 0.5));

    this._noise({
      start: now,
      dur: 0.014,
      peak: 0.06 + p * 0.11,
      attack: 0.001,
      filterType: 'bandpass',
      filterFreq: this._jitter(2900, 0.04),
      q: 2.2,
    });
    this._tone({
      type: 'triangle',
      freq: this._jitter(620 + p * 280, 0.03),
      endFreq: 260,
      start: now,
      dur: 0.044,
      peak: 0.07 + p * 0.12,
      attack: 0.002,
      filterType: 'lowpass',
      filterFreq: 2200,
    });
  }

  playGolfBounce(isBallHit = false) {
    const ctx = this._ensureContext();
    if (!ctx || !this._allow(isBallHit ? 'gball' : 'gbounce', 35)) return;
    const now = ctx.currentTime;

    if (isBallHit) {
      // Billiard-ball clack
      this._noise({ start: now, dur: 0.014, peak: 0.11, attack: 0.001, filterType: 'bandpass', filterFreq: 1950, q: 2.8 });
      this._tone({ type: 'sine', freq: this._jitter(1150, 0.03), endFreq: 620, start: now, dur: 0.032, peak: 0.1, attack: 0.002 });
    } else {
      // Soft rubber-wood bumper bop
      this._noise({ start: now, dur: 0.014, peak: 0.06, attack: 0.002, filterType: 'bandpass', filterFreq: 860, q: 1.8 });
      this._tone({
        type: 'triangle',
        freq: this._jitter(320, 0.05),
        endFreq: 185,
        start: now,
        dur: 0.058,
        peak: 0.1,
        attack: 0.002,
        filterType: 'lowpass',
        filterFreq: 950,
      });
    }
  }

  playGolfBoost() {
    const ctx = this._ensureContext();
    if (!ctx || !this._allow('gboost', 120)) return;
    const now = ctx.currentTime;

    this._tone({
      type: 'triangle',
      freq: 320,
      endFreq: 1120,
      start: now,
      dur: 0.18,
      peak: 0.1,
      attack: 0.01,
      filterType: 'lowpass',
      filterFreq: 2400,
    });
    this._noise({
      start: now,
      dur: 0.19,
      peak: 0.1,
      attack: 0.015,
      filterType: 'bandpass',
      filterFreq: 700,
      filterEndFreq: 2800,
      q: 1.4,
    });
  }

  playGolfWater() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    this._tone({ type: 'sine', freq: 560, endFreq: 220, start: now, dur: 0.042, peak: 0.11, attack: 0.003 });
    this._tone({ type: 'sine', freq: 300, endFreq: 680, start: now + 0.03, dur: 0.068, peak: 0.095, attack: 0.006 });
    this._noise({
      start: now + 0.008,
      dur: 0.19,
      peak: 0.12,
      attack: 0.008,
      filterType: 'bandpass',
      filterFreq: 2100,
      filterEndFreq: 650,
      q: 1.1,
    });
  }

  playGolfPortal() {
    const ctx = this._ensureContext();
    if (!ctx || !this._allow('gportal', 140)) return;
    const now = ctx.currentTime;

    [0, 5].forEach((detune) => {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(330 + detune, now);
      osc.frequency.exponentialRampToValueAtTime(790 + detune, now + 0.1);
      osc.frequency.exponentialRampToValueAtTime(540 + detune, now + 0.22);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.09, now + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.23);

      osc.connect(gain);
      gain.connect(this.master);
      osc.start(now);
      osc.stop(now + 0.24);
    });
  }

  playGolfCup(tier = 'par') {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Hollow cup rattle
    this._tone({ type: 'triangle', freq: 470, endFreq: 420, start: now, dur: 0.055, peak: 0.1, attack: 0.002 });
    this._tone({ type: 'triangle', freq: 610, endFreq: 550, start: now + 0.055, dur: 0.05, peak: 0.09, attack: 0.002 });
    this._tone({ type: 'triangle', freq: 530, endFreq: 490, start: now + 0.105, dur: 0.06, peak: 0.065, attack: 0.002 });

    const rStart = now + 0.16;
    if (tier === 'legendary' || tier === 'great') {
      [523.25, 659.25, 783.99, 987.77, 1046.5, 1318.5].forEach((freq, i) => {
        this._bell({ freq, start: rStart + i * 0.055, dur: i === 5 ? 0.42 : 0.22, peak: 0.1 });
      });
    } else if (tier === 'good') {
      [783.99, 987.77, 1174.66].forEach((freq, i) => {
        this._bell({ freq, start: rStart + i * 0.06, dur: 0.24, peak: 0.1 });
      });
    } else {
      this._bell({ freq: 659.25, start: rStart, dur: 0.2, peak: 0.09 });
      this._bell({ freq: 783.99, start: rStart + 0.075, dur: 0.26, peak: 0.095 });
    }
  }

  // ==================== BUI PARK (cute bouncy toy-platformer) ====================

  playParkJump() {
    const ctx = this._ensureContext();
    if (!ctx || !this._allow('pjump', 40)) return;
    const now = ctx.currentTime;

    this._tone({
      type: 'sine',
      freq: this._jitter(250, 0.06),
      endFreq: this._jitter(540, 0.05),
      start: now,
      dur: 0.092,
      peak: 0.1,
      attack: 0.004,
    });
    this._tone({
      type: 'triangle',
      freq: this._jitter(250, 0.06),
      endFreq: this._jitter(540, 0.05),
      start: now,
      dur: 0.085,
      peak: 0.035,
      attack: 0.004,
      filterType: 'lowpass',
      filterFreq: 1400,
    });
  }

  playParkSpring() {
    const ctx = this._ensureContext();
    if (!ctx || !this._allow('pspring', 60)) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(230, now);
    osc.frequency.exponentialRampToValueAtTime(760, now + 0.22);

    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 26;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 42;
    lfo.connect(lfoGain);
    lfoGain.connect(osc.frequency);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1800;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.14, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);

    osc.start(now);
    lfo.start(now);
    osc.stop(now + 0.25);
    lfo.stop(now + 0.25);
  }

  playParkButton() {
    const ctx = this._ensureContext();
    if (!ctx || !this._allow('pbtn', 50)) return;
    const now = ctx.currentTime;

    this._noise({ start: now, dur: 0.012, peak: 0.09, attack: 0.001, filterType: 'bandpass', filterFreq: 1950, q: 2.2 });
    this._tone({ type: 'triangle', freq: 920, endFreq: 740, start: now, dur: 0.032, peak: 0.08, attack: 0.002 });
    this._tone({ type: 'triangle', freq: 620, endFreq: 480, start: now + 0.024, dur: 0.04, peak: 0.075, attack: 0.002 });
  }

  playParkKey() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    [987.77, 1318.5, 1661.22].forEach((freq, i) => {
      this._bell({ freq, start: now + i * 0.048, dur: 0.22, peak: 0.095, overtoneGain: 0.32 });
    });
  }

  playParkDoorOpen() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Unlock latch
    this._tone({ type: 'triangle', freq: 220, endFreq: 140, start: now, dur: 0.055, peak: 0.13, attack: 0.002, filterType: 'lowpass', filterFreq: 700 });
    this._noise({ start: now, dur: 0.015, peak: 0.07, filterType: 'bandpass', filterFreq: 1500, q: 1.8 });

    // Warm open chime
    const t2 = now + 0.055;
    this._bell({ freq: 659.25, start: t2, dur: 0.26, peak: 0.085 });
    this._bell({ freq: 830.61, start: t2, dur: 0.28, peak: 0.08 });
    this._bell({ freq: 987.77, start: t2, dur: 0.32, peak: 0.085 });
  }

  playParkEnterDoor() {
    const ctx = this._ensureContext();
    if (!ctx || !this._allow('penter', 45)) return;
    const now = ctx.currentTime;

    this._tone({
      type: 'sine',
      freq: 420,
      endFreq: 780,
      start: now,
      dur: 0.078,
      peak: 0.1,
      attack: 0.004,
    });
  }

  playParkLevelClear() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    [523.25, 587.33, 659.25, 783.99, 1046.5].forEach((freq, i) => {
      this._bell({ freq, start: now + i * 0.055, dur: i === 4 ? 0.38 : 0.18, peak: 0.1 });
    });
  }

  playParkReset() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    [410, 310, 205].forEach((freq, i) => {
      this._bell({ freq, start: now + i * 0.065, dur: 0.16, peak: 0.09, overtoneGain: 0.15 });
    });
  }
}

export const sound = new SoundEngine();
