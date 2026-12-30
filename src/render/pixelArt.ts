import { Texture } from 'pixi.js';
import { CHARMS } from '../core/rules';

const { round, abs, cos, sin, min, max, floor, PI } = Math;
const tau = PI * 2;

/** v14.2 原版 7×9 厚重粗体像素数字字模（用于双焰算分与 7 档破框大数字） */
export const CHUNKY_FONT: Record<string, string[]> = {
  '0': ['.11111.', '1111111', '11...11', '11..111', '11.1.11', '111..11', '11...11', '1111111', '.11111.'],
  '1': ['..111..', '.1111..', '11111..', '..111..', '..111..', '..111..', '..111..', '1111111', '1111111'],
  '2': ['.11111.', '1111111', '11...11', '....111', '..1111.', '.1111..', '111....', '1111111', '1111111'],
  '3': ['.11111.', '1111111', '.....11', '..1111.', '..1111.', '.....11', '11...11', '1111111', '.11111.'],
  '4': ['...111.', '..1111.', '.11.11.', '11..11.', '1111111', '1111111', '....11.', '....11.', '....11.'],
  '5': ['1111111', '1111111', '11.....', '111111.', '1111111', '.....11', '11...11', '1111111', '.11111.'],
  '6': ['.11111.', '1111111', '11.....', '111111.', '1111111', '11...11', '11...11', '1111111', '.11111.'],
  '7': ['1111111', '1111111', '11...11', '....11.', '...111.', '..111..', '..111..', '..111..', '..111..'],
  '8': ['.11111.', '1111111', '11...11', '.11111.', '.11111.', '11...11', '11...11', '1111111', '.11111.'],
  '9': ['.11111.', '1111111', '11...11', '1111111', '.111111', '.....11', '11...11', '1111111', '.11111.'],
  '.': ['...', '...', '...', '...', '...', '...', '...', '11.', '11.'],
  ',': ['...', '...', '...', '...', '...', '...', '.11', '.11', '11.'],
  '+': ['.....', '..1..', '..1..', '11111', '..1..', '..1..', '.....', '.....', '.....'],
  '-': ['.....', '.....', '.....', '11111', '11111', '.....', '.....', '.....', '.....'],
  '−': ['.....', '.....', '.....', '11111', '11111', '.....', '.....', '.....', '.....'],
  '×': ['.......', '11...11', '111.111', '.11111.', '..111..', '.11111.', '111.111', '11...11', '.......'],
  X: ['11...11', '111.111', '.11111.', '..111..', '..111..', '.11111.', '111.111', '11...11', '11...11'],
};

export interface TierVisualConfig {
  flame: number;
  pal: [string, string, string, string];
  top: string;
  mid: string;
  bot: string;
  out: string;
  sh: string;
  pBg: number;
  pBd: number;
  pFg: number;
}

export const SLAB_PAL = {
  chips: ['#8f5416', '#d99932', '#f7da7c', '#fffbe6'] as [string, string, string, string],
  mult: ['#7a1c1a', '#cc4838', '#f09654', '#fff5dc'] as [string, string, string, string],
};

export const FINAL_TIERS: TierVisualConfig[] = [
  { flame: 0, pal: ['#7d521e', '#c9933c', '#ebd07c', '#fbf2d4'], top: '#fffbe0', mid: '#ffe078', bot: '#d48d28', out: '#3b1f08', sh: '#592d0c', pBg: 0x2e1f0e, pBd: 0xe3ac4b, pFg: 0xfff0b8 },
  { flame: 0.32, pal: ['#0c6e51', '#22cc8a', '#82ffd0', '#effff8'], top: '#f2fff9', mid: '#6bf5ba', bot: '#15ad77', out: '#073626', sh: '#0d573d', pBg: 0x0c3327, pBd: 0x4ef0a8, pFg: 0xc9ffea },
  { flame: 0.54, pal: ['#a61812', '#ff4726', '#ffa62b', '#fffce0'], top: '#fffbe0', mid: '#ffc645', bot: '#f54c22', out: '#400b0a', sh: '#731610', pBg: 0x42130d, pBd: 0xff7b3d, pFg: 0xffe8a8 },
  { flame: 0.70, pal: ['#4a1299', '#9d38ff', '#df9cff', '#ffffff'], top: '#ffffff', mid: '#e0a6ff', bot: '#953dff', out: '#25084d', sh: '#431185', pBg: 0x290d4d, pBd: 0xc46bff, pFg: 0xf0d6ff },
  { flame: 0.84, pal: ['#0f4cb8', '#1fa4ff', '#7ef4ff', '#ffffff'], top: '#ffffff', mid: '#9ef4ff', bot: '#249cff', out: '#07214d', sh: '#0d3b85', pBg: 0x0a294d, pBd: 0x4ce0ff, pFg: 0xd6fbff },
  { flame: 0.93, pal: ['#b84b06', '#ff9e14', '#ffee66', '#ffffff'], top: '#ffffff', mid: '#fff066', bot: '#ff9614', out: '#4a2104', sh: '#7d3806', pBg: 0x422408, pBd: 0xffd942, pFg: 0xfff8c4 },
  { flame: 1.0, pal: ['#7a139e', '#e836db', '#ff9cf0', '#fffbe8'], top: '#fffce8', mid: '#ffd452', bot: '#eb3ec0', out: '#3b0747', sh: '#6b1080', pBg: 0x380b4a, pBd: 0xff7be8, pFg: 0xfff4bd },
];

export interface ChunkyOpts {
  scale?: number;
  gap?: number;
  outline?: string;
  shadow?: string;
  depth?: number;
  top?: string;
  mid?: string;
  bot?: string;
}

const chunkyTexCache = new Map<string, Texture>();

export function getChunkyTexture(text: string, opts: ChunkyOpts = {}): Texture {
  const scale = opts.scale ?? 4;
  const gap = opts.gap ?? 1;
  const outline = opts.outline ?? '#2b1708';
  const shadow = opts.shadow ?? outline;
  const depth = opts.depth ?? 2;
  const topCol = opts.top ?? '#fffdf5';
  const midCol = opts.mid ?? '#fbf2da';
  const botCol = opts.bot ?? '#e8d4a2';
  const key = [text, scale, gap, outline, shadow, depth, topCol, midCol, botCol].join('|');
  const cached = chunkyTexCache.get(key);
  if (cached) {
    // 刷新 LRU 热度，常用字形（如 'X'、常用点数）永远不被提前淘汰
    chunkyTexCache.delete(key);
    chunkyTexCache.set(key, cached);
    return cached;
  }

  const chars = [...String(text)].filter((c) => CHUNKY_FONT[c]);
  let totalW = 0;
  chars.forEach((c, i) => {
    totalW += CHUNKY_FONT[c][0].length + (i < chars.length - 1 ? gap : 0);
  });
  const pad = 2;
  const gw = max(6, totalW + pad * 2);
  const gh = 9 + pad * 2 + depth;

  const cv = document.createElement('canvas');
  cv.width = gw * scale;
  cv.height = gh * scale;
  const ctx = cv.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;

  const put = (dx: number, dy: number, col: string) => {
    ctx.fillStyle = col;
    let ox = pad;
    for (const c of chars) {
      const rows = CHUNKY_FONT[c];
      for (let y = 0; y < rows.length; y++) {
        for (let x = 0; x < rows[y].length; x++) {
          if (rows[y][x] === '1') ctx.fillRect((ox + x + dx) * scale, (pad + y + dy) * scale, scale, scale);
        }
      }
      ox += rows[0].length + gap;
    }
  };
  for (let d = depth; d >= 1; d--) {
    put(0, d + 1, shadow);
    put(1, d, shadow);
    put(-1, d, shadow);
  }
  for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    put(dx, dy, outline);
  }
  let ox = pad;
  for (const c of chars) {
    const rows = CHUNKY_FONT[c];
    for (let y = 0; y < rows.length; y++) {
      ctx.fillStyle = y <= 1 ? topCol : y <= 5 ? midCol : botCol;
      for (let x = 0; x < rows[y].length; x++) {
        if (rows[y][x] === '1') ctx.fillRect((ox + x) * scale, (pad + y) * scale, scale, scale);
      }
    }
    ox += rows[0].length + gap;
  }

  const tex = Texture.from(cv);
  tex.source.scaleMode = 'nearest';
  // 切勿对淘汰缓存手动调用 destroy(true)！否则会直接销毁仍在舞台 Sprite 上使用中的 TextureSource，
  // 导致第 10~12 关后提交骰子瞬间 WebGL 渲染器崩溃黑屏；仅从 Map 移除即可由 PixiJS 内置 GC 安全回收。
  if (chunkyTexCache.size > 400) {
    const oldestKey = chunkyTexCache.keys().next().value;
    if (oldestKey) chunkyTexCache.delete(oldestKey);
  }
  chunkyTexCache.set(key, tex);
  return tex;
}

