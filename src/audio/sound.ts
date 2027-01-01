/**
 * 1:1 完整复刻 v14.2 音频引擎（mixer.js + scene_music.js + game.js + combat.js）：
 * - 异步后台拉取 4 段 MP3（mountain / charm / spellSound / freeze），零阻塞首屏
 * - 完整八大秘境古风五声编曲（琵琶/古琴/二胡/洞箫/颂钵/木鱼/战鼓/氛围垫音）
 * - 完整程序化音效：21 声骰盅空腔哗啦(clatter)、3 级实心台面落骰弹跳(dieLandSfx)、
 *   玉骨点选退回换位(dieClickSfx)、10 只怪物各自专属反击音效(counterSfx)、
 *   方案 E 柔焰起火与持续暖焰呼吸底噪(playFlameSfx / syncFireLoop)、7 档剑诀与 3 档时停音效
 */
interface SceneTrack {
  bpm: number;
  mel: number[];
  bass: number[];
  arp: number[];
  lead: 'pluck' | 'pipa' | 'guqin' | 'erhu' | 'xiao' | 'bow';
  bright: number;
  vibRate?: number;
  vibDepth?: number;
  drumPat: number[];
  woodPat: number[];
  bellNote: number;
  bellStep: number;
  bellAlt?: number;
  pad?: number[];
}

const mHz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

const SCENE_TRACKS: Record<number, SceneTrack> = {
  1: {
    bpm: 114,
    mel: [74, 0, 77, 79, 81, 0, 79, 77, 74, 72, 74, 77, 79, 0, 74, 0, 81, 0, 84, 81, 79, 77, 74, 72, 74, 77, 75, 74, 72, 0, 74, 0],
    bass: [50, 0, 0, 0, 57, 0, 0, 0, 53, 0, 0, 0, 55, 0, 57, 0, 50, 0, 0, 0, 57, 0, 0, 0, 55, 0, 53, 0, 50, 0, 57, 0],
    arp: [62, 65, 69, 65, 62, 67, 69, 67],
    lead: 'pluck', bright: 4.1,
    drumPat: [1, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 1, 0, 0, 0, 0],
    woodPat: [0, 0, 1, 0, 2, 0, 0, 1, 0, 0, 1, 0, 2, 0, 1, 0],
    bellNote: 86, bellStep: 0, pad: [50, 57],
  },
  2: {
    bpm: 74,
    mel: [64, 0, 0, 67, 69, 0, 0, 0, 71, 0, 69, 67, 64, 0, 0, 0, 72, 0, 71, 0, 69, 0, 65, 64, 62, 0, 64, 0, 59, 0, 0, 0],
    bass: [40, 0, 0, 0, 0, 0, 0, 0, 47, 0, 0, 0, 0, 0, 0, 0, 45, 0, 0, 0, 0, 0, 0, 0, 43, 0, 0, 0, 40, 0, 0, 0],
    arp: [52, 0, 59, 0, 55, 0, 64, 0],
    lead: 'guqin', bright: 2.3,
    drumPat: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    woodPat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    bellNote: 88, bellStep: 8, bellAlt: 83, pad: [40, 47],
  },
  3: {
    bpm: 72,
    mel: [60, 0, 0, 62, 65, 0, 0, 67, 65, 0, 62, 0, 60, 0, 0, 0, 67, 0, 0, 69, 67, 0, 65, 62, 60, 0, 57, 0, 60, 0, 0, 0],
    bass: [48, 0, 0, 0, 0, 0, 0, 0, 43, 0, 0, 0, 0, 0, 0, 0, 45, 0, 0, 0, 0, 0, 0, 0, 43, 0, 0, 0, 48, 0, 0, 0],
    arp: [0, 0, 60, 0, 0, 0, 67, 0],
    lead: 'bow', bright: 2.1, vibRate: 4.2, vibDepth: 4,
    drumPat: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    woodPat: [1, 0, 1, 0, 1, 0, 2, 1, 1, 0, 1, 0, 1, 0, 2, 0],
    bellNote: 72, bellStep: 0, bellAlt: 67, pad: [48, 55],
  },
  4: {
    bpm: 88,
    mel: [69, 0, 72, 74, 75, 74, 72, 0, 76, 0, 74, 72, 69, 0, 0, 0, 72, 0, 74, 76, 79, 76, 75, 74, 72, 74, 72, 69, 64, 0, 69, 0],
    bass: [45, 0, 0, 0, 52, 0, 0, 0, 50, 0, 0, 0, 52, 0, 0, 0, 45, 0, 0, 0, 52, 0, 0, 0, 50, 0, 48, 0, 45, 0, 52, 0],
    arp: [57, 0, 64, 0, 60, 0, 64, 0],
    lead: 'erhu', bright: 3.0, vibRate: 5.8, vibDepth: 9,
    drumPat: [1, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0],
    woodPat: [0, 0, 2, 0, 0, 0, 2, 0, 0, 0, 2, 0, 0, 0, 2, 1],
    bellNote: 81, bellStep: 16, pad: [45, 52],
  },
  5: {
    bpm: 92,
    mel: [79, 0, 81, 83, 86, 0, 83, 81, 79, 0, 76, 79, 81, 0, 0, 0, 86, 0, 88, 86, 83, 81, 79, 76, 74, 76, 79, 81, 79, 0, 0, 0],
    bass: [55, 0, 0, 0, 62, 0, 0, 0, 59, 0, 0, 0, 62, 0, 0, 0, 52, 0, 0, 0, 59, 0, 0, 0, 57, 0, 62, 0, 55, 0, 0, 0],
    arp: [67, 69, 71, 74, 76, 74, 71, 69],
    lead: 'xiao', bright: 4.6, vibRate: 4.8, vibDepth: 5,
    drumPat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    woodPat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    bellNote: 91, bellStep: 0, bellAlt: 86, pad: [55, 62],
  },
  6: {
    bpm: 102,
    mel: [74, 0, 74, 77, 81, 0, 79, 77, 74, 0, 72, 74, 77, 0, 0, 0, 81, 0, 84, 81, 79, 77, 74, 72, 69, 72, 74, 77, 74, 0, 0, 0],
    bass: [50, 0, 50, 0, 57, 0, 57, 0, 53, 0, 53, 0, 55, 0, 57, 0, 50, 0, 50, 0, 55, 0, 55, 0, 53, 0, 52, 0, 50, 0, 57, 0],
    arp: [62, 69, 65, 69, 62, 67, 69, 65],
    lead: 'xiao', bright: 3.8, vibRate: 5.0, vibDepth: 6,
    drumPat: [1, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0, 0],
    woodPat: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
    bellNote: 86, bellStep: 0, bellAlt: 81, pad: [50, 57],
  },
  7: {
    bpm: 122,
    mel: [76, 76, 79, 76, 83, 0, 82, 83, 86, 83, 79, 76, 74, 76, 79, 0, 83, 83, 86, 83, 88, 0, 86, 83, 82, 79, 76, 74, 76, 0, 71, 0],
    bass: [40, 40, 47, 40, 43, 43, 47, 43, 45, 45, 47, 45, 43, 42, 40, 47, 40, 40, 47, 40, 45, 45, 48, 45, 46, 45, 43, 42, 40, 0, 47, 0],
    arp: [64, 67, 71, 67, 64, 70, 71, 67],
    lead: 'pipa', bright: 5.0,
    drumPat: [1, 0, 1, 0, 0, 1, 1, 0, 1, 0, 1, 0, 1, 0, 1, 1],
    woodPat: [0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 2, 0, 1, 0],
    bellNote: 52, bellStep: 0, bellAlt: 76, pad: [40, 47],
  },
};

