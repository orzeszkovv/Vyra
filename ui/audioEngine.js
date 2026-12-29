// Vyra — AudioEngine
// <audio> element routed through Web Audio API:
// MediaElementSource -> 10x BiquadFilter (EQ) -> Gain -> Analyser -> destination

export const EQ_FREQUENCIES = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
export const EQ_LABELS = ["32", "64", "125", "250", "500", "1k", "2k", "4k", "8k", "16k"];
export const EQ_MIN_DB = -12;
export const EQ_MAX_DB = 12;

export const EQ_CATEGORIES = {
  Enhance: {
    "Flat":       [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    "Bass Boost": [6, 5, 4, 2, 0.5, 0, 0, 0, 0, 0],
    "Vocal":      [-2, -2, -1, 1, 3, 4, 4, 3, 1, 0],
    "Loudness":   [5, 4, 1, -1, -2, -1, 1, 3, 4.5, 5],
    "Studio":     [1.5, 1, 0, 0, -0.5, 0, 1, 2, 2.5, 3],
  },
  Genres: {
    "Hip-Hop":    [7, 6, 3, 0, -1, 0, 1.5, 3, 4, 5],
    "Electronic": [5, 4, 1, 0, -2, 1, 1, 2, 4, 5],
    "Pop":        [-1, 1, 3, 3.5, 2, 0, -1, 1, 2, 2.5],
    "Rock":       [4, 3, 1, -1, -1.5, 0.5, 2.5, 4, 4, 3],
    "Jazz":       [2, 1.5, 0, 1.5, 2.5, 2, 0.5, 1.5, 2, 2.5],
    "Lo-Fi":      [3.5, 3, 1.5, 0, -1, -2, -3, -4, -5, -6],
  },
  Accents: {
    "Warm":       [3, 2.5, 2, 1, 0, -0.5, -1, -1.5, -2, -2],
    "Bright":     [-1, -1, 0, 0, 1, 2, 3, 4.5, 5.5, 6],
    "Deep Bass":  [9, 8, 4, 1, 0, 0, 0, 1, 2, 3],
    "Late Night": [3, 2, 1, 0, -1, -1, 0, 1, 2, 2],
    "Crisp":      [2, 1, -1, -1, 0, 1, 2.5, 4, 5, 6],
  },
};

export const EQ_PRESETS = Object.assign(
  {},
  EQ_CATEGORIES.Enhance,
  EQ_CATEGORIES.Genres,
  EQ_CATEGORIES.Accents,
);

const REPEAT_MODES = ["off", "all", "one"];

function clamp(v, min, max) {
  const n = Number(v);
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

function resolveApiBase() {
  if (typeof window === "undefined") return "";
  const base = window.VYRA_API_BASE || "";
  return String(base).replace(/\/+$/, "");
}

export class AudioEngine {
  constructor(options = {}) {
    this.apiBase = options.apiBase != null ? String(options.apiBase).replace(/\/+$/, "") : resolveApiBase();

    this.audio = new Audio();
    this.audio.crossOrigin = "anonymous";
    this.audio.preload = "auto";

    this.ctx = null;
    this.source = null;
    this.preampNode = null;
    this.filters = [];
    this.dryGain = null;
    this.reverbConvolver = null;
    this.reverbFilter = null;
    this.wetGain = null;
    this.limiter = null;
    this.gainNode = null;
    this.analyser = null;
    this._freqData = new Uint8Array(0);

    this.queue = [];
    this.originalQueue = [];
    this.currentIndex = -1;
    this.shuffle = false;
    this.repeat = "off";

    this.volume = clamp(options.volume ?? 0.65, 0, 1);
    this.muted = false;
    this.playbackRate = 1.0;
    this.linkPitch = false;
    this.keepTempoForNext = true;
    this.reverbEnabled = false;
    this.reverbMix = 0.42;
    this.eqEnabled = true;
    this.eqBands = new Array(10).fill(0);
    this.eqPreset = "Flat";

    this._listeners = new Map();
    this._lastTimeEmit = 0;

    this._bindAudioEvents();
  }

  // ---------- Event emitter ----------
  on(event, fn) {
    if (typeof fn !== "function") return () => {};
    if (!this._listeners.has(event)) this._listeners.set(event, new Set());
    this._listeners.get(event).add(fn);
    return () => this.off(event, fn);
  }

  off(event, fn) {
    const set = this._listeners.get(event);
    if (set) set.delete(fn);
  }

  emit(event, payload) {
    const set = this._listeners.get(event);
    if (!set) return;
    for (const fn of [...set]) {
      try { fn(payload); } catch (err) { console.error(`[Vyra] listener error (${event})`, err); }
    }
  }

  // ---------- Web Audio graph ----------
  _ensureContext() {
    if (this.ctx) {
      if (this.ctx.state === "suspended") this.ctx.resume().catch(() => {});
      return true;
    }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) {
      // No Web Audio: fall back to plain <audio> volume
      this.audio.volume = this.muted ? 0 : this.volume;
      return false;
    }
    try {
      this.ctx = new Ctx();
      this.source = this.ctx.createMediaElementSource(this.audio);

      // Gentle headroom preamp before EQ so boosted bands never clip
      this.preampNode = this.ctx.createGain();
      this.preampNode.gain.value = 0.72;

      this.filters = EQ_FREQUENCIES.map((freq, i) => {
        const f = this.ctx.createBiquadFilter();
        f.type = i === 0 ? "lowshelf" : i === EQ_FREQUENCIES.length - 1 ? "highshelf" : "peaking";
        f.frequency.value = freq;
        f.Q.value = 1.1;
        f.gain.value = this.eqEnabled ? (this.eqBands[i] || 0) : 0;
        return f;
      });

      // Parallel Dry / Wet Studio Reverb path (dreamy stereo hall tail)
      this.dryGain = this.ctx.createGain();
      this.wetGain = this.ctx.createGain();
      this.reverbConvolver = this.ctx.createConvolver();
      this.reverbConvolver.buffer = this._createReverbImpulse(2.6, 2.8);
      this.reverbFilter = this.ctx.createBiquadFilter();
      this.reverbFilter.type = "lowpass";
      this.reverbFilter.frequency.value = 4400;

      // Soft brickwall limiter prevents digital crackling/distortion at max volume
      this.limiter = this.ctx.createDynamicsCompressor();
      this.limiter.threshold.value = -3;
      this.limiter.knee.value = 8;
      this.limiter.ratio.value = 12;
      this.limiter.attack.value = 0.003;
      this.limiter.release.value = 0.16;

      this.gainNode = this.ctx.createGain();
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.smoothingTimeConstant = 0.8;
      this._freqData = new Uint8Array(this.analyser.frequencyBinCount);

      let node = this.source;
      node.connect(this.preampNode);
      node = this.preampNode;
      for (const f of this.filters) { node.connect(f); node = f; }
      node.connect(this.dryGain);
      this.dryGain.connect(this.limiter);
      node.connect(this.reverbConvolver);
      this.reverbConvolver.connect(this.reverbFilter);
      this.reverbFilter.connect(this.wetGain);
      this.wetGain.connect(this.limiter);
      this.limiter.connect(this.gainNode);
      this.gainNode.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);

      this.audio.volume = 1;
      this._applyGain();
      this._applyReverbMix();
      if (this.ctx.state === "suspended") this.ctx.resume().catch(() => {});
      return true;
    } catch (err) {
      console.warn("[Vyra] Web Audio init failed, using plain <audio>", err);
      this.ctx = null;
      this._applyGain();
      return false;
    }
  }

  _createReverbImpulse(durationSec = 2.6, decay = 2.8) {
    const rate = this.ctx.sampleRate;
    const length = Math.floor(rate * durationSec);
    const impulse = this.ctx.createBuffer(2, length, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        const t = i / length;
        const env = Math.pow(1 - t, decay);
        // Gentle pre-delay fade-in over first 18ms for smooth vocal clarity
        const fadeIn = Math.min(1, i / (rate * 0.018));
        data[i] = (Math.random() * 2 - 1) * env * fadeIn * 0.65;
      }
    }
    return impulse;
  }

  _applyReverbMix() {
    if (!this.ctx || !this.dryGain || !this.wetGain) return;
    const now = this.ctx.currentTime;
    const wet = this.reverbEnabled ? clamp(this.reverbMix, 0, 0.85) : 0;
    const dry = this.reverbEnabled ? (1 - wet * 0.35) : 1;
    this.dryGain.gain.setTargetAtTime(dry, now, 0.04);
    this.wetGain.gain.setTargetAtTime(wet, now, 0.04);
  }

  _applyPitchSetting() {
    const preserve = !this.linkPitch;
    try {
      this.audio.preservesPitch = preserve;
      if ("mozPreservesPitch" in this.audio) this.audio.mozPreservesPitch = preserve;
      if ("webkitPreservesPitch" in this.audio) this.audio.webkitPreservesPitch = preserve;
    } catch { /* ignore */ }
  }

  _applyGain() {
    // Perceptual volume curve with safe ceiling (max ~0.68) so 100% is clean and never crackles
    const scaled = this.muted ? 0 : Math.pow(clamp(this.volume, 0, 1), 1.35) * 0.68;
    if (this.gainNode && this.ctx) {
      this.gainNode.gain.setTargetAtTime(scaled, this.ctx.currentTime, 0.02);
    } else {
      this.audio.volume = scaled;
    }
  }

  // ---------- <audio> events ----------
  _bindAudioEvents() {
    const a = this.audio;
    a.addEventListener("play", () => this.emit("playstate", { playing: true }));
    a.addEventListener("pause", () => this.emit("playstate", { playing: false }));
    a.addEventListener("timeupdate", () => this._emitTime());
    a.addEventListener("loadedmetadata", () => this._emitTime(true));
    a.addEventListener("durationchange", () => this._emitTime(true));
    a.addEventListener("seeked", () => this._emitTime(true));
    a.addEventListener("ended", () => this._handleEnded());
    a.addEventListener("error", () => {
      const track = this.currentTrack;
      this.emit("error", { track, message: "Nie udało się odtworzyć utworu." });
      this.emit("playstate", { playing: false });
    });
  }

  _emitTime(force = false) {
    const now = performance.now();
    if (!force && now - this._lastTimeEmit < 200) return;
    this._lastTimeEmit = now;
    this.emit("timeupdate", { currentTime: this.currentTime, duration: this.duration });
  }

  _handleEnded() {
    if (this.repeat === "one") {
      this.audio.currentTime = 0;
      this._play();
      return;
    }
    if (this.currentIndex < this.queue.length - 1) {
      this._loadIndex(this.currentIndex + 1, true);
    } else if (this.repeat === "all" && this.queue.length) {
      this._loadIndex(0, true);
    } else {
      this.emit("playstate", { playing: false });
      this.emit("ended", { track: this.currentTrack });
    }
  }

  // ---------- Getters ----------
  get currentTrack() { return this.queue[this.currentIndex] || null; }
  get isPlaying() { return !this.audio.paused && !this.audio.ended; }
  get currentTime() { return this.audio.currentTime || 0; }
  get duration() {
    const d = this.audio.duration;
    if (Number.isFinite(d) && d > 0) return d;
    return Number(this.currentTrack?.duration) || 0;
  }

  getState() {
    return {
      track: this.currentTrack,
      playing: this.isPlaying,
      currentTime: this.currentTime,
      duration: this.duration,
      volume: this.volume,
      muted: this.muted,
      shuffle: this.shuffle,
      repeat: this.repeat,
      queue: [...this.queue],
      currentIndex: this.currentIndex,
      eqBands: [...this.eqBands],
      eqPreset: this.eqPreset,
    };
  }

  streamUrl(track) {
    if (!track) return "";
    const base = `${this.apiBase}/api/stream/${encodeURIComponent(track.id)}`;
    if (track.isOnline && (track.url || track.path)) {
      return `${base}?url=${encodeURIComponent(track.url || track.path)}`;
    }
    return base;
  }

  // ---------- Playback ----------
  async _play() {
    this._ensureContext();
    try {
      await this.audio.play();
    } catch (err) {
      if (err && err.name === "AbortError") return; // superseded by another load
      this.emit("error", { track: this.currentTrack, message: "Odtwarzanie zablokowane lub plik niedostępny." });
      this.emit("playstate", { playing: false });
    }
  }

  _loadIndex(index, autoplay = true) {
    if (index < 0 || index >= this.queue.length) return;
    const prevIdx = this.currentIndex;
    this.currentIndex = index;
    const track = this.queue[index];
    if (prevIdx !== -1 && !this.keepTempoForNext) {
      this.playbackRate = 1.0;
      this.reverbEnabled = false;
      this._applyReverbMix();
      this._emitTempoChange();
    }
    this.audio.src = this.streamUrl(track);
    this.audio.playbackRate = this.playbackRate;
    this._applyPitchSetting();
    this.audio.load();
    this.emit("trackchange", { track, index, queue: [...this.queue] });
    this.emit("queuechange", { queue: [...this.queue], currentIndex: this.currentIndex });
    this._emitTime(true);
    if (autoplay) this._play();
  }

  _shuffled(list, firstTrack) {
    const rest = list.filter((t) => t !== firstTrack);
    for (let i = rest.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [rest[i], rest[j]] = [rest[j], rest[i]];
    }
    return firstTrack ? [firstTrack, ...rest] : rest;
  }

  playTrack(track, queueList) {
    if (!track) return;
    const list = Array.isArray(queueList) && queueList.length ? [...queueList] : [track];
    let start = list.findIndex((t) => t && t.id === track.id);
    if (start === -1) { list.unshift(track); start = 0; }
    const startTrack = list[start];

    this.originalQueue = [...list];
    if (this.shuffle) {
      this.queue = this._shuffled(list, startTrack);
      start = 0;
    } else {
      this.queue = list;
    }
    this._loadIndex(start, true);
  }

  playIndex(index) { this._loadIndex(index, true); }

  togglePlay() {
    if (!this.currentTrack) {
      if (this.queue.length) this._loadIndex(0, true);
      return;
    }
    if (this.audio.paused) this._play();
    else this.audio.pause();
  }

  play() { if (this.currentTrack) this._play(); }
  pause() { this.audio.pause(); }

  next() {
    if (!this.queue.length) return;
    if (this.currentIndex < this.queue.length - 1) this._loadIndex(this.currentIndex + 1, true);
    else if (this.repeat !== "off") this._loadIndex(0, true);
    else this.emit("ended", { track: this.currentTrack });
  }

  prev() {
    if (!this.queue.length) return;
    if (this.currentTime > 3 || this.currentIndex <= 0) {
      if (this.currentIndex <= 0 && this.repeat === "all" && this.currentTime <= 3 && this.queue.length > 1) {
        this._loadIndex(this.queue.length - 1, true);
        return;
      }
      this.seek(0);
      return;
    }
    this._loadIndex(this.currentIndex - 1, true);
  }

  seek(seconds) {
    const d = this.duration;
    const t = clamp(seconds, 0, d > 0 ? d : Math.max(0, Number(seconds) || 0));
    try { this.audio.currentTime = t; } catch { /* not seekable yet */ }
    this._emitTime(true);
  }

  seekBy(delta) { this.seek(this.currentTime + Number(delta || 0)); }

  getTempoState() {
    const semitones = this.linkPitch ? Number((12 * Math.log2(this.playbackRate)).toFixed(1)) : 0;
    return {
      rate: this.playbackRate,
      semitones,
      linkPitch: this.linkPitch,
      keepForNext: this.keepTempoForNext,
      reverbEnabled: this.reverbEnabled,
      reverbMix: this.reverbMix,
    };
  }

  _emitTempoChange() {
    const t = this.getTempoState();
    this.emit("ratechange", t);
    this.emit("tempochange", t);
  }

  setPlaybackRate(rate) {
    this.playbackRate = Number(clamp(rate, 0.5, 2.0).toFixed(2));
    this.audio.playbackRate = this.playbackRate;
    this._applyPitchSetting();
    this._emitTempoChange();
  }

  setPitchSemitones(st) {
    const clamped = clamp(st, -12, 12);
    this.linkPitch = true;
    this.playbackRate = Number(clamp(Math.pow(2, clamped / 12), 0.5, 2.0).toFixed(2));
    this.audio.playbackRate = this.playbackRate;
    this._applyPitchSetting();
    this._emitTempoChange();
  }

  setLinkPitch(linked) {
    this.linkPitch = !!linked;
    this._applyPitchSetting();
    this._emitTempoChange();
  }

  setKeepTempoForNext(keep) {
    this.keepTempoForNext = !!keep;
    this._emitTempoChange();
  }

  setReverb(enabled, mix) {
    if (typeof enabled === "boolean") this.reverbEnabled = enabled;
    if (mix !== undefined) this.reverbMix = clamp(mix, 0.08, 0.85);
    if (this.reverbEnabled) this._ensureContext();
    this._applyReverbMix();
    this._emitTempoChange();
  }

  resetTempo() {
    this.playbackRate = 1.0;
    this.linkPitch = false;
    this.reverbEnabled = false;
    this.reverbMix = 0.42;
    this.audio.playbackRate = 1.0;
    this._applyPitchSetting();
    this._applyReverbMix();
    this._emitTempoChange();
  }

  // ---------- Volume ----------
  setVolume(v) {
    this.volume = clamp(v, 0, 1);
    if (this.volume > 0 && this.muted) this.muted = false;
    this._applyGain();
    this.emit("volumechange", { volume: this.volume, muted: this.muted });
  }

  toggleMute() {
    this.muted = !this.muted;
    this._applyGain();
    this.emit("volumechange", { volume: this.volume, muted: this.muted });
  }

  // ---------- Modes ----------
  setShuffle(on) {
    on = !!on;
    if (on === this.shuffle) return;
    this.shuffle = on;
    const current = this.currentTrack;
    if (this.queue.length) {
      if (on) {
        this.originalQueue = [...this.queue];
        this.queue = this._shuffled(this.queue, current);
        this.currentIndex = current ? 0 : -1;
      } else {
        const base = this.originalQueue.length ? this.originalQueue : this.queue;
        // keep tracks added while shuffled
        const extra = this.queue.filter((t) => !base.includes(t));
        this.queue = [...base, ...extra];
        this.currentIndex = current ? this.queue.indexOf(current) : -1;
      }
      this.emit("queuechange", { queue: [...this.queue], currentIndex: this.currentIndex });
    }
    this.emit("modechange", { shuffle: this.shuffle, repeat: this.repeat });
  }

  toggleShuffle() { this.setShuffle(!this.shuffle); return this.shuffle; }

  setRepeat(mode) {
    this.repeat = REPEAT_MODES.includes(mode) ? mode : "off";
    this.emit("modechange", { shuffle: this.shuffle, repeat: this.repeat });
  }

  cycleRepeat() {
    const i = REPEAT_MODES.indexOf(this.repeat);
    this.setRepeat(REPEAT_MODES[(i + 1) % REPEAT_MODES.length]);
    return this.repeat;
  }

  // ---------- Queue ----------
  addToQueue(track) {
    if (!track) return;
    this.queue.push(track);
    if (this.shuffle) this.originalQueue.push(track);
    if (this.currentIndex === -1) {
      this._loadIndex(this.queue.length - 1, false);
      return;
    }
    this.emit("queuechange", { queue: [...this.queue], currentIndex: this.currentIndex });
  }

  playNext(track) {
    if (!track) return;
    if (this.currentIndex === -1) { this.addToQueue(track); return; }
    this.queue.splice(this.currentIndex + 1, 0, track);
    if (this.shuffle) this.originalQueue.push(track);
    this.emit("queuechange", { queue: [...this.queue], currentIndex: this.currentIndex });
  }

  removeFromQueue(index) {
    if (index < 0 || index >= this.queue.length) return;
    const [removed] = this.queue.splice(index, 1);
    this.originalQueue = this.originalQueue.filter((t) => t !== removed);
    if (index < this.currentIndex) {
      this.currentIndex--;
    } else if (index === this.currentIndex) {
      if (this.queue.length) {
        this._loadIndex(Math.min(index, this.queue.length - 1), this.isPlaying);
        return;
      }
      this.currentIndex = -1;
      this.audio.pause();
      this.audio.removeAttribute("src");
      this.audio.load();
      this.emit("trackchange", { track: null, index: -1, queue: [] });
    }
    this.emit("queuechange", { queue: [...this.queue], currentIndex: this.currentIndex });
  }

  moveInQueue(fromIndex, toIndex) {
    if (
      fromIndex === toIndex ||
      fromIndex < 0 || fromIndex >= this.queue.length ||
      toIndex < 0 || toIndex >= this.queue.length
    ) return;
    const [moved] = this.queue.splice(fromIndex, 1);
    this.queue.splice(toIndex, 0, moved);
    if (this.currentIndex === fromIndex) {
      this.currentIndex = toIndex;
    } else if (fromIndex < this.currentIndex && toIndex >= this.currentIndex) {
      this.currentIndex--;
    } else if (fromIndex > this.currentIndex && toIndex <= this.currentIndex) {
      this.currentIndex++;
    }
    this.emit("queuechange", { queue: [...this.queue], currentIndex: this.currentIndex });
  }

  clearQueue(keepCurrent = true) {
    const current = this.currentTrack;
    if (keepCurrent && current) {
      this.queue = [current];
      this.originalQueue = [current];
      this.currentIndex = 0;
    } else {
      this.queue = [];
      this.originalQueue = [];
      this.currentIndex = -1;
      this.audio.pause();
    }
    this.emit("queuechange", { queue: [...this.queue], currentIndex: this.currentIndex });
  }

  // ---------- EQ ----------
  setEqEnabled(enabled) {
    this.eqEnabled = !!enabled;
    if (this.ctx && this.filters.length) {
      for (let i = 0; i < this.filters.length; i++) {
        const g = this.eqEnabled ? (this.eqBands[i] || 0) : 0;
        this.filters[i].gain.setTargetAtTime(g, this.ctx.currentTime, 0.02);
      }
    }
    this.emit("eqchange", { bands: [...this.eqBands], preset: this.eqPreset, enabled: this.eqEnabled });
  }

  setEqBand(index, gainDb, { silent = false } = {}) {
    if (index < 0 || index >= 10) return;
    const g = clamp(gainDb, EQ_MIN_DB, EQ_MAX_DB);
    this.eqBands[index] = g;
    const f = this.filters[index];
    if (f && this.ctx) f.gain.setTargetAtTime(this.eqEnabled ? g : 0, this.ctx.currentTime, 0.02);
    if (!silent) {
      this.eqPreset = this._matchPreset() || "Custom";
      this.emit("eqchange", { bands: [...this.eqBands], preset: this.eqPreset, enabled: this.eqEnabled });
    }
  }

  setEqBands(bands, presetName) {
    if (!Array.isArray(bands)) return;
    for (let i = 0; i < 10; i++) this.setEqBand(i, bands[i] ?? 0, { silent: true });
    this.eqPreset = presetName || this._matchPreset() || "Custom";
    this.emit("eqchange", { bands: [...this.eqBands], preset: this.eqPreset, enabled: this.eqEnabled });
  }

  applyPreset(name) {
    const bands = EQ_PRESETS[name];
    if (!bands) return false;
    this.setEqBands(bands, name);
    return true;
  }

  _matchPreset() {
    for (const [name, bands] of Object.entries(EQ_PRESETS)) {
      if (bands.every((v, i) => Math.abs(v - this.eqBands[i]) < 0.01)) return name;
    }
    return null;
  }

  getPresetNames() { return Object.keys(EQ_PRESETS); }

  // ---------- Visualizer ----------
  getFrequencyData() {
    if (!this.analyser) return this._freqData;
    this.analyser.getByteFrequencyData(this._freqData);
    return this._freqData;
  }

  destroy() {
    this.audio.pause();
    this.audio.removeAttribute("src");
    this._listeners.clear();
    if (this.ctx) this.ctx.close().catch(() => {});
  }
}

export default AudioEngine;