export interface DigitCol {
  top: number;
  bot: number;
}

export function digitProfile(text: string): Array<DigitCol | null> {
  const chars = [...String(text)].filter((c) => CHUNKY_FONT[c]);
  const cols: Array<DigitCol | null> = [];
  chars.forEach((c, ci) => {
    const rows = CHUNKY_FONT[c];
    const w = rows[0].length;
    for (let x = 0; x < w; x++) {
      let top = -1;
      let bot = -1;
      for (let y = 0; y < rows.length; y++) {
        if (rows[y][x] === '1') {
          if (top < 0) top = y;
          bot = y;
        }
      }
      cols.push(top >= 0 ? { top, bot } : null);
    }
    if (ci < chars.length - 1) cols.push(null);
  });
  return cols;
}

export interface FlameSurface {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: Texture;
  w: number;
  h: number;
  pal: [string, string, string, string];
  align: 'left' | 'right' | 'center';
  cols: Array<DigitCol | null>;
  sparks: Array<{ x: number; y: number; vx: number; vy: number; life: number; age: number; big: boolean }>;
  target: number;
  cur: number;
}

export function createFlameSurface(
  w: number,
  h: number,
  pal: [string, string, string, string],
  align: 'left' | 'right' | 'center',
): FlameSurface {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const texture = Texture.from(canvas);
  texture.source.scaleMode = 'nearest';
  return { canvas, ctx, texture, w, h, pal, align, cols: digitProfile('0'), sparks: [], target: 0, cur: 0 };
}