export class SoundEngine {
  musicOn = true;
  soundOn = true;
  private ctx: AudioContext | null = null;
  private fxBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private duckBus: GainNode | null = null;
  private mountainGain: GainNode | null = null;
  private mountainEl: HTMLAudioElement | null = null;
  private mountainDuckTimer: number | null = null;
  private mountainDuckLevel = 1;
  private synthGain: GainNode | null = null;
  private synthIn: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private fireNoiseBuf: AudioBuffer | null = null;
  private emberNoiseBuf: AudioBuffer | null = null;
  private fireBedSrc: AudioBufferSourceNode | null = null;
  private fireBedLfo: OscillatorNode | null = null;
  private fireBedGain: GainNode | null = null;
  private fireBedFlt: BiquadFilterNode | null = null;
  private fireCrackleTimer: number | null = null;
  private fireTargetHeat = 0;

  private decoded: Record<string, AudioBuffer> = {};
  private cache: Record<string, Promise<ArrayBuffer | null>> = {};
  private started: Record<string, boolean> = {};
  private activeScene = -1;
  private timer: number | null = null;
  private step = 0;
  private nextTime = 0;

  constructor() {
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => this.applyMix());
    }
  }

  prefetch(): void {
    if (typeof fetch === 'undefined') return;
    this.ensureMountainEl();
    for (const id of ['charm', 'spellSound', 'freeze']) {
      this.fetchClip(id);
    }
  }

  private fetchClip(id: string): Promise<ArrayBuffer | null> {
    if (!this.cache[id]) {
      this.cache[id] = fetch(`./audio/${id}.mp3`, { priority: 'auto' })
        .then((r) => (r.ok ? r.arrayBuffer() : null))
        .catch(() => null)
        .then((buf) => {
          if (!buf) delete this.cache[id];
          return buf;
        });
    }
    return this.cache[id];
  }

  // 音频设备的首次初始化可能阻塞数百毫秒。加载画面内建图，用户手势后再恢复播放。
  prepareContext(): void {
    if (typeof window === 'undefined') return;
    try {
      if (!this.ctx) {
        const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const a = (this.ctx = new AC());
        this.fxBus = a.createGain();
        this.musicBus = a.createGain();
        this.duckBus = a.createGain();
        this.mountainGain = a.createGain();
        this.synthGain = a.createGain();
        this.musicBus.gain.value = 0;
        this.mountainGain.gain.value = this.activeScene > 0 ? 0 : 1;
        this.synthGain.gain.value = this.activeScene > 0 ? 0.88 : 0;

        this.fxBus.connect(a.destination);
        this.mountainGain.connect(this.duckBus);
        this.synthGain.connect(this.duckBus);
        this.duckBus.connect(this.musicBus);
        this.musicBus.connect(a.destination);

        // 古风山谷空间混响总线（1:1 复刻 scene_music.js）
        const lpf = a.createBiquadFilter();
        lpf.type = 'lowpass';
        lpf.frequency.value = 3900;
        lpf.Q.value = 0.6;
        const dly = a.createDelay(1);
        dly.delayTime.value = 0.27;
        const fb = a.createGain();
        fb.gain.value = 0.25;
        const wet = a.createGain();
        wet.gain.value = 0.24;
        this.synthIn = a.createGain();
        this.synthIn.connect(lpf);
        lpf.connect(this.synthGain);
        lpf.connect(dly);
        dly.connect(fb);
        fb.connect(dly);
        dly.connect(wet);
        wet.connect(this.synthGain);

        const sr = a.sampleRate;
        this.noiseBuf = a.createBuffer(1, Math.floor(sr * 0.18), sr);
        const x = this.noiseBuf.getChannelData(0);
        for (let i = 0; i < x.length; i++) x[i] = Math.random() * 2 - 1;

        // 2.6 秒无缝超柔棕噪声（方案 E 火舌呼吸暖焰底噪）+ 80ms 炭火火星瞬态
        const fLen = Math.floor(sr * 2.6);
        this.fireNoiseBuf = a.createBuffer(1, fLen, sr);
        const fx = this.fireNoiseBuf.getChannelData(0);
        let last = 0;
        for (let i = 0; i < fLen; i++) {
          last = (last + 0.028 * (Math.random() * 2 - 1)) / 1.028;
          fx[i] = Math.max(-1, Math.min(1, last * 3.8));
        }
        const fade = Math.floor(sr * 0.06);
        for (let i = 0; i < fade; i++) {
          const k = i / fade;
          fx[fLen - fade + i] = fx[fLen - fade + i] * (1 - k) + fx[i] * k;
        }
        this.emberNoiseBuf = a.createBuffer(1, Math.floor(sr * 0.08), sr);
        const ex = this.emberNoiseBuf.getChannelData(0);
        for (let i = 0; i < ex.length; i++) ex[i] = (Math.random() * 2 - 1) * Math.exp(-i / (sr * 0.008));

        this.applyMix();
        a.onstatechange = () => {
          this.applyMix();
        };
      }
      this.ensureMountainEl();
    } catch {
      this.ctx = null;
    }
  }

  private ensureMountainEl(): HTMLAudioElement | null {
    if (typeof Audio === 'undefined') return null;
    if (!this.mountainEl) {
      const el = new Audio('./audio/mountain.mp3');
      el.loop = true;
      el.preload = 'auto';
      el.setAttribute('playsinline', '');
      el.setAttribute('webkit-playsinline', '');
      el.volume = 0;
      this.mountainEl = el;
    }
    return this.mountainEl;
  }

  private syncMountainEl(fromGesture = false): void {
    const el = this.ensureMountainEl();
    if (!el) return;
    const hidden = typeof document !== 'undefined' && document.hidden;
    const shouldPlay = this.musicOn && !hidden && this.activeScene <= 0;
    if (!shouldPlay) {
      el.volume = 0;
      if (!el.paused) el.pause();
      return;
    }
    el.volume = Math.max(0, Math.min(1, 0.42 * this.mountainDuckLevel));
    if (el.paused || fromGesture) {
      try {
        const p = el.play();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch {
        // 浏览器自动播放受限时，等下一次用户手势解锁。
      }
    }
  }

  unlock(): void {
    // 必须在用户手势同步栈内直接调用 HTMLAudioElement.play()，满足 iOS WKWebView/Safari 策略。
    this.syncMountainEl(true);
    if (!this.ctx) this.prepareContext();
    if (!this.ctx) return;
    try {
      const st = this.ctx.state as AudioContextState | 'interrupted';
      if (st === 'suspended' || st === 'interrupted') {
        this.ctx.resume().then(() => {
          this.applyMix();
        }).catch(() => {});
      } else {
        this.applyMix();
      }

      const a = this.ctx;
      for (const id of ['charm', 'spellSound', 'freeze']) {
        if (this.started[id] || this.decoded[id]) continue;
        this.started[id] = true;
        this.fetchClip(id).then((buf) => {
          if (!buf) { this.started[id] = false; return; }
          a.decodeAudioData(
            buf.slice(0),
            (buffer) => {
              this.decoded[id] = buffer;
            },
            () => { this.started[id] = false; },
          );
        });
      }
    } catch {
      // ignore audio context block
    }
  }

  setFlags(musicOn: boolean, soundOn: boolean): void {
    this.musicOn = musicOn;
    this.soundOn = soundOn;
    if (musicOn || soundOn) this.unlock();
    this.applyMix();
  }

  setScene(sceneId: number): void {
    if (sceneId === this.activeScene) {
      this.syncSceneSynth();
      return;
    }
    this.activeScene = sceneId;
    this.step = 0;
    if (this.ctx) this.nextTime = this.ctx.currentTime + 0.08;
    this.syncSceneSynth();
  }

  applyMix(): void {
    const hidden = typeof document !== 'undefined' && document.hidden;
    this.syncMountainEl(false);
    if (!this.ctx || !this.fxBus || !this.musicBus) return;
    this.fxBus.gain.setTargetAtTime(this.soundOn ? 1 : 0, this.ctx.currentTime, 0.01);
    this.musicBus.gain.setTargetAtTime(this.musicOn && !hidden ? 0.42 : 0, this.ctx.currentTime, 0.08);
    this.syncSceneSynth();
    if (!this.soundOn || hidden) this.stopFireLoop(true);
    else if (this.fireTargetHeat >= 0.08) this.syncFireLoop(this.fireTargetHeat);
  }

  duck(level: number, sec: number): void {
    this.mountainDuckLevel = Math.max(0, Math.min(1, level));
    if (this.mountainEl && this.musicOn && this.activeScene <= 0) {
      this.mountainEl.volume = 0.42 * this.mountainDuckLevel;
    }
    if (this.mountainDuckTimer !== null) clearTimeout(this.mountainDuckTimer);
    this.mountainDuckTimer = window.setTimeout(() => {
      this.mountainDuckLevel = 1;
      this.mountainDuckTimer = null;
      this.syncMountainEl(false);
    }, Math.max(80, Math.round((sec + 0.16) * 1000)));
    if (!this.ctx || !this.duckBus) return;
    const t = this.ctx.currentTime;
    this.duckBus.gain.cancelScheduledValues(t);
    this.duckBus.gain.setTargetAtTime(level, t, 0.035);
    this.duckBus.gain.setTargetAtTime(1, t + sec, 0.16);
  }

  sample(id: 'charm' | 'spellSound' | 'freeze', level = 0.8, speed = 1, dt = 0): void {
    if (!this.ctx || !this.fxBus || !this.soundOn || !this.decoded[id]) return;
    const src = this.ctx.createBufferSource();
    const vol = this.ctx.createGain();
    src.buffer = this.decoded[id];
    src.playbackRate.value = speed;
    vol.gain.value = level;
    src.connect(vol);
    vol.connect(this.fxBus);
    src.start(this.ctx.currentTime + dt);
  }

  /** 1:1 复刻 v14.2 通用合成音效原语 sound(freq, len, level, fall, when, type) */
  sound(
    freq: number,
    len: number,
    level: number,
    fall = 0.58,
    when = 0,
    type: OscillatorType | 'noise' = 'sine',
  ): void {
    const a = this.ctx;
    if (!a || !this.fxBus || !this.soundOn || a.state !== 'running') return;
    const start = a.currentTime + when;
    const env = a.createGain();
    if (type === 'noise') {
      if (!this.noiseBuf) return;
      const o = a.createBufferSource();
      o.buffer = this.noiseBuf;
      const eq = a.createBiquadFilter();
      eq.type = 'bandpass';
      eq.frequency.value = freq;
      eq.Q.value = 1.8;
      o.connect(eq);
      eq.connect(env);
      env.gain.setValueAtTime(0.0001, start);
      env.gain.exponentialRampToValueAtTime(Math.max(0.0002, level), start + 0.003);
      env.gain.exponentialRampToValueAtTime(0.0001, start + len);
      env.connect(this.fxBus);
      o.start(start);
      o.stop(start + len + 0.01);
    } else {
      const o = a.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(Math.max(20, freq), start);
      o.frequency.exponentialRampToValueAtTime(Math.max(20, freq * fall), start + len);
      o.connect(env);
      env.gain.setValueAtTime(0.0001, start);
      env.gain.exponentialRampToValueAtTime(Math.max(0.0002, level), start + 0.003);
      env.gain.exponentialRampToValueAtTime(0.0001, start + len);
      env.connect(this.fxBus);
      o.start(start);
      o.stop(start + len + 0.01);
    }
  }

  /** 1:1 复刻 v14.2 计分/点击递增脆音 */
  tick(i = 0, element = false): void {
    const f = (element ? 785 : 495) * Math.pow(1.077, i);
    this.sound(f, 0.122, 0.046, 0.94);
    this.sound(f * 2.16, 0.074, 0.016, 0.82);
    this.sound(2200, 0.032, 0.059, 1, 0, 'noise');
  }

  /** 1:1 复刻 v14.2 骰盅摇动空腔 21 声密集撞击哗啦声 */
  clatter(): void {
    this.sound(176, 0.17, 0.09, 0.38);
    for (let j = 0; j < 21; j++) {
      const dt = 0.04 + j * 0.033 + Math.random() * 0.017;
      this.sound(1000 + 1800 * Math.random(), 0.05, 0.082, 1, dt, 'noise');
      this.sound(375 + Math.random() * 445, 0.04, 0.022, 0.62, dt);
    }
  }

  diceRattle(): void {
    this.clatter();
  }

  /** 1:1 复刻 v14.2 骰子落地 3 级实心台面沉响 + 玉骨瞬态 */
  dieLandSfx(step = 0): void {
    const gain = [0.115, 0.062, 0.032][step] ?? 0.025;
    const jitter = 0.92 + Math.random() * 0.16;
    this.sound((185 + step * 28) * jitter, 0.044 - step * 0.008, gain, 0.46, 0, 'sine');
    this.sound((2480 + step * 220) * jitter, 0.016, gain * 0.34, 0.62, 0, 'triangle');
    this.sound(3400 * jitter, 0.01, gain * 0.22, 0.8, 0, 'noise');
  }

  /** 1:1 复刻 v14.2 点选 / 退回 / 换位骰子的玉骨清脆敲击声 */
  dieClickSfx(mode: 'pick' | 'drop' | 'swap' = 'pick'): void {
    if (mode === 'drop') {
      this.sound(480, 0.055, 0.048, 0.68, 0, 'triangle');
      this.sound(1180, 0.022, 0.032, 0.85, 0, 'noise');
    } else if (mode === 'swap') {
      this.sound(580, 0.045, 0.045, 1.15, 0, 'triangle');
      this.sound(760, 0.055, 0.042, 0.95, 0.035, 'triangle');
      this.sound(1600, 0.02, 0.03, 1, 0, 'noise');
    } else {
      this.sound(590, 0.06, 0.052, 1.22, 0, 'triangle');
      this.sound(1850, 0.024, 0.038, 1, 0, 'noise');
    }
  }

  /** 1:1 复刻 v14.2 全部 10 只怪物各自专属反击音效 */
  counterSfx(id: number): void {
    if (id === 0) {
      this.sound(760, 0.11, 0.08, 1.9, 0, 'triangle');
      this.sound(1320, 0.09, 0.07, 0.35, 0.06, 'noise');
    } else if (id === 1) {
      this.sound(135, 0.22, 0.09, 0.45, 0, 'sawtooth');
      for (let k = 0; k < 3; k++) this.sound(920 - k * 140, 0.07, 0.08, 0.4, k * 0.055, 'noise');
    } else if (id === 2) {
      this.sound(640, 0.18, 0.055, 1.45, 0, 'sine');
      for (let k = 0; k < 3; k++) this.sound(1180 + k * 160, 0.07, 0.06, 0.5, k * 0.06, 'triangle');
    } else if (id === 3) {
      this.sound(98, 0.3, 0.1, 0.32, 0, 'sawtooth');
      this.sound(310, 0.22, 0.08, 0.55, 0.04, 'noise');
      this.sound(480, 0.14, 0.05, 0.72, 0.12, 'square');
    } else if (id === 4) {
      this.sound(68, 0.42, 0.14, 0.22, 0, 'sawtooth');
      this.sound(115, 0.36, 0.12, 0.28, 0.04, 'triangle');
      this.sound(380, 0.26, 0.11, 0.18, 0.06, 'noise');
    } else if (id === 5) {
      this.sound(1460, 0.14, 0.06, 0.52, 0, 'sawtooth');
      for (let k = 0; k < 4; k++) this.sound(1240 - k * 90, 0.06, 0.05, 0.45, k * 0.04, 'noise');
    } else if (id === 6) {
      this.sound(520, 0.32, 0.055, 1.18, 0, 'sine');
      this.sound(780, 0.28, 0.04, 0.86, 0.05, 'sine');
      this.sound(940, 0.22, 0.04, 0.32, 0.1, 'noise');
    } else if (id === 7) {
      this.sound(1920, 0.14, 0.065, 1.32, 0, 'triangle');
      this.sound(280, 0.18, 0.09, 0.25, 0.05, 'noise');
      this.sound(135, 0.26, 0.09, 0.3, 0.08, 'sawtooth');
    } else if (id === 8) {
      this.sound(165, 0.28, 0.08, 0.7, 0, 'sine');
      this.sound(250, 0.22, 0.07, 1.4, 0.06, 'triangle');
      this.sound(640, 0.26, 0.09, 0.22, 0.08, 'noise');
    } else {
      this.sound(62, 0.48, 0.15, 0.2, 0, 'sawtooth');
      this.sound(108, 0.4, 0.12, 0.32, 0.05, 'square');
      this.sound(1150, 0.18, 0.11, 0.35, 0.08, 'noise');
      this.sound(820, 0.2, 0.08, 0.45, 0.15, 'noise');
    }
  }

  /** 1:1 复刻 v14.2 3 档时停启动音效 */
  playStillStart(tier: number, durationMs: number): void {
    this.duck(0.02, durationMs / 1000 + 0.18);
    this.sample('freeze', tier === 6 ? 0.95 : tier === 5 ? 0.9 : 0.84, tier === 6 ? 0.86 : tier === 5 ? 0.94 : 1);
    this.sound(tier === 6 ? 96 : tier === 5 ? 112 : 130, 0.68, 0.125, 0.18);
    if (tier >= 5) this.sound(520, 0.25, 0.055, 1.6, 0.22);
    if (tier === 6) {
      this.sound(240, 0.5, 0.09, 0.35, 0.45);
      this.sound(880, 0.22, 0.05, 1.8, 0.75);
    }
  }

  /** 1:1 复刻 v14.2 7 档出剑法术音效 */
  attackHit(tier: number): void {
    if (tier === 0) {
      this.sound(1350, 0.16, 0.082, 0.2, 0.12, 'noise');
      return;
    }
    const vol = [0, 0.46, 0.6, 0.72, 0.82, 0.9, 0.98][tier] ?? 0.7;
    const rate = [1, 1.16, 0.88, 1.06, 1, 0.92, 0.84][tier] ?? 1;
    this.sample('spellSound', vol, rate);
    if (tier >= 2) {
      this.sound(115, 0.65, 0.128, 0.25, 0.2);
      this.sound(560, 0.17, 0.22, 0.24, 0.16, 'noise');
    }
    if (tier === 3) {
      this.sound(920, 0.14, 0.11, 0.35, 0.1);
      this.sound(1420, 0.1, 0.09, 0.4, 0.22, 'noise');
    }
    if (tier >= 4) this.sample('spellSound', 0.46, 0.72, 0.145);
    if (tier >= 5) this.sample('charm', 0.42, 1.18, 0.26);
    if (tier === 6) {
      this.sample('spellSound', 0.55, 0.58, 0.29);
      this.sound(85, 0.72, 0.14, 0.22, 0.32);
    }
  }

  /** 1:1 复刻 v14.2 方案 E 「火舌呼吸」持续暖焰底噪 + 火星声 */
  private emberPopSfx(delay = 0, vol = 0.016, freq = 2200): void {
    const a = this.ctx;
    if (!a || !this.fxBus || !this.soundOn || !this.emberNoiseBuf || a.state !== 'running') return;
    const t = a.currentTime + delay;
    const s = a.createBufferSource();
    s.buffer = this.emberNoiseBuf;
    const bp = a.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = freq;
    bp.Q.value = 3.2;
    const g = a.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.024);
    s.connect(bp);
    bp.connect(g);
    g.connect(this.fxBus);
    s.start(t);
    s.stop(t + 0.035);
  }

  private ensureFireBed(): void {
    const a = this.ctx;
    if (!a || !this.fxBus || !this.fireNoiseBuf || this.fireBedSrc) return;
    this.fireBedSrc = a.createBufferSource();
    this.fireBedSrc.buffer = this.fireNoiseBuf;
    this.fireBedSrc.loop = true;
    this.fireBedFlt = a.createBiquadFilter();
    this.fireBedFlt.type = 'lowpass';
    this.fireBedFlt.frequency.value = 230;
    this.fireBedLfo = a.createOscillator();
    this.fireBedLfo.frequency.value = 2.7;
    const lg = a.createGain();
    lg.gain.value = 75;
    this.fireBedLfo.connect(lg);
    lg.connect(this.fireBedFlt.frequency);
    this.fireBedGain = a.createGain();
    this.fireBedGain.gain.value = 0;
    this.fireBedSrc.connect(this.fireBedFlt);
    this.fireBedFlt.connect(this.fireBedGain);
    this.fireBedGain.connect(this.fxBus);
    this.fireBedSrc.start();
    this.fireBedLfo.start();
  }

  syncFireLoop(intensity: number): void {
    this.fireTargetHeat = Math.max(0, Math.min(1, intensity || 0));
    const hidden = typeof document !== 'undefined' && document.hidden;
    if (!this.ctx || !this.soundOn || hidden || this.fireTargetHeat < 0.08 || this.ctx.state !== 'running') {
      if (this.fireCrackleTimer !== null) {
        clearInterval(this.fireCrackleTimer);
        this.fireCrackleTimer = null;
      }
      if (this.fireBedGain && this.ctx) {
        const t = this.ctx.currentTime;
        this.fireBedGain.gain.cancelScheduledValues(t);
        this.fireBedGain.gain.setTargetAtTime(0, t, 0.1);
      }
      return;
    }
    this.ensureFireBed();
    if (!this.fireBedGain) return;
    const t = this.ctx.currentTime;
    const targetVol = 0.026 + this.fireTargetHeat * 0.044;
    this.fireBedGain.gain.cancelScheduledValues(t);
    this.fireBedGain.gain.setTargetAtTime(targetVol, t, 0.14);
    if (this.fireBedFlt) this.fireBedFlt.frequency.setTargetAtTime(205 + this.fireTargetHeat * 125, t, 0.14);
    if (this.fireCrackleTimer === null) {
      this.fireCrackleTimer = window.setInterval(() => {
        if (!this.ctx || !this.soundOn || document.hidden || this.fireTargetHeat < 0.08 || this.ctx.state !== 'running') {
          this.stopFireLoop();
          return;
        }
        if (Math.random() < 0.3) {
          this.emberPopSfx(0, 0.011 + this.fireTargetHeat * 0.013, 2000 + Math.random() * 1400);
        }
      }, 320);
    }
  }

  stopFireLoop(immediate = false): void {
    this.fireTargetHeat = 0;
    if (this.fireCrackleTimer !== null) {
      clearInterval(this.fireCrackleTimer);
      this.fireCrackleTimer = null;
    }
    if (this.fireBedGain && this.ctx) {
      const t = this.ctx.currentTime;
      this.fireBedGain.gain.cancelScheduledValues(t);
      this.fireBedGain.gain.setTargetAtTime(0, t, immediate ? 0.01 : 0.12);
    }
  }

  playFlameSfx(lvl = 1): void {
    const a = this.ctx;
    if (!a || !this.fxBus || !this.soundOn || !this.fireNoiseBuf || a.state !== 'running') return;
    const t = a.currentTime;
    const s = a.createBufferSource();
    s.buffer = this.fireNoiseBuf;
    const lp = a.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(140, t);
    lp.frequency.exponentialRampToValueAtTime(360 + lvl * 75, t + 0.18);
    lp.frequency.exponentialRampToValueAtTime(200, t + 0.48);
    const g = a.createGain();
    const peak = 0.095 + lvl * 0.022;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.08);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
    s.connect(lp);
    lp.connect(g);
    g.connect(this.fxBus);
    s.start(t, Math.random() * 0.9);
    s.stop(t + 0.54);
    this.emberPopSfx(0.06, 0.016 + lvl * 0.005, 2050 + lvl * 240);
  }

  /** 道心免疫清脆钟鸣 */
  immuneChime(): void {
    if (!this.ctx || !this.fxBus || !this.soundOn) return;
    const a = this.ctx;
    const t = a.currentTime;
    for (const [f, delay] of [[880, 0], [1318, 0.06]]) {
      const o = a.createOscillator();
      const g = a.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(f, t + delay);
      g.gain.setValueAtTime(0.001, t + delay);
      g.gain.linearRampToValueAtTime(0.15, t + delay + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t + delay + 0.35);
      o.connect(g);
      g.connect(this.fxBus);
      o.start(t + delay);
      o.stop(t + delay + 0.38);
    }
  }

  private stopSynth(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private syncSceneSynth(): void {
    this.syncMountainEl(false);
    if (!this.ctx) return;
    const a = this.ctx;
    const t = a.currentTime;
    const useSynth = this.activeScene > 0;
    const hidden = typeof document !== 'undefined' && document.hidden;

    if (this.mountainGain) {
      this.mountainGain.gain.cancelScheduledValues(t);
      this.mountainGain.gain.setTargetAtTime(0, t, 0.08);
    }
    if (this.synthGain) {
      this.synthGain.gain.cancelScheduledValues(t);
      this.synthGain.gain.setTargetAtTime(useSynth ? 0.88 : 0, t, 0.22);
    }
    if (useSynth && this.musicOn && !hidden && a.state === 'running') {
      if (this.timer === null) {
        this.nextTime = a.currentTime + 0.06;
        this.timer = window.setInterval(() => {
          if (!this.ctx || !this.musicOn || document.hidden || this.activeScene <= 0 || this.ctx.state !== 'running') {
            this.stopSynth();
            return;
          }
          const tr = SCENE_TRACKS[this.activeScene];
          if (!tr) { this.stopSynth(); return; }
          const stepDur = 30 / tr.bpm;
          const horizon = this.ctx.currentTime + 0.22;
          if (this.nextTime < this.ctx.currentTime - 0.15) this.nextTime = this.ctx.currentTime + 0.04;
          while (this.nextTime < horizon) {
            this.scheduleStep(this.activeScene, this.step++, this.nextTime);
            this.nextTime += stepDur;
          }
        }, 90);
      }
    } else {
      this.stopSynth();
    }
  }

  /** 1:1 复刻 scene_music.js 全套 7 轨古风器乐（琵琶/古琴/二胡/洞箫/颂钵/木鱼/战鼓/氛围垫底） */
  private scheduleStep(id: number, step: number, t: number): void {
    const tr = SCENE_TRACKS[id];
    const a = this.ctx;
    if (!tr || !a || !this.synthIn) return;
    const out = this.synthIn;
    const stepDur = 30 / tr.bpm;
    const i32 = step % 32;
    const i16 = step % 16;
    const i8 = step % 8;

    const smPluck = (at: number, freq: number, dur: number, vol: number, bright = 3.4) => {
      const o1 = a.createOscillator();
      const o2 = a.createOscillator();
      const flt = a.createBiquadFilter();
      const g = a.createGain();
      const g2 = a.createGain();
      o1.type = 'triangle';
      o1.frequency.setValueAtTime(freq, at);
      o2.type = 'sawtooth';
      o2.frequency.setValueAtTime(freq * 2, at);
      g2.gain.value = 0.16;
      flt.type = 'lowpass';
      flt.frequency.setValueAtTime(Math.min(5200, freq * bright), at);
      flt.frequency.exponentialRampToValueAtTime(Math.max(260, freq * 1.35), at + dur * 0.75);
      flt.Q.value = 1.2;
      g.gain.setValueAtTime(0.0001, at);
      g.gain.linearRampToValueAtTime(vol, at + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
      o1.connect(flt);
      o2.connect(g2);
      g2.connect(flt);
      flt.connect(g);
      g.connect(out);
      o1.start(at);
      o2.start(at);
      o1.stop(at + dur + 0.04);
      o2.stop(at + dur + 0.04);
    };

    const smBow = (at: number, freq: number, dur: number, vol: number, vibRate = 5, vibDepth = 5, erhu = false) => {
      const o = a.createOscillator();
      const lfo = a.createOscillator();
      const lg = a.createGain();
      const flt = a.createBiquadFilter();
      const g = a.createGain();
      o.type = erhu ? 'sawtooth' : 'triangle';
      o.frequency.setValueAtTime(freq * (erhu ? 0.985 : 1), at);
      if (erhu) o.frequency.exponentialRampToValueAtTime(freq, at + Math.min(0.11, dur * 0.3));
      lfo.frequency.value = vibRate;
      lg.gain.value = vibDepth;
      lfo.connect(lg);
      lg.connect(o.frequency);
      flt.type = erhu ? 'bandpass' : 'lowpass';
      flt.frequency.value = erhu ? freq * 2.2 : Math.min(3000, freq * 2.8);
      flt.Q.value = erhu ? 1.8 : 0.9;
      const atk = Math.min(0.14, dur * 0.32);
      g.gain.setValueAtTime(0.0001, at);
      g.gain.linearRampToValueAtTime(vol, at + atk);
      g.gain.setValueAtTime(vol * 0.88, at + dur * 0.74);
      g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
      o.connect(flt);
      flt.connect(g);
      g.connect(out);
      o.start(at);
      lfo.start(at);
      o.stop(at + dur + 0.05);
      lfo.stop(at + dur + 0.05);
    };

    const smBell = (at: number, freq: number, dur: number, vol: number, ratio = 2.01) => {
      const o1 = a.createOscillator();
      const o2 = a.createOscillator();
      const g1 = a.createGain();
      const g2 = a.createGain();
      o1.type = 'sine';
      o1.frequency.setValueAtTime(freq, at);
      o2.type = 'sine';
      o2.frequency.setValueAtTime(freq * ratio, at);
      g1.gain.setValueAtTime(0.0001, at);
      g1.gain.linearRampToValueAtTime(vol, at + 0.008);
      g1.gain.exponentialRampToValueAtTime(0.0001, at + dur);
      g2.gain.setValueAtTime(0.0001, at);
      g2.gain.linearRampToValueAtTime(vol * 0.38, at + 0.005);
      g2.gain.exponentialRampToValueAtTime(0.0001, at + dur * 0.52);
      o1.connect(g1);
      g1.connect(out);
      o2.connect(g2);
      g2.connect(out);
      o1.start(at);
      o2.start(at);
      o1.stop(at + dur + 0.04);
      o2.stop(at + dur + 0.04);
    };

    const smDrum = (at: number, f0: number, f1: number, dur: number, vol: number) => {
      const o = a.createOscillator();
      const g = a.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(f0, at);
      o.frequency.exponentialRampToValueAtTime(f1, at + dur);
      g.gain.setValueAtTime(0.0001, at);
      g.gain.linearRampToValueAtTime(vol, at + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
      o.connect(g);
      g.connect(out);
      o.start(at);
      o.stop(at + dur + 0.03);
      if (this.noiseBuf) {
        const n = a.createBufferSource();
        n.buffer = this.noiseBuf;
        const f = a.createBiquadFilter();
        f.type = 'bandpass';
        f.frequency.value = 320;
        f.Q.value = 1.4;
        const ng = a.createGain();
        ng.gain.setValueAtTime(vol * 0.28, at);
        ng.gain.exponentialRampToValueAtTime(0.0001, at + 0.06);
        n.connect(f);
        f.connect(ng);
        ng.connect(out);
        n.start(at);
        n.stop(at + 0.07);
      }
    };

    const smWood = (at: number, freq: number, vol: number) => {
      const o = a.createOscillator();
      const f = a.createBiquadFilter();
      const g = a.createGain();
      o.type = 'triangle';
      o.frequency.setValueAtTime(freq, at);
      o.frequency.exponentialRampToValueAtTime(freq * 0.88, at + 0.048);
      f.type = 'bandpass';
      f.frequency.value = freq;
      f.Q.value = 7;
      g.gain.setValueAtTime(0.0001, at);
      g.gain.linearRampToValueAtTime(vol, at + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.058);
      o.connect(f);
      f.connect(g);
      g.connect(out);
      o.start(at);
      o.stop(at + 0.068);
    };

    const smPad = (at: number, freq: number, dur: number, vol: number) => {
      const o = a.createOscillator();
      const f = a.createBiquadFilter();
      const g = a.createGain();
      o.type = 'triangle';
      o.frequency.setValueAtTime(freq, at);
      f.type = 'lowpass';
      f.frequency.value = freq * 2.1;
      g.gain.setValueAtTime(0.0001, at);
      g.gain.linearRampToValueAtTime(vol, at + dur * 0.35);
      g.gain.linearRampToValueAtTime(0.0001, at + dur);
      o.connect(f);
      f.connect(g);
      g.connect(out);
      o.start(at);
      o.stop(at + dur + 0.05);
    };

    const mn = tr.mel[i32];
    if (mn) {
      let hold = 1;
      for (let k = 1; k < 8 && !tr.mel[(i32 + k) % 32]; k++) hold++;
      const dur = Math.max(stepDur * 1.2, hold * stepDur * 0.95);
      const hz = mHz(mn);
      if (tr.lead === 'pluck') smPluck(t, hz, Math.min(1.1, dur * 1.2), 0.15, tr.bright);
      else if (tr.lead === 'pipa') {
        smPluck(t, hz, Math.min(0.75, dur * 1.1), 0.16, tr.bright);
        if (hold >= 2) smPluck(t + stepDur * 0.5, hz, 0.28, 0.09, tr.bright);
      } else if (tr.lead === 'guqin') smPluck(t, hz, Math.min(2.4, dur * 1.45), 0.17, tr.bright);
      else if (tr.lead === 'erhu') smBow(t, hz, dur * 1.04, 0.11, tr.vibRate, tr.vibDepth, true);
      else if (tr.lead === 'xiao') smBow(t, hz, dur * 1.05, 0.1, tr.vibRate, tr.vibDepth, false);
      else smBow(t, hz, dur * 1.08, 0.11, tr.vibRate || 4, tr.vibDepth || 4, false);
    }
    const bn = tr.bass[i32];
    if (bn) smPluck(t, mHz(bn), stepDur * (id === 7 ? 1.8 : 3.6), id === 7 ? 0.14 : 0.12, 1.9);
    const an = tr.arp[i8];
    if (an && (id !== 2 || step % 2 === 0)) smPluck(t, mHz(an), stepDur * (id === 5 ? 2.8 : 1.9), id === 5 ? 0.095 : 0.062, id === 5 ? 4.6 : 3.0);
    if (tr.drumPat[i16]) {
      const heavy = i16 === 0 || i16 === 8;
      smDrum(t, heavy ? 118 : 96, heavy ? 42 : 48, heavy ? 0.28 : 0.19, id === 7 ? (heavy ? 0.24 : 0.16) : (heavy ? 0.18 : 0.12));
    }
    const wp = tr.woodPat[i16];
    if (wp) {
      const f = id === 3 ? (wp === 2 ? 640 : 510) : (wp === 2 ? 1180 : 890);
      smWood(t, f, id === 3 ? 0.095 : 0.075);
    }
    if (i32 === tr.bellStep) {
      const ratio = id === 2 ? 2.76 : id === 7 ? 2.75 : id === 6 ? 2.42 : 2.01;
      smBell(t, mHz(tr.bellNote), id === 3 || id === 2 ? 3.4 : 2.2, id === 7 ? 0.14 : 0.085, ratio);
    } else if (tr.bellAlt && i32 === (tr.bellStep + 16) % 32) {
      smBell(t, mHz(tr.bellAlt), 2.1, 0.065, id === 2 ? 2.76 : 2.01);
    }
    if (i16 === 0 && tr.pad) {
      const pDur = stepDur * 16;
      for (const pn of tr.pad) smPad(t, mHz(pn), pDur, id === 3 || id === 2 ? 0.055 : 0.036);
    }
  }
  /** 符箓升阶蓄力光流音（从底向上染色的上升灵韵） */
  ascendChargeSfx(durSec = 0.82): void {
    if (!this.soundOn || !this.ctx || !this.fxBus) return;
    try {
      const a = this.ctx;
      const now = a.currentTime;
      const o = a.createOscillator();
      const o2 = a.createOscillator();
      const g = a.createGain();
      o.type = 'triangle';
      o2.type = 'sine';
      o.frequency.setValueAtTime(240, now);
      o.frequency.exponentialRampToValueAtTime(680, now + durSec);
      o2.frequency.setValueAtTime(360, now);
      o2.frequency.exponentialRampToValueAtTime(1020, now + durSec);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.16, now + durSec * 0.72);
      g.gain.exponentialRampToValueAtTime(0.0001, now + durSec + 0.06);
      o.connect(g);
      o2.connect(g);
      g.connect(this.fxBus);
      o.start(now);
      o2.start(now);
      o.stop(now + durSec + 0.08);
      o2.stop(now + durSec + 0.08);
    } catch { /* ignore */ }
  }

  /** 符箓升阶成功音效：五声清越金钟和弦 + 璀璨灵符爆发 */
  ascendSuccessSfx(): void {
    if (!this.soundOn || !this.ctx || !this.fxBus) return;
    try {
      const a = this.ctx;
      const now = a.currentTime;
      const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
      notes.forEach((hz, idx) => {
        const at = now + idx * 0.055;
        const o = a.createOscillator();
        const g = a.createGain();
        o.type = idx % 2 === 0 ? 'triangle' : 'sine';
        o.frequency.setValueAtTime(hz, at);
        g.gain.setValueAtTime(0.001, at);
        g.gain.linearRampToValueAtTime(0.18 - idx * 0.018, at + 0.015);
        g.gain.exponentialRampToValueAtTime(0.0001, at + 0.85);
        o.connect(g);
        g.connect(this.fxBus!);
        o.start(at);
        o.stop(at + 0.88);
      });
      this.sample('charm', 0.6, 1.24);
    } catch { /* ignore */ }
  }

  /** 符箓升阶失败音效：灵光半途断裂咔嚓 + 低沉熄火下坠 */
  ascendFailSfx(): void {
    if (!this.soundOn || !this.ctx || !this.fxBus) return;
    try {
      const a = this.ctx;
      const now = a.currentTime;
      // 1. 灵光崩裂短促咔嚓噪声
      if (this.noiseBuf) {
        const n = a.createBufferSource();
        n.buffer = this.noiseBuf;
        const f = a.createBiquadFilter();
        f.type = 'bandpass';
        f.frequency.setValueAtTime(1600, now);
        f.frequency.exponentialRampToValueAtTime(320, now + 0.14);
        f.Q.value = 1.6;
        const ng = a.createGain();
        ng.gain.setValueAtTime(0.26, now);
        ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.15);
        n.connect(f);
        f.connect(ng);
        ng.connect(this.fxBus);
        n.start(now);
        n.stop(now + 0.17);
      }
      // 2. 低沉黯淡下坠双音（熄火失落感）
      const freqs = [
        [310, 155, 0.02, 0.42, 0.22],
        [220, 108, 0.12, 0.56, 0.19],
      ] as const;
      for (const [f0, f1, off, dur, vol] of freqs) {
        const o = a.createOscillator();
        const g = a.createGain();
        o.type = 'sawtooth';
        const lp = a.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(720, now + off);
        lp.frequency.exponentialRampToValueAtTime(180, now + off + dur);
        o.frequency.setValueAtTime(f0, now + off);
        o.frequency.exponentialRampToValueAtTime(f1, now + off + dur);
        g.gain.setValueAtTime(0.001, now + off);
        g.gain.linearRampToValueAtTime(vol, now + off + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, now + off + dur);
        o.connect(lp);
        lp.connect(g);
        g.connect(this.fxBus);
        o.start(now + off);
        o.stop(now + off + dur + 0.03);
      }
    } catch { /* ignore */ }
  }
}

export const soundEngine = new SoundEngine();