export function stepFlameSurface(state: FlameSurface, t: number, dt: number, isFinal = false): void {
  state.cur += (state.target - state.cur) * min(1, dt * 8);
  const I = state.cur;
  const { ctx, w: W, h: H, cols, pal } = state;
  ctx.clearRect(0, 0, W, H);
  if (I < 0.03 || !cols.length) {
    state.texture.source.update();
    return;
  }

  const nCols = cols.length;
  const startX =
    state.align === 'center'
      ? round((W - nCols) / 2)
      : state.align === 'right'
        ? max(2, W - 8 - nCols)
        : 8;
  const digitTopBase = isFinal ? H - 14 : H - 13;

  if (isFinal) {
    const baseLineY = H - 3;
    const wing = round(7 + I * 10);
    const barL = max(1, startX - wing);
    const barR = min(W - 2, startX + nCols + wing);
    const barW = max(1, barR - barL);
    for (let x = barL; x <= barR; x++) {
      const nx = ((x - barL) / barW) * 2 - 1;
      const inCore = x >= startX - 3 && x <= startX + nCols + 2;
      const taper = max(0, 1 - Math.pow(abs(nx), 2.4));
      if (taper < 0.08) continue;
      ctx.fillStyle = inCore ? pal[3] : taper > 0.42 ? pal[2] : pal[1];
      ctx.fillRect(x, baseLineY, 1, 1);
      if (taper > 0.28) {
        ctx.fillStyle = inCore ? pal[2] : pal[0];
        ctx.fillRect(x, baseLineY + 1, 1, 1);
      }
      const waveH = round((inCore ? 2.5 + I * 6.5 : 1 + I * 3.5) * taper * (0.55 + 0.45 * sin(x * 0.46 + t * 10.5)));
      for (let dy = 1; dy <= waveH; dy++) {
        const y = baseLineY - dy;
        if (y < 0) continue;
        const f = dy / max(1, waveH);
        ctx.fillStyle = f < 0.28 ? pal[3] : f < 0.58 ? pal[2] : f < 0.84 ? pal[1] : pal[0];
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  const maxRise = isFinal ? round(5 + I * 16) : round(5 + I * (H - 14));
  for (let i = 0; i < nCols; i++) {
    const seg = cols[i];
    const leftSeg = cols[i - 1];
    const rightSeg = cols[i + 1];
    const active = seg || (I > 0.35 && leftSeg && rightSeg);
    if (!active) continue;
    const x = startX + i;
    if (x < 1 || x >= W - 1) continue;
    const topOff = seg ? seg.top : min(leftSeg!.top, rightSeg!.top) + 1;
    const baseY = digitTopBase + topOff + 1;
    const nx = (i / max(1, nCols - 1)) * 2 - 1;
    const tongue = 0.66 + 0.24 * sin(x * 0.42 + t * 6.2) + 0.18 * sin(x * 0.85 - t * 11.4) + 0.12 * cos(x * 1.25 + t * 15);
    const colH = max(2, round(maxRise * (seg ? 1 : 0.55) * tongue));
    for (let dy = 0; dy < colH; dy++) {
      const y = baseY - dy;
      if (y < 0 || y >= H) continue;
      const frac = dy / max(1, colH);
      const n = sin(x * 0.45 + t * 6.8) * 0.42 + sin(x * 0.82 - t * 10.2 + y * 0.3) * 0.33 + cos(x * 0.25 + y * 0.48 - t * 13) * 0.25;
      if (frac > 0.64 && n < (frac - 0.64) * 2.1) continue;
      const hv = (1 - frac) * 1.2 + n * 0.24 + (I - 0.35) * 0.28 - abs(nx) * 0.1;
      ctx.fillStyle = hv > 0.92 && I > 0.36 ? pal[3] : hv > 0.62 ? pal[2] : hv > 0.32 ? pal[1] : pal[0];
      ctx.fillRect(x, y, 1, 1);
    }
    if (seg && I > 0.48 && !isFinal) {
      ctx.fillStyle = pal[0];
      ctx.fillRect(x, min(H - 2, digitTopBase + seg.bot + 2), 1, 1);
    }
  }

  if (Math.random() < I * 0.65 && state.sparks.length < 22) {
    const ri = floor(Math.random() * nCols);
    const c = cols[ri];
    if (c) {
      state.sparks.push({
        x: startX + ri,
        y: digitTopBase + c.top - 1 - Math.random() * maxRise * 0.35,
        vx: (Math.random() - 0.5) * 14,
        vy: -(16 + Math.random() * (20 + I * 24)),
        life: 0.3 + Math.random() * 0.35,
        age: 0,
        big: Math.random() < I * 0.4,
      });
    }
  }
  for (let i = state.sparks.length - 1; i >= 0; i--) {
    const sp = state.sparks[i];
    sp.age += dt;
    if (sp.age >= sp.life) {
      state.sparks.splice(i, 1);
      continue;
    }
    sp.x += sp.vx * dt + sin(t * 12 + i) * 5 * dt;
    sp.y += sp.vy * dt;
    const p = sp.age / sp.life;
    ctx.fillStyle = p < 0.35 ? pal[3] : p < 0.7 ? pal[2] : pal[1];
    const sz = sp.big && p < 0.55 ? 2 : 1;
    ctx.fillRect(round(sp.x), round(sp.y), sz, sz);
  }
  // 高档位（太虚/九天/万剑）十字像素星芒闪光（1:1 复刻 v14.2 stepFinalFlame）
  if (isFinal && I >= 0.7) {
    const sc = I >= 0.92 ? 4 : 2;
    const baseLineY = H - 3;
    for (let s = 0; s < sc; s++) {
      const phase = (t * 2.4 + s * 1.73) % 2.2;
      if (phase > 0.75) continue;
      const arm = phase < 0.35 ? round(1 + phase * 7) : round(1 + (0.75 - phase) * 6);
      const sx = startX + round((s * 37 + 11) % max(6, nCols));
      const sy = s % 2 === 0 ? max(3, digitTopBase - 2 - (s % 3) * 3) : baseLineY - 1;
      ctx.fillStyle = pal[3];
      ctx.fillRect(sx - arm, sy, arm * 2 + 1, 1);
      ctx.fillRect(sx, sy - arm, 1, arm * 2 + 1);
      if (arm >= 2) {
        ctx.fillStyle = pal[2];
        ctx.fillRect(sx - 1, sy - 1, 1, 1);
        ctx.fillRect(sx + 1, sy + 1, 1, 1);
        ctx.fillRect(sx + 1, sy - 1, 1, 1);
        ctx.fillRect(sx - 1, sy + 1, 1, 1);
      }
    }
  }
  state.texture.source.update();
}

export interface BaguaTextures {
  ring: Texture;
  ringGlow: Texture;
  taijiSeal: Texture;
  medallion: Texture;
  medallionHi: Texture;
  coin: Texture;
  pill: Texture;
  lock: Texture;
  gear: Texture;
  lamp: Texture;
  emptyGem: Texture;
}

/** 1:1 像素级复刻 v14.2 139×139 玄铁五行八卦石盘 + 引导发光层 + 41×41 太极徽章 + 57×57 四铆钉锻金圆钮 */
export function buildBaguaTextures(): BaguaTextures {
  const ringCv = document.createElement('canvas');
  const glowCv = document.createElement('canvas');
  const sealCv = document.createElement('canvas');
  ringCv.width = ringCv.height = glowCv.width = glowCv.height = 139;
  sealCv.width = sealCv.height = 41;
  const ring = ringCv.getContext('2d')!;
  const glowC = glowCv.getContext('2d')!;
  const seal = sealCv.getContext('2d')!;
  const plot = (c: CanvasRenderingContext2D, x: number, y: number, color: string, w = 1, h = w) => {
    c.fillStyle = color;
    c.fillRect(round(x), round(y), w, h);
  };

  for (let j = -69; j <= 69; j++) {
    for (let i = -69; i <= 69; i++) {
      const d = Math.hypot(i, j);
      const r = round(d);
      const u = abs(i);
      const v = abs(j);
      if (d > 68.6) continue;
      let c: string | null = null;
      let gc: string | null = null;
      if (r === 68) c = '#0a1014';
      else if (r === 67) c = i + j < -12 ? '#8c9fa8' : i + j > 16 ? '#44545c' : '#657780';
      else if (r === 66) { c = i + j < 0 ? '#6e818a' : '#3b4a52'; gc = '#d9b25c'; }
      else if (r === 65) c = '#10181d';
      else if (r === 64) c = '#3a4b54';
      else if (r === 63) c = '#141d23';
      else {
        const grain = ((i * 19 + j * 37) & 15) === 0;
        c = d < 24 ? '#1d2830' : d < 46 ? (grain ? '#1f2c34' : '#1a242b') : (grain ? '#182229' : '#151e24');
        if (r === 18) c = '#0e161b';
        else if (r === 17) { c = i + j < 0 ? '#7c9099' : '#4d5f68'; gc = '#ffe08a'; }
        else if (r === 16) { c = i + j < 0 ? '#9e8452' : '#615135'; gc = '#f5c458'; }
        else if (r === 15) c = '#0f171c';
        else if (d < 15) {
          c = r === 11 ? '#2a3942' : (r <= 3 ? '#5e533c' : '#121a20');
          if (r < 11 && (u === 0 || v === 0) && d > 4) c = '#2b3a44';
        } else {
          const onAxis = d > 18 && d < 62 && (u === 0 || v === 0 || abs(u - v) === 0);
          const onAxisSh = d > 18 && d < 62 && ((u === 1 && j !== 0) || (v === 1 && i !== 0) || (abs(u - v) === 1 && u > v));
          if (onAxis) { c = '#4e626c'; gc = '#ffe18c'; }
          else if (onAxisSh) c = '#10171c';
          if (r === 42 && !onAxis) { c = '#25343d'; if ((u + v) % 2 === 0) gc = '#b5944e'; }
          if (r === 58 && !onAxis) c = '#202d35';
        }
      }
      if (c) plot(ring, i + 69, j + 69, c);
      if (gc) plot(glowC, i + 69, j + 69, gc);
    }
  }
  // 外圈八方三爻微刻卦象
  for (let sec = 0; sec < 8; sec++) {
    const ang = sec * PI / 4 + PI / 8;
    const ca = cos(ang);
    const sa = sin(ang);
    const tx = -sa;
    const ty = ca;
    for (let b = 0; b < 3; b++) {
      const rad = 51 + b * 3;
      const solid = ((sec >> b) & 1) === 1;
      for (let p = -4; p <= 4; p++) {
        if (!solid && abs(p) <= 1) continue;
        const px = 69 + ca * rad + tx * p;
        const py = 69 + sa * rad + ty * p;
        plot(ring, px, py, b === 1 ? '#54666e' : '#44545c');
        plot(glowC, px, py, '#d4b062');
      }
    }
  }
  // 五行灵珠微嵌
  const fiveGems = [
    ['#d9b252', '#fff0b5'],
    ['#4ab386', '#a8ffd8'],
    ['#4f9fcf', '#b3e8ff'],
    ['#c95c4e', '#ffbaab'],
    ['#9a74bd', '#e5ccff'],
  ];
  for (let k = 0; k < 5; k++) {
    const ang = -PI / 2 + k * tau / 5;
    const gx = round(69 + cos(ang) * 26);
    const gy = round(69 + sin(ang) * 26);
    const [gMain, gHi] = fiveGems[k];
    plot(ring, gx - 2, gy - 2, '#0d1419', 5, 5);
    plot(ring, gx - 1, gy - 1, gMain, 3, 3);
    plot(ring, gx - 1, gy - 1, gHi, 1, 1);
    plot(glowC, gx - 1, gy - 1, gHi, 3, 3);
  }
  for (const [rx, ry] of [[69, 2], [69, 136], [2, 69], [136, 69]]) {
    plot(ring, rx - 2, ry - 2, '#0c1216', 5, 5);
    plot(ring, rx - 1, ry - 1, '#62757e', 3, 3);
    plot(ring, rx - 1, ry - 1, '#b5c8cf', 1, 1);
    plot(ring, rx, ry, '#8ca0a8', 1, 1);
  }

  // 41×41 冷银金太极八卦徽章
  for (let j = -20; j <= 20; j++) {
    for (let i = -20; i <= 20; i++) {
      const r = Math.hypot(i, j);
      const a = Math.atan2(j, i);
      const n = round(a * 4 / PI);
      const k = a - n * PI / 4;
      const f = round(r * cos(k));
      const l = round(abs(r * sin(k)));
      const gold = j < 0 ? '#f0d595' : '#c9a259';
      let c: string | null = null;
      if (round(r) === 20 || round(r) === 12) c = '#6b7d85';
      if ((f === 14 || f === 16 || f === 18) && l <= 4 && (l > 0 || ((n + 8) & (1 << ((f - 14) / 2))))) c = gold;
      if (r <= 10.5) {
        const dot = Math.hypot(i, abs(j) - 5);
        const light = dot < 1.8 ? j > 0 : dot <= 5.2 ? j < 0 : i < 0;
        c = light ? gold : '#10181e';
      }
      if (c) plot(seal, i + 20, j + 20, c);
    }
  }

  // 57×57 玄铁镶边四铆钉锻金圆钮
  const makeMedallion = (bright: boolean) => {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 57;
    const mc = cv.getContext('2d')!;
    for (let j = -28; j <= 28; j++) {
      for (let i = -28; i <= 28; i++) {
        const d = Math.hypot(i, j);
        const r = round(d);
        if (d > 28.3) continue;
        let c: string;
        if (r === 28) c = '#090e12';
        else if (r === 27) c = i + j < -6 ? '#879aa3' : i + j > 8 ? '#3f4e57' : '#61737c';
        else if (r === 26) c = i + j < 0 ? '#667982' : '#38464e';
        else if (r === 25) c = '#1d262c';
        else if (r === 24) c = '#403119';
        else {
          const grain = ((i * 13 + j * 29) & 15) === 0;
          if (r === 23) c = i + j < 0 ? (bright ? '#fff2b5' : '#f5d57a') : '#9c6c24';
          else if (r === 22) c = i + j < -4 ? (bright ? '#ffeca3' : '#f0c966') : '#b8832e';
          else if (j < -10) c = bright ? '#ffe488' : (grain ? '#f2cc68' : '#ecc25c');
          else if (j > 11) c = bright ? '#e3ac42' : (grain ? '#c99432' : '#d19c38');
          else c = bright ? '#f5cb62' : (grain ? '#deb14b' : '#e6ba52');
        }
        mc.fillStyle = c;
        mc.fillRect(i + 28, j + 28, 1, 1);
      }
    }
    for (const [rx, ry] of [[28, 2], [28, 54], [2, 28], [54, 28]]) {
      mc.fillStyle = '#0c1216'; mc.fillRect(rx - 2, ry - 2, 5, 5);
      mc.fillStyle = '#728690'; mc.fillRect(rx - 1, ry - 1, 3, 3);
      mc.fillStyle = '#cadbe0'; mc.fillRect(rx - 1, ry - 1, 1, 1);
    }
    const t = Texture.from(cv);
    t.source.scaleMode = 'nearest';
    return t;
  };

  // 像素铜钱 / 回春丹 / 铜锁 / 像素齿轮 / 黑市红灯笼 / 空法器槽
  const coinTex = buildSmallIconTexture('coin');
  const pillTex = buildSmallIconTexture('pill');
  const lockTex = buildSmallIconTexture('lock');
  const gearTex = buildSmallIconTexture('gear');
  const lampTex = buildSmallIconTexture('lamp');
  const emptyGemTex = buildSmallIconTexture('emptyGem');

  const toTex = (cv: HTMLCanvasElement) => {
    const t = Texture.from(cv);
    t.source.scaleMode = 'nearest';
    return t;
  };

  return {
    ring: toTex(ringCv),
    ringGlow: toTex(glowCv),
    taijiSeal: toTex(sealCv),
    medallion: makeMedallion(false),
    medallionHi: makeMedallion(true),
    coin: coinTex,
    pill: pillTex,
    lock: lockTex,
    gear: gearTex,
    lamp: lampTex,
    emptyGem: emptyGemTex,
  };
}

function buildSmallIconTexture(kind: 'coin' | 'pill' | 'lock' | 'gear' | 'lamp' | 'emptyGem'): Texture {
  const can = document.createElement('canvas');
  can.width = can.height = kind === 'coin' ? 20 : 32;
  const c = can.getContext('2d')!;
  const ink = '#081723';
  const brass = '#c6783c';
  const gold = '#ffce72';
  const light = '#fff3bf';
  const red = '#ff5745';
  const rect = (x: number, y: number, w: number, h: number, col: string) => { c.fillStyle = col; c.fillRect(x, y, w, h); };
  const square = (x: number, y: number, w: number, h: number, t: number, col: string) => {
    rect(x + t, y, w - t * 2, h, col);
    rect(x, y + t, w, h - t * 2, col);
  };
  const orb = (x: number, y: number, r: number, col: string) => {
    for (let j = -r; j <= r; j++) {
      const w = round(Math.sqrt(r * r - j * j));
      rect(x - w, y + j, w * 2 + 1, 1, col);
    }
  };

  if (kind === 'coin') {
    orb(10, 10, 9, ink);
    orb(10, 10, 8, brass);
    orb(10, 9, 7, gold);
    rect(7, 7, 6, 6, brass);
    rect(8, 8, 4, 4, ink);
  } else if (kind === 'pill') {
    rect(12, 2, 8, 3, ink); rect(13, 3, 6, 2, brass); rect(14, 3, 4, 1, gold);
    rect(10, 5, 12, 4, ink); rect(11, 6, 10, 2, gold); rect(12, 6, 8, 1, light);
    orb(16, 19, 11, ink); orb(16, 19, 10, '#175c4f'); orb(16, 18, 9, '#2ea682'); orb(16, 17, 7, '#5fe8af');
    orb(14, 14, 3, '#c8ffdd'); rect(12, 12, 2, 2, light);
    rect(14, 15, 4, 10, '#fff5c8'); rect(11, 18, 10, 4, '#fff5c8');
    rect(15, 16, 2, 8, '#60f2b5'); rect(12, 19, 8, 2, '#60f2b5');
  } else if (kind === 'lock') {
    rect(10, 4, 12, 12, ink); rect(11, 5, 10, 10, gold); rect(13, 7, 6, 7, '#11242d');
    rect(5, 14, 22, 15, ink); rect(6, 15, 20, 13, brass); rect(7, 16, 18, 11, gold);
    rect(8, 17, 16, 9, '#9e5927'); orb(16, 21, 2, ink); rect(15, 22, 2, 3, ink);
  } else if (kind === 'lamp') {
    // 1:1 复刻 v14.2 黑市像素红灯笼
    rect(15, 0, 2, 5, brass); rect(10, 4, 12, 3, gold);
    square(6, 7, 20, 16, 3, '#89293a'); square(7, 7, 18, 14, 3, '#de4634');
    rect(10, 7, 12, 14, '#fc7939'); rect(13, 7, 6, 14, '#ffca67');
    for (const y of [10, 17]) rect(6, y, 20, 1, '#9d4227');
    rect(10, 22, 12, 2, gold); rect(15, 24, 2, 4, red); rect(13, 28, 6, 3, red);
  } else if (kind === 'emptyGem') {
    // 1:1 复刻 v14.2 左侧栏空法器槽像素骰影
    square(2, 2, 28, 28, 3, '#546770');
    square(4, 4, 24, 24, 2, '#1c272f');
    rect(5, 22, 22, 5, '#121a20');
    rect(8, 8, 4, 4, '#82938a');
    rect(14, 13, 4, 4, '#82938a');
    rect(20, 18, 4, 4, '#82938a');
  } else {
    // 1:1 复刻 v14.2 16×16 像素设置齿轮
    for (let k = 0; k < 8; k++) {
      const a = k * PI / 4;
      rect(round(16 + cos(a) * 11) - 2, round(16 + sin(a) * 11) - 2, 5, 5, '#ebd6a2');
    }
    orb(16, 16, 9, '#ebd6a2');
    orb(16, 16, 4, '#151e24');
  }
  const t = Texture.from(can);
  t.source.scaleMode = 'nearest';
  return t;
}

/**
 * 1:1 复刻 v14.2 `createDieArt(d, view=1..6)`：
 * 在 15×16 像素网格上生成骰子翻滚时的 6 帧半截拼接贴图（两面切换 + 暗棱阴影），
 * 让揭盅弹跳与空中翻滚呈现出真实的 3D 像素骰翻转质感！
 */
export function buildDiceSpinFrames(
  rawDice: Record<string, HTMLImageElement>,
  elements: readonly string[],
): Record<string, Texture[]> {
  const out: Record<string, Texture[]> = {};
  const sideMap = [0, 3, 3, 6, 1, 3, 3];
  for (const el of elements) {
    for (let n = 1; n <= 6; n++) {
      const key = `${el}-${n}`;
      const side = sideMap[n];
      const faces = [n, side, 7 - n, 7 - side, n];
      const list: Texture[] = [];
      for (let view = 0; view <= 6; view++) {
        const cv = document.createElement('canvas');
        cv.width = 15;
        cv.height = 16;
        const ctx = cv.getContext('2d')!;
        ctx.imageSmoothingEnabled = false;
        const a = floor(view / 2);
        const f = view % 2;
        const imgA = rawDice[`${el}-${faces[a]}`];
        const imgB = rawDice[`${el}-${faces[a + 1]}`];
        if (imgA?.naturalWidth) ctx.drawImage(imgA, 0, 0, 15, f ? 8 : 16);
        if (f && imgB?.naturalWidth) {
          ctx.drawImage(imgB, 0, 8, 15, 8);
          ctx.fillStyle = '#452c2055';
          ctx.fillRect(0, 8, 15, 8);
        }
        const tex = Texture.from(cv);
        tex.source.scaleMode = 'nearest';
        list.push(tex);
      }
      out[key] = list;
    }
  }
  return out;
}

/**
 * 1:1 复刻 v14.2 `.plainDie` (grayscale(1) brightness(1.16) contrast(1.06))
 * 与 `.muted` (grayscale(1) brightness(0.44)) 真实离线去色像素骰贴图！
 * WebGL 里直接用 tint 无法去色，必须逐像素按亮度去色烘焙，才能完美还原“左列素色仅看点数、暗灰不参与”。
 */
export function buildDiceToneVariants(
  rawDice: Record<string, HTMLImageElement>,
  elements: readonly string[],
): { plain: Record<string, Texture>; muted: Record<string, Texture> } {
  const plain: Record<string, Texture> = {};
  const muted: Record<string, Texture> = {};
  const clamp255 = (v: number) => max(0, min(255, round(v)));

  const bake = (img: HTMLImageElement, mode: 'plain' | 'muted'): Texture => {
    const w = img.naturalWidth || 15;
    const h = img.naturalHeight || 16;
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const ctx = cv.getContext('2d', { willReadFrequently: true })!;
    ctx.imageSmoothingEnabled = false;
    if (img.naturalWidth) {
      ctx.drawImage(img, 0, 0, w, h);
      const id = ctx.getImageData(0, 0, w, h);
      const d = id.data;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] === 0) continue;
        // Rec.709 亮度去色
        const lum = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
        let v: number;
        if (mode === 'plain') {
          // brightness(1.16) contrast(1.06)
          v = clamp255(((lum * 1.16 - 128) * 1.06) + 128);
        } else {
          // brightness(0.44) + 轻微冷灰
          v = clamp255(lum * 0.44);
          d[i + 3] = clamp255(d[i + 3] * 0.58);
        }
        d[i] = v;
        d[i + 1] = v;
        d[i + 2] = v;
      }
      ctx.putImageData(id, 0, 0);
    }
    const tex = Texture.from(cv);
    tex.source.scaleMode = 'nearest';
    return tex;
  };

  for (const el of elements) {
    for (let n = 1; n <= 6; n++) {
      const k = `${el}-${n}`;
      const img = rawDice[k];
      plain[k] = bake(img, 'plain');
      muted[k] = bake(img, 'muted');
    }
  }
  return { plain, muted };
}

const PIP_GLOW_PAL: Record<string, { core: string; mid: string; glow: string }> = {
  金: { core: '#fff282', mid: '#ffbe26', glow: '#ff9900' },
  木: { core: '#a8ffd0', mid: '#24f08c', glow: '#00d46a' },
  水: { core: '#b5f4ff', mid: '#2cc2ff', glow: '#0088ff' },
  火: { core: '#ff9b85', mid: '#ff3b2e', glow: '#ff150e' },
  土: { core: '#f0c9ff', mid: '#c45eff', glow: '#9c2bff' },
};

/**
 * 离线烘焙「五行同色高饱和发光点数」贴图（6× 基准分辨率 + 16px 外发光安全边）：
 * - 第一层：柔和扩散同色外光晕
 * - 第二层：紧贴像素格的 2px 高饱和同色像素描边
 * - 第三层：高饱和亮色点数本体 + 内芯微高光
 * 零每帧滤镜开销，WebGL 直接作为普通 Sprite 合批渲染！
 */
export function buildPipGlowTextures(
  rawLights: Record<number, HTMLImageElement>,
  elements: readonly string[],
): Record<string, Texture> {
  const out: Record<string, Texture> = {};
  const baseScale = 6;
  const pad = 16;

  const tintMask = (mask: HTMLImageElement, dw: number, dh: number, col: string): HTMLCanvasElement => {
    const m = document.createElement('canvas');
    m.width = dw;
    m.height = dh;
    const mc = m.getContext('2d')!;
    mc.imageSmoothingEnabled = false;
    mc.drawImage(mask, 0, 0, dw, dh);
    mc.globalCompositeOperation = 'source-in';
    mc.fillStyle = col;
    mc.fillRect(0, 0, dw, dh);
    return m;
  };

  for (const el of elements) {
    const pal = PIP_GLOW_PAL[el] || PIP_GLOW_PAL['金'];
    for (let n = 1; n <= 6; n++) {
      const mask = rawLights[n];
      const sw = mask?.naturalWidth || 15;
      const sh = mask?.naturalHeight || 16;
      const dw = sw * baseScale;
      const dh = sh * baseScale;
      const cv = document.createElement('canvas');
      cv.width = dw + pad * 2;
      cv.height = dh + pad * 2;
      const ctx = cv.getContext('2d')!;

      if (mask && mask.naturalWidth) {
        const glowLayer = tintMask(mask, dw, dh, pal.glow);
        const midLayer = tintMask(mask, dw, dh, pal.mid);
        const coreLayer = tintMask(mask, dw, dh, pal.core);

        // 1. 同色外发光晕（柔和扩散一圈）
        ctx.save();
        ctx.filter = 'blur(6px)';
        ctx.globalAlpha = 0.95;
        ctx.drawImage(glowLayer, pad, pad);
        ctx.drawImage(glowLayer, pad, pad);
        ctx.restore();

        // 2. 紧贴像素格的 2px 高饱和同色描边（保留像素锐利度）
        ctx.imageSmoothingEnabled = false;
        for (const [dx, dy] of [[-2, 0], [2, 0], [0, -2], [0, 2], [-1, -1], [1, 1], [-1, 1], [1, -1]]) {
          ctx.globalAlpha = 0.72;
          ctx.drawImage(midLayer, pad + dx, pad + dy);
        }

        // 3. 高饱和点数本体 + 内芯微高光
        ctx.globalAlpha = 1;
        ctx.drawImage(midLayer, pad, pad);
        ctx.globalAlpha = 0.82;
        ctx.drawImage(coreLayer, pad, pad - 1);
      }

      const tex = Texture.from(cv);
      tex.source.scaleMode = 'linear';
      out[`${el}-${n}`] = tex;
    }
  }
  return out;
}

export interface BlackFlameDiceTextures {
  /** 墨煞吞行（隐五行留点数）：1..6 漆黑墨玉骰 + 骨白清晰点数（15×16） */
  diceInk: Record<number, Texture>;
  /** 幽冥黑气（隐点数留五行）：五行各 8 帧跳动像素马赛克骰（保留真实五行边框，15×16） */
  diceMosaic: Record<string, Texture[]>;
  /** 12 帧无缝循环天照风像素黑焰光环（28×30，含幽紫/冷灰 1px 锋利外缘 + 飘升黑灰火星） */
  blackFlame: { mosaic: Texture[]; ink: Texture[] };
}

/**
 * 离线预烘焙黑焰诅咒双技能全部像素纹理（零每帧 Canvas 重绘开销）：
 * - 幽冥黑气（pips）：保留真实五行边框 + 8 帧跳动马赛克内面 + 12 帧黑焰
 * - 墨煞吞行（elem）：漆黑墨玉 15×16 骰身 + 清晰骨白 1..6 点数 + 12 帧黑焰
 */
export function buildBlackFlameDiceTextures(
  rawDice: Record<string, HTMLImageElement>,
  rawLights: Record<number, HTMLImageElement>,
  elements: readonly string[],
): BlackFlameDiceTextures {
  const diceInk: Record<number, Texture> = {};
  const diceMosaic: Record<string, Texture[]> = {};

  // 读取真实原骰透明轮廓，确保漆黑墨骰轮廓 1:1 像素一致
  const refImg = rawDice['火-1'] ?? Object.values(rawDice)[0];
  const refCv = document.createElement('canvas');
  refCv.width = 15;
  refCv.height = 16;
  const refCtx = refCv.getContext('2d', { willReadFrequently: true })!;
  if (refImg?.naturalWidth) refCtx.drawImage(refImg, 0, 0, 15, 16);
  const refData = refCtx.getImageData(0, 0, 15, 16).data;

  // 1. 烘焙 1..6 漆黑墨骰
  for (let n = 1; n <= 6; n++) {
    const cv = document.createElement('canvas');
    cv.width = 15;
    cv.height = 16;
    const ctx = cv.getContext('2d')!;
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 15; x++) {
        const a = refData[(y * 15 + x) * 4 + 3];
        if (a < 10) continue;
        const isOuter = x === 0 || x === 14 || y === 0 || y === 15;
        const isBottomLip = y === 14;
        const isTopInner = y === 1 && x >= 2 && x <= 12;
        const isSideInner = (x === 1 || x === 13) && y >= 2 && y <= 13;
        ctx.fillStyle = isOuter
          ? '#060609'
          : isBottomLip
            ? '#1c1a26'
            : isTopInner
              ? '#312d42'
              : isSideInner
                ? '#221f2e'
                : '#121119';
        ctx.fillRect(x, y, 1, 1);
      }
    }
    ctx.fillStyle = '#4b4563';
    ctx.fillRect(2, 0, 11, 1);
    ctx.fillStyle = '#2b273a';
    ctx.fillRect(1, 14, 13, 1);

    const lightImg = rawLights[n];
    if (lightImg?.naturalWidth) {
      const lcv = document.createElement('canvas');
      lcv.width = 15;
      lcv.height = 16;
      const lctx = lcv.getContext('2d', { willReadFrequently: true })!;
      lctx.drawImage(lightImg, 0, 0, 15, 16);
      const ldata = lctx.getImageData(0, 0, 15, 16).data;
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 15; x++) {
          if (ldata[(y * 15 + x) * 4 + 3] > 20) {
            const botEdge = y + 1 >= 16 || ldata[((y + 1) * 15 + x) * 4 + 3] <= 20;
            ctx.fillStyle = botEdge ? '#b9b1d4' : '#f7f5ff';
            ctx.fillRect(x, y, 1, 1);
          }
        }
      }
    }
    const tex = Texture.from(cv);
    tex.source.scaleMode = 'nearest';
    diceInk[n] = tex;
  }

  // 2. 烘焙五行各 8 帧马赛克骰（保留真实彩色五行边框 + 中央 11×11 跳动马赛克）
  const mosaicPal = ['#0a0810', '#171224', '#281e3d', '#3d2d5c', '#594480', '#846eb0', '#1c1826', '#0e0c14'];
  const hash = (a: number, b: number, s: number) => {
    let v = (Math.imul(a, 374761393) + Math.imul(b, 668265263) + Math.imul(s, 1442695041)) | 0;
    v = Math.imul(v ^ (v >>> 13), 1274126177) | 0;
    return (v ^ (v >>> 16)) >>> 0;
  };
  elements.forEach((el, elIdx) => {
    const frames: Texture[] = [];
    const baseImg = rawDice[`${el}-1`];
    for (let f = 0; f < 8; f++) {
      const cv = document.createElement('canvas');
      cv.width = 15;
      cv.height = 16;
      const c = cv.getContext('2d')!;
      if (baseImg?.naturalWidth) c.drawImage(baseImg, 0, 0, 15, 16);
      c.fillStyle = '#16131f';
      c.fillRect(1, 1, 13, 13);
      const tickSeed = f * 17 + elIdx * 53 + 11;
      for (let my = 2; my <= 12; my++) {
        for (let mx = 2; mx <= 12; mx++) {
          const h = hash(mx >> 1, my >> 1, tickSeed);
          const fine = hash(mx, my, tickSeed + 7);
          const idx = fine % 5 === 0 ? fine % mosaicPal.length : h % mosaicPal.length;
          c.fillStyle = mosaicPal[idx];
          c.fillRect(mx, my, 1, 1);
        }
      }
      for (let k = 0; k < 3; k++) {
        const sx = 2 + (hash(k, 1, tickSeed) % 11);
        const sy = 2 + (hash(k, 2, tickSeed) % 11);
        c.fillStyle = k === 0 ? '#c8b3f5' : '#977ad4';
        c.fillRect(sx, sy, 1, 1);
      }
      const tex = Texture.from(cv);
      tex.source.scaleMode = 'nearest';
      frames.push(tex);
    }
    diceMosaic[el] = frames;
  });

  // 3. 烘焙 12 帧无缝循环 28×30 像素黑焰（天照黑炎：纯黑虚无焰芯 + 1px 幽紫/冷灰描边 + 上浮火星）
  const bakeFlameSeq = (variant: 'mosaic' | 'ink'): Texture[] => {
    const gw = 28;
    const gh = 30;
    const rimCol = variant === 'mosaic' ? '#6c48a8' : '#5a5375';
    const rimDim = variant === 'mosaic' ? '#3b2361' : '#302c42';
    const coreDark = '#07060b';
    const coreMid = '#13101d';
    const frames: Texture[] = [];
    const totalF = 12;

    for (let f = 0; f < totalF; f++) {
      const ph = (f / totalF) * Math.PI * 2;
      const mask = new Uint8Array(gw * gh);

      for (let x = 3; x <= 24; x++) {
        const nx = (x - 13.5) / 10.5;
        const edgeFactor = max(0, 1 - nx * nx * 0.92);
        const w1 = sin(x * 0.65 + ph * 2);
        const w2 = cos(x * 1.15 - ph * 3);
        const flameH = round(3.2 + 5.6 * edgeFactor + w1 * 2.1 + w2 * 1.3);
        const baseY = 12;
        for (let dy = 0; dy <= flameH; dy++) {
          const y = baseY - dy;
          if (y < 1) continue;
          const sway = round(sin(ph * 2 + dy * 0.55) * (dy / 6.5));
          const fx = x + sway;
          if (fx >= 2 && fx <= 25) {
            const taper = 1 - dy / max(1, flameH + 1);
            if (taper > 0.18 || (x + f) % 2 === 0) {
              mask[y * gw + fx] = dy > flameH - 2 ? 1 : 2;
            }
          }
        }
      }
      for (let y = 11; y <= 24; y++) {
        const sideL = round(1.6 + 1.2 * sin(y * 0.7 - ph * 2));
        const sideR = round(1.6 + 1.2 * cos(y * 0.7 - ph * 2 + 2));
        for (let k = 0; k < sideL; k++) {
          const lx = 4 - k;
          if (lx >= 1) mask[y * gw + lx] = k === sideL - 1 ? 1 : 2;
        }
        for (let k = 0; k < sideR; k++) {
          const rx = 23 + k;
          if (rx <= 26) mask[y * gw + rx] = k === sideR - 1 ? 1 : 2;
        }
      }

      const cv = document.createElement('canvas');
      cv.width = gw;
      cv.height = gh;
      const ctx = cv.getContext('2d')!;

      for (let y = 1; y < gh - 1; y++) {
        for (let x = 1; x < gw - 1; x++) {
          if (mask[y * gw + x] > 0) continue;
          const n =
            (mask[(y - 1) * gw + x] > 0 ? 1 : 0) +
            (mask[(y + 1) * gw + x] > 0 ? 1 : 0) +
            (mask[y * gw + (x - 1)] > 0 ? 1 : 0) +
            (mask[y * gw + (x + 1)] > 0 ? 1 : 0);
          if (n > 0) {
            ctx.fillStyle = y < 10 ? rimCol : rimDim;
            ctx.fillRect(x, y, 1, 1);
          }
        }
      }
      for (let y = 0; y < gh; y++) {
        for (let x = 0; x < gw; x++) {
          const m = mask[y * gw + x];
          if (!m) continue;
          ctx.fillStyle = m === 1 ? coreMid : coreDark;
          ctx.fillRect(x, y, 1, 1);
        }
      }
      // 4 颗无缝上浮黑炎火星
      for (let i = 0; i < 4; i++) {
        const prog = ((f / totalF) + i * 0.25) % 1;
        const ex = round(6 + ((i * 5 + (variant === 'ink' ? 2 : 0)) % 16) + sin(prog * Math.PI * 2 + i) * 1.4);
        const ey = round(9 - prog * 8);
        if (ey >= 1 && ey < gh - 1 && ex >= 1 && ex < gw - 1) {
          ctx.fillStyle = prog > 0.6 ? rimDim : rimCol;
          ctx.fillRect(ex - 1, ey, 3, 1);
          ctx.fillRect(ex, ey - 1, 1, 3);
          ctx.fillStyle = coreDark;
          ctx.fillRect(ex, ey, 1, 1);
        }
      }

      const tex = Texture.from(cv);
      tex.source.scaleMode = 'nearest';
      frames.push(tex);
    }
    return frames;
  };

  return {
    diceInk,
    diceMosaic,
    blackFlame: {
      mosaic: bakeFlameSeq('mosaic'),
      ink: bakeFlameSeq('ink'),
    },
  };
}

/** 每次加分时从数字像素轮廓顶缘瞬间迸发像素火星（1:1 复刻 v14.2 `burstDigitSparks`） */
export function burstFlameSparks(state: FlameSurface, count = 6): void {
  const cols = state.cols;
  const nCols = cols.length;
  if (!nCols) return;
  const startX =
    state.align === 'center'
      ? round((state.w - nCols) / 2)
      : state.align === 'right'
        ? max(2, state.w - 8 - nCols)
        : 8;
  const digitTopBase = state.h - 13;
  for (let k = 0; k < count; k++) {
    const ri = floor(Math.random() * nCols);
    const seg = cols[ri];
    if (!seg) continue;
    state.sparks.push({
      x: startX + ri + (Math.random() - 0.5) * 3,
      y: digitTopBase + seg.top - 1,
      vx: (Math.random() - 0.5) * 24,
      vy: -(22 + Math.random() * 32),
      life: 0.34 + Math.random() * 0.3,
      age: 0,
      big: true,
    });
  }
}

const SEAL_PALETTES = [
  ['#144544', '#238775', '#67e2b3', '#e4ffb2'],
  ['#31295b', '#604688', '#bc9cff', '#fff0c0'],
  ['#772e20', '#ce5c2f', '#ffbb43', '#ffef9c'],
];
const GEM_HUES = ['#72efbb', '#97b5ff', '#f09cde', '#f5d372', '#70e4f5', '#fa9471'];

/** 1:1 复刻 v14.2 全部 21 张专属像素符纸 + 6 宝石法器 + 6 悟道卷轴 */
export function buildDetailedIconTexture(kind: 'seal' | 'gem' | 'scroll', id: number): Texture {
  const can = document.createElement('canvas');
  const paper = kind === 'seal';
  can.width = paper ? 36 : 32;
  can.height = paper ? 66 : 32;
  const c = can.getContext('2d')!;
  const ink = '#081723';
  const brass = '#c6783c';
  const gold = '#ffce72';
  const light = '#fff3bf';
  const red = '#ff5745';
  const rect = (x: number, y: number, w: number, h: number, col: string) => { c.fillStyle = col; c.fillRect(x, y, w, h); };
  const line = (x: number, y: number, u: number, v: number, col: string, w = 1) => {
    const len = max(1, abs(u - x), abs(v - y));
    for (let j = 0; j <= len; j++) rect(round(x + (u - x) * j / len), round(y + (v - y) * j / len), w, w, col);
  };
  const orb = (x: number, y: number, r: number, col: string) => {
    for (let j = -r; j <= r; j++) {
      const w = round(Math.sqrt(r * r - j * j));
      rect(x - w, y + j, w * 2 + 1, 1, col);
    }
  };
  const star = (x: number, y: number, col: string) => {
    rect(x - 2, y, 5, 1, col); rect(x, y - 2, 1, 5, col); rect(x, y, 1, 1, light);
  };
  const square = (x: number, y: number, w: number, h: number, t: number, col: string) => {
    rect(x + t, y, w - t * 2, h, col); rect(x, y + t, w, h - t * 2, col);
  };
  const coin = (x: number, y: number, r: number) => {
    orb(x, y, r, ink); orb(x, y, r - 1, brass); orb(x, y - 1, r - 2, gold); rect(x - 2, y - 2, 5, 5, brass); rect(x - 1, y - 1, 3, 3, ink);
  };

  if (paper) {
    const tier = CHARMS[id]?.tier ?? 0;
    const [dark, mid, edge, hi] = SEAL_PALETTES[tier];
    rect(3, 4, 30, 53, ink); rect(4, 4, 28, 50, mid); rect(5, 4, 26, 51, edge); rect(6, 6, 24, 47, dark);
    rect(8, 8, 20, 42, mid); rect(9, 9, 18, 40, dark);
    for (const y of [1, 52]) {
      square(0, y, 36, 6, 1, ink); rect(1, y + 1, 34, 3, brass); rect(2, y + 1, 32, 1, gold); rect(4, y, 28, 5, mid);
      rect(5, y, 26, 1, hi); rect(6, y + 1, 24, 1, edge); rect(4, y + 4, 28, 1, dark);
      for (const x of [3, 30]) { rect(x, y, 3, 5, brass); rect(x, y + 1, 3, 2, light); }
    }
    for (const x of [7, 25]) {
      for (const y of [7, 45]) { rect(x, y, 4, 4, edge); rect(x + 1, y + 1, 2, 2, dark); }
      for (let y = 16; y < 42; y += 6) rect(x === 7 ? 7 : 28, y, 1, 3, mid);
    }
    rect(12, 11, 12, 1, edge); rect(15, 10, 6, 3, edge); rect(17, 9, 2, 5, hi);
    orb(18, 27, 11, mid); orb(18, 27, 10, dark);
    rect(13, 43, 10, 1, edge); rect(15, 41, 6, 6, '#b84032'); rect(16, 42, 4, 1, light);
    rect(17, 43, 1, 3, gold); rect(19, 44, 1, 2, gold); rect(16, 57, 4, 4, brass);
    rect(17, 57, 2, 5, red); rect(15, 61, 6, 3, '#b44030'); rect(16, 61, 1, 4, red); rect(19, 61, 1, 5, red);

    switch (id) {
      case 0: coin(14, 25, 6); coin(22, 30, 6); line(15, 32, 21, 23, hi); star(23, 19, light); break;
      case 1: for (const x of [12, 18, 24]) { const y = x === 18 ? 22 : 29; line(18, 34, x, y, edge); orb(x, y, 4, mid); orb(x, y, 3, gold); star(x, y, hi); } break;
      case 2: for (const [x, y, col] of [[18, 19, gold], [25, 25, '#5de58a'], [22, 33, '#71cfff'], [14, 33, red], [11, 25, '#c5a0ff']] as const) { orb(x, y, 3, col); rect(x - 1, y - 1, 2, 2, hi); } star(18, 26, hi); break;
      case 3: for (let j = 0; j < 3; j++) { const y = 21 + j * 5; line(10 + j * 2, y, 22 - j, y, hi, 2); line(23 - j, y, 26 - j, y - 3, edge); } break;
      case 4: line(11, 34, 25, 18, hi, 3); line(12, 34, 26, 18, '#a3e8fc'); line(10, 28, 18, 35, gold, 2); star(23, 29, gold); star(15, 21, hi); break;
      case 5: orb(18, 30, 7, brass); orb(18, 29, 6, gold); orb(18, 21, 4, brass); orb(18, 21, 3, gold); rect(14, 24, 8, 2, red); break;
      case 6: line(12, 21, 23, 32, gold, 3); line(12, 33, 24, 20, hi, 2); line(15, 32, 24, 23, brass, 3); star(15, 18, hi); break;
      case 7: for (const y of [18, 25, 32]) { line(11, y + 4, 18, y, gold, 2); line(18, y, 24, y + 4, hi, 2); } break;
      case 8: for (const x of [14, 22]) { line(x - 3, 22, x, 18, hi, 2); line(x, 18, x + 3, 22, hi, 2); line(x, 22, x, 34, edge, 2); } rect(11, 31, 15, 2, hi); star(18, 26, gold); break;
      case 9: orb(18, 27, 9, hi); orb(18, 27, 8, ink); for (let y = -7; y <= 7; y++) rect(18, 27 + y, round(Math.sqrt(64 - y * y)), 1, hi); orb(18, 23, 4, hi); orb(18, 31, 4, ink); orb(18, 23, 1, ink); orb(18, 31, 1, hi); break;
      case 10: orb(18, 29, 7, red); orb(18, 28, 5, gold); orb(18, 27, 3, light); line(18, 16, 18, 23, gold, 2); star(18, 17, hi); break;
      case 11: rect(10, 27, 16, 7, brass); rect(11, 28, 14, 5, gold); rect(9, 25, 18, 2, hi); coin(14, 23, 4); coin(22, 23, 4); coin(18, 20, 4); break;
      case 12: orb(14, 28, 6, edge); orb(14, 28, 4, dark); orb(22, 25, 6, gold); orb(22, 25, 4, dark); line(14, 28, 22, 25, hi, 2); break;
      case 13: for (const [x, y, col] of [[14, 23, hi], [22, 31, gold]] as const) { line(x, y - 5, x + 5, y, col, 2); line(x + 5, y, x, y + 5, col, 2); line(x, y + 5, x - 5, y, col, 2); line(x - 5, y, x, y - 5, col, 2); } star(18, 27, light); break;
      case 14: orb(18, 27, 9, edge); orb(18, 27, 7, dark); orb(18, 27, 5, hi); orb(18, 27, 3, gold); star(18, 17, hi); break;
      case 15: for (const [dx, topY] of [[-6, 20], [0, 16], [6, 20]] as const) { line(18 + dx, 35, 18 + dx, topY, hi, 2); rect(16 + dx, 32, 5, 2, gold); } break;
      case 16: line(11, 19, 25, 19, gold, 2); line(11, 35, 25, 35, gold, 2); line(12, 19, 24, 35, hi, 2); line(24, 19, 12, 35, edge, 2); break;
      case 17: for (const [x, y, col] of [[18, 18, gold], [25, 24, '#5de58a'], [23, 34, '#71cfff'], [13, 34, red], [11, 24, '#c5a0ff']] as const) { line(x, y, 18, 27, edge); orb(x, y, 2, col); } orb(18, 27, 4, gold); break;
      case 18: orb(18, 27, 7, '#b57cff'); orb(18, 27, 4, '#fff0a8'); star(18, 19, light); star(12, 32, hi); star(24, 32, hi); break;
      case 19: line(18, 17, 13, 27, gold, 2); line(13, 27, 22, 27, light, 2); line(22, 27, 17, 36, red, 2); star(18, 27, light); break;
      default: orb(18, 28, 6, gold); orb(18, 28, 4, '#8ff5cc'); rect(16, 19, 4, 4, brass); star(18, 28, light); break;
    }
  } else if (kind === 'gem') {
    const hue = GEM_HUES[id % GEM_HUES.length];
    square(1, 2, 30, 30, 4, ink); square(2, 2, 28, 28, 3, brass); square(2, 1, 28, 26, 3, gold);
    square(3, 2, 26, 24, 3, hue); square(4, 3, 24, 22, 2, ink); square(5, 4, 22, 20, 2, '#233648');
    rect(6, 4, 20, 1, light); rect(7, 25, 18, 1, hue);
    const spots = [
      [[15, 14]], [[10, 9], [20, 19]], [[10, 9], [15, 14], [20, 19]],
      [[10, 9], [20, 9], [10, 19], [20, 19]], [[10, 9], [20, 9], [15, 14], [10, 19], [20, 19]],
      [[10, 8], [20, 8], [10, 14], [20, 14], [10, 20], [20, 20]],
    ][id % 6];
    for (const [x, y] of spots) {
      const r = id ? 2 : 4;
      rect(x - r, y - r, r * 2 + 1, r * 2 + 1, ink);
      rect(x - r + 1, y - r + 1, r * 2, r * 2, hue);
      rect(x - r + 1, y - r + 1, 2, 2, light);
    }
    star(27, 4, light);
  } else {
    const hue = GEM_HUES[id % GEM_HUES.length];
    rect(4, 5, 24, 22, ink); rect(5, 6, 22, 20, '#27414a'); rect(6, 7, 20, 18, '#f3dfae'); rect(7, 8, 18, 16, '#e3c485');
    for (const x of [2, 26]) { rect(x, 3, 4, 26, ink); rect(x + 1, 4, 2, 24, brass); rect(x + 1, 4, 1, 24, gold); rect(x + 1, 2, 2, 2, light); }
    rect(9, 10, 14, 2, hue); rect(9, 14, 12, 2, '#6e4326'); rect(9, 18, 14, 2, '#6e4326'); rect(18, 21, 5, 3, red);
    star(26, 5, light);
  }
  const tex = Texture.from(can);
  tex.source.scaleMode = 'nearest';
  return tex;
}

const chainOverlayCache = new Map<string, Texture>();

/**
 * 精绘 2× 像素风「玄铁镇魔锁链」透明覆层（供大厅未启封角色签使用）：
 * - 四角锻铁铆钉锚环 + 两条带真实重力垂弧的交叉重铁链
 * - 逐像素交替绘制「中空横环」与「穿孔竖扣环」，带黑铁勾边、顶面高光、暗部阴影与投影立体感
 * - 交点略微下沉（y ≈ 64%），自然让出上方 V 形豁口供角色名清晰展示，交点处锻铁锁环承托封印铜锁
 */
export function createForgedChainTexture(displayW: number, displayH: number): Texture {
  const gw = max(40, round(displayW / 2));
  const gh = max(24, round(displayH / 2));
  const key = `${gw}x${gh}`;
  const cached = chainOverlayCache.get(key);
  if (cached) return cached;

  const can = document.createElement('canvas');
  can.width = gw;
  can.height = gh;
  const ctx = can.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;

  const px = (x: number, y: number, col: string) => {
    const ix = round(x);
    const iy = round(y);
    if (ix >= 0 && iy >= 0 && ix < gw && iy < gh) {
      ctx.fillStyle = col;
      ctx.fillRect(ix, iy, 1, 1);
    }
  };

  // 四角锻铁铆钉扣环
  const drawAnchorShackle = (cx: number, cy: number) => {
    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = -3; dx <= 3; dx++) {
        const d2 = dx * dx + dy * dy;
        if (d2 > 11) continue;
        if (d2 >= 7) px(cx + dx, cy + dy, '#05090e');
        else if (d2 <= 1) px(cx + dx, cy + dy, '#151f26');
        else if (dx + dy <= -1) px(cx + dx, cy + dy, '#a8beca');
        else if (dx + dy <= 1) px(cx + dx, cy + dy, '#5a6e7a');
        else px(cx + dx, cy + dy, '#25313a');
      }
    }
    px(cx - 1, cy - 1, '#dce9f0');
  };

  // 单节中空横铁环（真实中空穿孔 + 金属顶面高光 + 黑铁外轮廓）
  const drawWideLink = (cx: number, cy: number, ang: number, shadowOnly: boolean, weathered: boolean) => {
    const ca = cos(ang);
    const sa = sin(ang);
    const rxOut = 4.6;
    const ryOut = 2.75;
    const rxIn = 2.35;
    const ryIn = 0.85;
    for (let ly = -4; ly <= 4; ly++) {
      for (let lx = -6; lx <= 6; lx++) {
        const u = lx * ca + ly * sa;
        const v = -lx * sa + ly * ca;
        // 跑道形（stadium）距离场，让铁环像真实锻打长圆链环而非圆点
        const ax = max(0, abs(u) - 2.0);
        const dOut = Math.hypot(ax / (rxOut - 2.0), v / ryOut);
        if (dOut > 1.28) continue;
        const axIn = max(0, abs(u) - 1.55);
        const dIn = Math.hypot(axIn / max(0.5, rxIn - 1.55), v / ryIn);
        if (dIn < 0.92) continue; // 真实镂空环眼！

        const gx = round(cx + lx);
        const gy = round(cy + ly);
        if (gx < 0 || gy < 0 || gx >= gw || gy >= gh) continue;

        if (shadowOnly) {
          ctx.fillStyle = 'rgba(3, 6, 10, 0.62)';
          ctx.fillRect(gx + 1, gy + 2, 1, 1);
          continue;
        }
        if (dOut > 0.96 || dIn < 1.18) {
          px(gx, gy, '#060a0f');
        } else if (v < -0.95 && u < 1.5) {
          px(gx, gy, '#cfe0e8');
        } else if (v < 0.05) {
          px(gx, gy, weathered && abs(u) < 1.6 ? '#7d745f' : '#7b919e');
        } else if (v < 1.25) {
          px(gx, gy, '#465863');
        } else {
          px(gx, gy, '#212d35');
        }
      }
    }
  };

  // 单节侧立穿扣环（垂直咬合于前后两个横环的环眼之间，形成真 3D 环环相扣！）
  const drawEdgeLink = (cx: number, cy: number, ang: number, shadowOnly: boolean) => {
    const ca = cos(ang);
    const sa = sin(ang);
    for (let ly = -3; ly <= 3; ly++) {
      for (let lx = -5; lx <= 5; lx++) {
        const u = lx * ca + ly * sa;
        const v = -lx * sa + ly * ca;
        if (abs(u) > 4.2 || abs(v) > 1.85) continue;
        // 去掉四角成圆头锻铁条
        if (abs(u) > 3.3 && abs(v) > 1.1) continue;

        const gx = round(cx + lx);
        const gy = round(cy + ly);
        if (gx < 0 || gy < 0 || gx >= gw || gy >= gh) continue;

        if (shadowOnly) {
          ctx.fillStyle = 'rgba(3, 6, 10, 0.58)';
          ctx.fillRect(gx + 1, gy + 2, 1, 1);
          continue;
        }
        if (abs(u) > 3.25 || abs(v) > 1.15) {
          px(gx, gy, '#05090e');
        } else if (v < -0.15) {
          px(gx, gy, abs(u) < 1.8 ? '#e2eef4' : '#9eb5c2');
        } else if (v < 0.65) {
          px(gx, gy, '#5e7480');
        } else {
          px(gx, gy, '#25323b');
        }
      }
    }
  };

  // 采样二次贝塞尔垂弧锁链上的环位与切线角
  const sampleChain = (
    p0: [number, number],
    p1: [number, number],
    p2: [number, number],
  ): Array<{ x: number; y: number; ang: number; idx: number }> => {
    const dense: Array<{ x: number; y: number; s: number }> = [];
    let acc = 0;
    const steps = 80;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const omt = 1 - t;
      const x = omt * omt * p0[0] + 2 * omt * t * p1[0] + t * t * p2[0];
      const y = omt * omt * p0[1] + 2 * omt * t * p1[1] + t * t * p2[1];
      if (i > 0) acc += Math.hypot(x - dense[i - 1].x, y - dense[i - 1].y);
      dense.push({ x, y, s: acc });
    }
    const totalLen = acc;
    const pitch = 5.4; // 每 5.4px 交替一节横环/竖环，环眼精准咬合！
    const count = max(6, round(totalLen / pitch));
    const res: Array<{ x: number; y: number; ang: number; idx: number }> = [];
    for (let k = 1; k < count; k++) {
      const targetS = (k / count) * totalLen;
      let j = 1;
      while (j < dense.length - 1 && dense[j].s < targetS) j++;
      const a = dense[j - 1];
      const b = dense[j];
      const f = b.s > a.s ? (targetS - a.s) / (b.s - a.s) : 0;
      const x = a.x + (b.x - a.x) * f;
      const y = a.y + (b.y - a.y) * f;
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      res.push({ x, y, ang, idx: k });
    }
    return res;
  };

  // 两条带重力垂弧的重玄铁链，在中心偏下 (gw/2, gh*0.64) 交汇锁死，自然托出上方角色名豁口
  const crossX = gw * 0.5;
  const crossY = round(gh * 0.64);
  const strands: Array<Array<{ x: number; y: number; ang: number; idx: number }>> = [
    sampleChain([6, 6], [crossX, crossY + 4], [gw - 7, gh - 7]),
    sampleChain([gw - 7, 6], [crossX, crossY + 4], [6, gh - 7]),
  ];

  // 1. 先绘制所有链条的投影层
  for (const st of strands) {
    for (const lk of st) {
      if (lk.idx % 2 === 1) drawWideLink(lk.x, lk.y, lk.ang, true, false);
      else drawEdgeLink(lk.x, lk.y, lk.ang, true);
    }
  }

  // 2. 绘制四角锻铁铆钉锚环
  drawAnchorShackle(6, 6);
  drawAnchorShackle(gw - 7, 6);
  drawAnchorShackle(6, gh - 7);
  drawAnchorShackle(gw - 7, gh - 7);

  // 3. 逐链分层绘制：先中空横环、再叠穿孔竖扣环，真实呈现玄铁环环相扣！
  for (const st of strands) {
    for (const lk of st) {
      if (lk.idx % 2 === 1) drawWideLink(lk.x, lk.y, lk.ang, false, lk.idx % 5 === 0);
    }
    for (const lk of st) {
      if (lk.idx % 2 === 0) drawEdgeLink(lk.x, lk.y, lk.ang, false);
    }
  }

  // 4. 锁链交汇处中心玄铁合锁环（承托金色封印铜锁）
  for (let dy = -6; dy <= 6; dy++) {
    for (let dx = -6; dx <= 6; dx++) {
      const d = Math.hypot(dx, dy);
      if (d > 6.2 || d < 2.2) continue;
      if (d > 5.1 || d < 3.0) px(crossX + dx, crossY + dy, '#05090e');
      else if (dx + dy < -1) px(crossX + dx, crossY + dy, '#c7d9e3');
      else if (dx + dy < 2) px(crossX + dx, crossY + dy, '#5c727e');
      else px(crossX + dx, crossY + dy, '#243038');
    }
  }

  const tex = Texture.from(can);
  tex.source.scaleMode = 'nearest';
  chainOverlayCache.set(key, tex);
  return tex;
}
