import { FX_START_MS, HIT_MS, ATTACK_MS, RELEASE_MS } from './xuanfuMotion';
import { Sprite, Texture } from 'pixi.js';
import type { CharacterId } from '../core/types';
import type { GameTextures } from './assets';
import { PixelFXUltRenderer, pfxActionDuration } from './pixelfxUltRenderer';
import { RealmHeroHDRenderer } from './realmHeroRenderer';

const { sin, cos, PI, floor, round, abs, max, min, sqrt } = Math;
const tau = PI * 2;
const clamp01 = (v: number) => max(0, min(1, v));

const CAST_PALETTE = ['#ffd45b', '#5cf3c6', '#ff823d', '#c98cff', '#80edff', '#ffe170', '#f7a3ff'];

const FOE_CFG = [
  { scale: 1.38, flip: -1, sh: 19, glow: '#7be35e', gy: 18, adv: 34 },
  { scale: 1.35, flip: -1, sh: 27, glow: '#e84848', gy: 21, adv: 40 },
  { scale: 1.08, flip: -1, sh: 20, glow: '#79b4ff', gy: 34, adv: 26 },
  { scale: 1.30, flip: -1, sh: 28, glow: '#d49a42', gy: 24, adv: 36 },
  { scale: 1.20, flip: -1, sh: 36, glow: '#62d46e', gy: 46, adv: 24 },
  { scale: 1.32, flip: 1, sh: 25, glow: '#7596d4', gy: 34, adv: 20 },
  { scale: 1.15, flip: -1, sh: 18, glow: '#b08cff', gy: 44, adv: 16 },
  { scale: 1.16, flip: -1, sh: 24, glow: '#ff4952', gy: 38, adv: 34 },
  { scale: 1.44, flip: -1, sh: 35, glow: '#8de342', gy: 36, adv: 20 },
  { scale: 1.37, flip: 1, sh: 38, glow: '#ff4c2e', gy: 46, adv: 30 },
];

export interface ArenaActionState {
  start: number;
  counter: boolean; // 怪物存活时追加反击，不能用作跳过玩家攻击的条件
  tier: number;
  foeId: number;
}

export interface ArenaStillState {
  start: number;
  duration: number;
  tier: number;
}

export interface ArenaProcState {
  at: number;
  duration: number;
  col: string;
}

/**
 * 1:1 像素级复刻 v14.2 500×150 高精度动态像素战场（单张 WebGL Texture 驱动）：
 * - 8 大秘境全部专属实时动态特效层（乌篷船水波、百鬼青火纸钱、悬棺云海、神庙青烟、血月花轿、天宫逆流飞瀑、星陨剑墟苍龙、幽冥鬼殿血雾鬼火）
 * - 道士像素分段骨骼动画（拂尘、飘带、衣摆、拔剑斩击、1px 暗描边）
 * - 10 只原画怪物定制 elasticDraw 骨骼待机/扑击 + 专属环境粒子
 * - 7 档剑阵招式 + 后 3 档逐级时停星盘（太虚止时 / 九天剑域 / 万剑归墟）+ 10 怪物专属反击特效 + 符箓发动法阵
 */
export class PixelArenaEngine {
  readonly sprite: Sprite;
  readonly hdRenderer: RealmHeroHDRenderer;
  readonly pfxUltRenderer: PixelFXUltRenderer;
  get hdSprite(): Sprite {
    return this.hdRenderer.sprite;
  }
  get pfxSprite(): Sprite {
    return this.pfxUltRenderer.sprite;
  }
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private g: CanvasRenderingContext2D;
  private texture: Texture;
  private textures: GameTextures;

  private rigLayer: HTMLCanvasElement;
  private rigSil: HTMLCanvasElement;
  private taoBaked: HTMLCanvasElement;
  private foeBaked: HTMLCanvasElement;
  private foeFlash: HTMLCanvasElement;
  private rigG: CanvasRenderingContext2D;
  private silG: CanvasRenderingContext2D;
  private taoBG: CanvasRenderingContext2D;
  private foeBG: CanvasRenderingContext2D;
  private foeFlashG: CanvasRenderingContext2D;
  private taoParts: HTMLCanvasElement[] | null = null;
  private taoBakeKey = '';
  private foeBakeKey = '';
  private lastDrawMs = 0;

  // 运行时状态（由 BattleScene 同步）
  characterId: CharacterId = 'xuanfu';
  realmTier = 0;
  sceneId = 0;
  foeId = 0;
  endless = false;
  enemyAlive = true;
  realmLoop = 0;
  pausedMs = 0;
  /** 可选：接入标准 4×2 精灵图（行 0 待机 4 帧，行 1 施法 4 帧）后自动切换真逐帧动画 */
  heroSheet: HTMLImageElement | null = null;
  /** 启用玄符道四阶实绘形态（四境共用透明动画图集与四阶技能进化） */
  useRealmHero = true;
  /** 启用 PixelFX 双缓冲高精像素大招（玄符道 4/5/6 档必杀 & 超必杀样板，可在 ?qa=fx 中实时一键对比旧版） */
  usePixelFxUlts = true;
  /** 可选：QA 审核台强制保持抬手施法姿势 */
  forceCastPose = false;
  /** 可选：QA 审核台强制受击震颤预览强度 (0..1) */
  forceHurt = 0;
  /** 可选：QA 审核台对比显示旧版 tao.png 虚影 */
  showOldGhost = false;
  /** 可选：QA 静态定格帧时间戳，用于精确截屏验收每个招式峰值 */
  qaFreezeNow: number | null = null;
  action: ArenaActionState | null = null;
  private releasedAction: ArenaActionState | null = null;
  still: ArenaStillState | null = null;
  proc: ArenaProcState | null = null;

  constructor(textures: GameTextures) {
    this.textures = textures;
    this.canvas = document.createElement('canvas');
    this.canvas.width = 500;
    this.canvas.height = 150;
    this.ctx = this.canvas.getContext('2d', { alpha: false })!;
    this.ctx.imageSmoothingEnabled = false;
    this.g = this.ctx;

    this.texture = Texture.from(this.canvas);
    this.texture.source.scaleMode = 'nearest';
    this.sprite = new Sprite(this.texture);
    this.hdRenderer = new RealmHeroHDRenderer(textures);
    this.pfxUltRenderer = new PixelFXUltRenderer(textures);

    const mk = () => {
      const c = document.createElement('canvas');
      c.width = 116;
      c.height = 104;
      return c;
    };
    this.rigLayer = mk();
    this.rigSil = mk();
    this.taoBaked = mk();
    this.foeBaked = mk();
    this.foeFlash = mk();
    this.rigG = this.rigLayer.getContext('2d')!;
    this.silG = this.rigSil.getContext('2d')!;
    this.taoBG = this.taoBaked.getContext('2d')!;
    this.foeBG = this.foeBaked.getContext('2d')!;
    this.foeFlashG = this.foeFlash.getContext('2d')!;
  }

  private rect(c: string, x: number, y: number, w = 1, h = 1): void {
    this.g.fillStyle = c;
    this.g.fillRect(round(x), round(y), round(w), round(h));
  }

  private line(c: string, x: number, y: number, u: number, v: number, w = 1): void {
    const n = max(1, Math.ceil(max(abs(x - u), abs(y - v))));
    for (let i = 0; i <= n; i++) {
      this.rect(c, x + ((u - x) * i) / n - w / 2 + 0.5, y + ((v - y) * i) / n - w / 2 + 0.5, w, w);
    }
  }

  private path(c: string, w: number, ...a: number[]): void {
    for (let i = 2; i < a.length; i += 2) this.line(c, a[i - 2], a[i - 1], a[i], a[i + 1], w);
  }

  private poly(c: string, ...a: number[]): void {
    let lo = 1e3;
    let hi = -1e3;
    for (let i = 1; i < a.length; i += 2) {
      lo = min(lo, a[i]);
      hi = max(hi, a[i]);
    }
    for (let y = Math.ceil(lo); y < hi; y++) {
      const xs: number[] = [];
      for (let i = 0, j = a.length - 2; i < a.length; j = i, i += 2) {
        const p = a[i + 1];
        const q = a[j + 1];
        if ((p > y) !== (q > y)) xs.push(round(a[i] + ((a[j] - a[i]) * (y - p)) / (q - p)));
      }
      xs.sort((m, n) => m - n);
      for (let j = 0; j + 1 < xs.length; j += 2) this.rect(c, xs[j], y, max(1, xs[j + 1] - xs[j]));
    }
  }

  private oval(c: string, x: number, y: number, w: number, h = w): void {
    const hh = max(1, round(h));
    for (let j = -hh; j <= hh; j++) {
      const dx = round(w * sqrt(max(0, 1 - (j * j) / (hh * hh))));
      this.rect(c, x - dx, y + j, 2 * dx + 1);
    }
  }

  private glow(x: number, y: number, r: number, c: string, amt = 1): void {
    this.g.save();
    this.g.globalCompositeOperation = 'lighter';
    this.g.globalAlpha = amt;
    const gr = this.g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, c);
    gr.addColorStop(1, c.slice(0, 7) + '00');
    this.g.fillStyle = gr;
    this.g.fillRect(x - r, y - r, 2 * r, 2 * r);
    this.g.restore();
  }

  private ring(x: number, y: number, r: number, color: string, step = 72, stretch = 1, a = 0): void {
    for (let i = 0; i < step; i++) {
      const u = a + (i * tau) / step;
      const v = u + tau / step;
      this.line(color, x + r * cos(u), y + r * sin(u) * stretch, x + r * cos(v), y + r * sin(v) * stretch);
    }
  }

  private sparkle(x: number, y: number, w: number, c: string): void {
    this.path(c, 1, x - w, y, x + w, y);
    this.path(c, 1, x, y - w, x, y + w);
    this.rect('#fffddd', x, y, 2, 2);
  }

  private seal(x: number, y: number, r: number, a: number, col: string): void {
    const px = (i: number, k: number): [number, number] => [x + cos(a + (i * tau) / 8) * r * k, y + sin(a + (i * tau) / 8) * r * k];
    for (let i = 0; i < 8; i++) {
      const p1 = px(i, 1); const p2 = px(i + 1, 1);
      const q1 = px(i, 0.82); const q2 = px(i + 3, 0.82);
      const s1 = px(i, 0.95); const s2 = px(i, 0.85);
      this.line(col, p1[0], p1[1], p2[0], p2[1]);
      this.line(col, q1[0], q1[1], q2[0], q2[1]);
      this.line('#fff8b2', s1[0], s1[1], s2[0], s2[1], 2);
    }
  }

  private burst(x: number, y: number, q: number, col: string): void {
    this.glow(x, y, 65, col, 1 - q);
    for (let i = 0; i < 64; i++) {
      const a = i * 8.35;
      const d = (12 + ((i * 89) % 52)) * Math.pow(q, 0.6);
      this.line(
        i % 3 ? col : '#fff6c9',
        x + cos(a) * d,
        y + sin(a) * d * 0.72 + q * q * 13,
        x + cos(a) * d * (1.25 - 0.25 * q),
        y + sin(a) * d * (1.25 - 0.25 * q) * 0.72 + q * q * 13,
        i % 4 ? 1 : 2,
      );
    }
  }

  private bolt(x1: number, y1: number, x2: number, y2: number, c: string, seed: number, w = 2): void {
    let px = x1;
    let py = y1;
    for (let i = 1; i <= 7; i++) {
      const k = i / 7;
      const j = i < 7 ? sin(seed + i * 4.7) * 12 : 0;
      const nx = x1 + (x2 - x1) * k + j;
      const ny = y1 + (y2 - y1) * k + cos(seed + i * 3.1) * (i < 7 ? 5 : 0);
      this.line(c, px, py, nx, ny, w);
      this.line('#ffffff', px, py, nx, ny, 1);
      px = nx;
      py = ny;
    }
  }

  private sword(x: number, y: number, angle: number, L: number, c: string, trail = 0): void {
    this.g.save();
    this.g.translate(round(x), round(y));
    this.g.rotate(angle);
    const a = round(-L * 0.7);
    const sz = L > 60 ? 3 : 2;
    if (trail > 0) {
      this.poly(c + '55', a - trail, 0, a, -sz * 2, 0, 0, a, sz * 2);
      this.line(c + 'cc', a - trail * 0.82, 0, a, 0);
    }
    this.poly('#071b29', a - 1, -sz - 1, -6, -sz - 1, 2, 0, -6, sz + 2, a - 1, sz + 2);
    this.poly(c, a, -sz, -7, -sz, 1, 0, -7, sz + 1, a, sz + 1);
    this.poly('#ffffdd', a, -sz, -6, -sz, 0, 0, a, 1);
    this.line('#8c4031', -L, 0, a, 0, 3);
    this.line('#ffe487', -L, 0, a, 0);
    this.path('#ffb43a', 3, a + 2, -sz * 3, a, 0, a + 2, sz * 3);
    this.line('#fff8bb', a, -sz * 2, a, sz * 2);
    this.rect(c, a - 2, -1, 3, 3);
    this.rect('#ffb648', -L - 1, -1, 3, 3);
    this.g.restore();
  }

  /** 绘制道家像素符纸（旋转、1px 暗描边、纸底、朱砂/金篆符纹、可选火焰尾焰与飞驰残影） */
  private talisman(
    x: number,
    y: number,
    angle: number,
    scale: number,
    paperCol: string,
    runeCol: string,
    glowCol: string,
    trail = 0,
    burning = false,
    t = 0,
  ): void {
    this.g.save();
    this.g.translate(round(x), round(y));
    this.g.rotate(angle);
    const hw = max(2, round(3.5 * scale));
    const hh = max(4, round(6.5 * scale));
    if (trail > 0) {
      this.poly(glowCol + '55', -hh - trail, 0, -hh, -hw - 1, hh * 0.4, 0, -hh, hw + 1);
      this.line(glowCol + 'cc', -hh - trail * 0.78, 0, -hh, 0, max(1, round(scale)));
    }
    // 1px 暗墨描边 + 符纸本体（横向飞驰时沿 X 为长边）
    this.rect('#140c0a', -hh - 1, -hw - 1, hh * 2 + 2, hw * 2 + 2);
    this.rect(paperCol, -hh, -hw, hh * 2, hw * 2);
    // 顶部与前缘高光
    this.rect('#fff8db', -hh, -hw, hh * 2, 1);
    this.rect(glowCol, hh - 1, -hw, 1, hw * 2);
    // 符头横杠 + 中心曲折朱砂/雷篆符纹
    const s = max(1, round(scale));
    this.rect(runeCol, hh - 2 - s, -hw + 1, s, hw * 2 - 2);
    this.line(runeCol, hh - 3 - s, -hw + 2, 0, hw - 2, s);
    this.line(runeCol, 0, hw - 2, -hh + 3, -hw + 2, s);
    this.rect(runeCol, -hh + 2, -1, 2, 2);
    if (burning) {
      const fl = 2 + round(abs(sin(t * 24 + x)) * 3);
      this.rect(glowCol, -hh - fl, -hw, fl, 2);
      this.rect('#fff4b8', -hh - max(1, fl - 1), hw - 2, max(1, fl - 1), 2);
    }
    this.g.restore();
  }

  /** 绘制高耸像素篆文符柱（五档 · 九宫封魔阵） */
  private talismanPillar(x: number, topY: number, botY: number, w: number, outerCol: string, coreCol: string, t: number): void {
    const h = max(8, round(botY - topY));
    const hw = max(3, round(w / 2));
    this.rect('#081715', x - hw - 1, topY - 1, hw * 2 + 2, h + 2);
    this.rect(outerCol + 'aa', x - hw, topY, hw * 2, h);
    this.rect(coreCol, x - max(1, hw - 2), topY + 2, max(2, (hw - 2) * 2), max(2, h - 4));
    // 符柱内滚动像素篆文
    const scroll = floor(t * 36) % 10;
    for (let ry = topY + 4 + scroll; ry < botY - 4; ry += 10) {
      this.rect('#10362e', x - max(1, hw - 2), ry, max(2, (hw - 2) * 2), 2);
      this.rect('#fff7c2', x - 1, ry + 3, 2, 3);
    }
    this.rect('#fffad6', x - hw - 1, topY, hw * 2 + 2, 2);
    this.rect('#fffad6', x - hw - 1, botY - 2, hw * 2 + 2, 2);
  }

  /** 绘制遮天巨型像素古卷「敕令」镇魔神符（炼气期 3 档天心主雷符 / 6 档万符归墟通用实绘贴图） */
  private edictStamp(cx: number, cy: number, halfW: number, halfH: number, alpha: number, _t: number): void {
    const edict = this.textures.rawImages.xuanfuRealms?.edict;
    this.g.save();
    this.g.globalAlpha = clamp01(alpha);
    const h = round(halfH * 2.15);
    const aspect = edict?.naturalWidth && edict?.naturalHeight ? edict.naturalWidth / edict.naturalHeight : 168 / 276;
    const w = max(round(halfW * 1.9), round(h * aspect));
    this.glow(cx, cy, max(w, h) * 1.1, '#ffbf47', 0.62 * alpha);
    if (edict?.naturalWidth) {
      this.g.imageSmoothingEnabled = true;
      this.g.drawImage(edict, round(cx - w * 0.5), round(cy - h * 0.5), w, h);
      this.g.imageSmoothingEnabled = false;
      this.g.restore();
      return;
    }
    const x0 = round(cx - halfW);
    const y0 = round(cy - halfH);
    this.rect('#ffe074', x0, y0, round(halfW * 2), round(halfH * 2));
    this.rect('#d43742', x0 + 3, y0 + 3, round(halfW * 2) - 6, round(halfH * 2) - 6);
    this.g.restore();
  }

  private mistBand(y0: number, span: number, speed: number, count: number, color: string, minW: number, maxW: number, h: number, tt: number): void {
    this.g.save();
    this.g.fillStyle = color;
    for (let i = 0; i < count; i++) {
      const w = minW + ((i * 37) % max(1, maxW - minW));
      const x = (((i * 113 + tt * speed * (0.75 + (i % 3) * 0.25)) % (500 + w)) + (500 + w)) % (500 + w) - w;
      const y = y0 + ((i * 29) % max(1, span)) + sin(tt * 0.9 + i) * 1.4;
      this.g.fillRect(round(x), round(y), w, h);
    }
    this.g.restore();
  }

  private flameTongue(x: number, y: number, h: number, outer: string, mid: string, core: string, s0: number, tt: number): void {
    const sw = sin(tt * 8 + s0) * 1.2;
    this.rect(outer, x - 1 + sw * 0.4, y - h, 3, h + 1);
    this.rect(mid, x + sw * 0.6, y - max(1, h - 1), 2, max(1, h - 1));
    this.rect(core, x, y - 1, 1, 2);
  }

  private ensureTaoRig(): HTMLCanvasElement[] | null {
    if (this.taoParts) return this.taoParts;
    const src = this.textures.rawImages.tao;
    if (!src || !src.naturalWidth) return null;
    const w = src.width;
    const h = src.height;
    const make = () => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      return c;
    };
    const sheets = Array.from({ length: 6 }, make);
    const base = sheets[0].getContext('2d')!;
    base.drawImage(src, 0, 0);
    const data = base.getImageData(0, 0, w, h);
    const parts = sheets.map(() => base.createImageData(w, h));
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        if (!data.data[i + 3]) continue;
        let n = 0;
        if (y < 16 && x <= 17 && data.data[i] > 132) n = 1;
        if (x <= 9 && y >= 18 && y < 41) n = 2;
        if (x >= 39 && y >= 30) n = 3;
        if (y >= 62) n = 4;
        if (y >= 44 && y < 62 && x < 14) n = 5;
        parts[n].data.set(data.data.subarray(i, i + 4), i);
      }
    }
    sheets.forEach((c, idx) => c.getContext('2d')!.putImageData(parts[idx], 0, 0));
    this.taoParts = sheets;
    return sheets;
  }

  private bakeOutline(dstG: CanvasRenderingContext2D, alpha: number): void {
    this.silG.clearRect(0, 0, 116, 104);
    this.silG.drawImage(this.rigLayer, 0, 0);
    this.silG.globalCompositeOperation = 'source-in';
    this.silG.fillStyle = '#0a101c';
    this.silG.fillRect(0, 0, 116, 104);
    this.silG.globalCompositeOperation = 'source-over';
    dstG.clearRect(0, 0, 116, 104);
    dstG.imageSmoothingEnabled = false;
    dstG.save();
    dstG.globalAlpha = alpha;
    for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) dstG.drawImage(this.rigSil, dx, dy);
    dstG.restore();
    dstG.drawImage(this.rigLayer, 0, 0);
  }

  private isHDRealmActive(): boolean {
    return this.useRealmHero && this.characterId === 'xuanfu';
  }

  private drawTaoHero(t: number, x: number, y: number, a: number, hurt: number, tier = 0): void {
    // 1. 若已提供标准 4×2 精灵图（行 0 待机 4 帧，行 1 施法 4 帧），直接走真逐帧动画播放器
    if (this.heroSheet && this.heroSheet.naturalWidth >= 16) {
      const fw = floor(this.heroSheet.naturalWidth / 4);
      const fh = floor(this.heroSheet.naturalHeight / 2);
      const row = a > 0.04 ? 1 : 0;
      const col = a > 0.04 ? min(3, floor(a * 4)) : floor(t * 6) % 4;
      this.g.save();
      this.g.translate(round(x), round(y));
      if (hurt > 0.08) this.g.translate(-round(hurt * 4), round(hurt * 2));
      this.g.drawImage(this.heroSheet, col * fw, row * fh, fw, fh, -round(fw / 2), -fh, fw, fh);
      this.g.restore();
      return;
    }

    const p = this.ensureTaoRig();
    if (!p) {
      const src = this.textures.rawImages.tao;
      if (src?.naturalWidth) this.g.drawImage(src, round(x - src.width / 2), round(y - src.height));
      return;
    }
    const isXuanfu = this.characterId === 'xuanfu';
    const castCol = CAST_PALETTE[tier] || '#ffd45b';

    // 玄符道待机/施法灵气底环（待机保留绕身微光灵尘，但不再悬浮符箓；施法原地稳立、无滑步残影）
    if (isXuanfu) {
      const idleAlpha = a > 0.05 ? 0.42 : 0.2 + sin(t * 3.2) * 0.06;
      const auraCol = a > 0.05 ? castCol : (this.realmTier >= 3 ? '#fff0a8' : this.realmTier >= 2 ? '#8ef9ff' : '#62efad');
      this.glow(x, y - 34, a > 0.05 ? 28 : 20, auraCol, idleAlpha);
      for (let i = 0; i < 4; i++) {
        const ang = t * 1.9 + (i * tau) / 4;
        const mx = x + cos(ang) * (19 + (i % 2) * 4);
        const my = y - 24 - ((t * 14 + i * 15) % 36) + sin(ang) * 4;
        if (sin(ang) < 0) {
          this.rect(i % 2 ? auraCol : '#fff6cc', mx, my, 2, 2);
        }
      }
    }

    const castImg = isXuanfu && a > 0.05 ? this.textures.rawImages.taoCast : null;
    const useTrueCast = Boolean(castImg && castImg.naturalWidth > 0);
    const hz = a || hurt ? 30 : 12;
    const bk = `${this.characterId}|${useTrueCast ? 'cast' : 'idle'}|${floor(t * hz)}|${round(a * 24)}|${round(hurt * 24)}|${tier}`;
    if (bk !== this.taoBakeKey) {
      this.taoBakeKey = bk;
      const world = this.g;
      this.g = this.rigG;
      this.g.setTransform(1, 0, 0, 1, 0, 0);
      this.g.clearRect(0, 0, 116, 104);
      this.g.imageSmoothingEnabled = false;
      this.g.save();

      if (useTrueCast && castImg) {
        // 真·剑指抬手像素帧（51×72，anchorX=26 对齐 tao.png footCx=23 => dx=58-24=34，脚底与发髻 1:1 严丝合缝）
        const lift = -round(sin(a * PI) * 1.0) + round(hurt * 2);
        this.g.drawImage(castImg, 58 - 24 - round(hurt * 4), 92 - castImg.height + lift);
      } else {
        const w = p[0].width;
        const h = p[0].height;
        const breath = round(sin(t * 3.1) * 1.0);
        const sway = sin(t * 4.1);
        const lead = round((isXuanfu ? 0 : a * 5) - hurt * 4);
        this.g.translate(58 - floor(w / 2), 92 - h);

        const strip = (n: number, from: number, to: number, fn: (j: number) => number) => {
          for (let j = from; j < to; j++) {
            this.g.drawImage(p[n], 0, j, w, 1, round(fn(j)), j, w, 1);
          }
        };
        this.g.drawImage(p[4], 0, 0);
        const join = 62;
        const lift = breath - round(a * (isXuanfu ? 1.5 : 2)) + round(hurt * 2);
        const drape = (j: number) => lead * min(1, (join - j) / 25);
        this.g.drawImage(p[0], 0, 0, w, 41, lead, lift, w, 41);
        for (let j = 41; j < join; j++) {
          const y1 = round((lift * (join - j)) / (join - 41));
          const y2 = round((lift * (join - j - 1)) / (join - 41));
          if (1 + y2 - y1 > 0) this.g.drawImage(p[0], 0, j, w, 1, round(drape(j)), j + y1, w, 1 + y2 - y1);
        }
        strip(5, 42, join, (j) => drape(j) + sin(t * 4.8 - j * 0.24) * (1.2 + a * 0.8));
        this.g.translate(lead, lift);
        strip(1, 5, 16, (j) => sin(t * 5.4 + j * 0.51) * (j - 6) * (0.17 + a * 0.1) - a * 1.2);
        strip(2, 18, 41, (j) => sin(t * 3.3 - j * 0.14) * (j - 18) * (0.1 + a * 0.1) - a * (j - 18) * 0.12);
        strip(3, 30, 41, (j) => sway * (j - 30) * 0.14 - a * (j - 30) * 0.22);

        if (!isXuanfu && a > 0.05) {
          this.g.save();
          this.g.translate(31, 35);
          this.g.rotate(-1.1 * a);
          this.line('#844a28', 0, 0, 16, 0, 2);
          this.line('#ffcf5a', 13, -4, 13, 4, 2);
          this.line('#3a8e9f', 15, -1, 40, 0, 3);
          this.line('#fffcd8', 15, -1, 43, -1, 2);
          this.g.restore();
        }
      }
      this.g.restore();
      this.g = world;
      this.bakeOutline(this.taoBG, 0.7);
    }
    this.g.save();
    this.g.translate(round(x), round(y));
    this.g.drawImage(this.taoBaked, -58, -92);
    if (hurt > 0.22) {
      this.g.globalAlpha = hurt * 0.45;
      this.g.fillStyle = '#ff6b6b';
      this.g.fillRect(-18, -72, 36, 68);
    }
    this.g.restore();

    // 玄符道前景特效：仅在攻击剑指抬手瞬间于指尖正前方凝现发光灵符（精确锚定 tao_cast.png 指尖坐标 x+23, y-60）
    if (isXuanfu) {
      if (a > 0.05) {
        const tipX = x + 23;
        const tipY = y - 60 - round(sin(a * PI) * 1.0);
        this.glow(tipX + 2, tipY, 13 + tier * 1.5, castCol, 0.85 * a);
        this.sparkle(tipX + 1, tipY, 3, '#fff9d6');
        // 指尖前跃出的燃烧祭符
        this.talisman(tipX + 9, tipY, PI / 2 - 0.18, 0.88, '#ffdf73', '#c82e24', castCol, 6 * a, true, t);
      }
      // 待机与施法前景绕身微光灵尘
      for (let i = 0; i < 4; i++) {
        const ang = t * 1.9 + (i * tau) / 4;
        if (sin(ang) >= 0) {
          const mx = x + cos(ang) * (19 + (i % 2) * 4);
          const my = y - 24 - ((t * 14 + i * 15) % 36) + sin(ang) * 4;
          const auraCol = a > 0.05 ? castCol : '#8ef9d0';
          this.rect(i % 2 ? auraCol : '#fff6cc', mx, my, 2, 2);
        }
      }
    }
  }

  private elasticDraw(img: HTMLImageElement, ox: number, oy: number, w: number, h: number, topY: number, botY: number, lift: number, dxFn: (r: number) => number): void {
    for (let r = 0; r < topY; r++) {
      this.g.drawImage(img, 0, r, w, 1, ox + round(dxFn(r)), oy + r + lift, w, 1);
    }
    const span = max(1, botY - topY);
    for (let r = topY; r < botY; r++) {
      const y1 = oy + r + round((lift * (botY - r)) / span);
      const y2 = oy + r + 1 + round((lift * (botY - r - 1)) / span);
      if (y2 > y1) this.g.drawImage(img, 0, r, w, 1, ox + round(dxFn(r)), y1, w, y2 - y1);
    }
    if (botY < h) {
      this.g.drawImage(img, 0, botY, w, h - botY, ox + round(dxFn(botY)), oy + botY, w, h - botY);
    }
  }

  /**
   * 街机级两段式怪物受击闪白→炽红频闪曲线：
   * - 命中瞬间 (0~85ms)：高对比纯白像素剪影强闪（经典受击确认帧）
   * - 随后 (85ms~末段)：炽红受击强闪 + 明暗交替频闪（大招持续更久，烟尘散开时仍清晰可读）+ 高频受击微震
   */
  private computeFoeHitFlash(
    u: number,
    tier: number,
    counter: boolean,
  ): { color: string; alpha: number; jitterX: number; rimGlow: string; rimAlpha: number } {
    const contact = (HIT_MS - FX_START_MS) / 1000;
    if (!this.action || u < contact) {
      return { color: '', alpha: 0, jitterX: 0, rimGlow: '', rimAlpha: 0 };
    }
    const dur = counter ? 0.36 : tier >= 6 ? 1.25 : tier >= 4 ? 1.05 : tier >= 2 ? 0.68 : 0.48;
    const hu = u - contact;
    if (hu < 0 || hu > dur) {
      return { color: '', alpha: 0, jitterX: 0, rimGlow: '', rimAlpha: 0 };
    }
    const p = hu / dur;
    const amp = (2.4 + min(2.4, tier * 0.42)) * Math.pow(1 - p, 1.35);
    const jitterX = round(sin(hu * 110) * amp);

    // 阶段 1：命中瞬间纯白剪影强闪（~5 帧）
    if (hu < 0.085) {
      return {
        color: '#ffffff',
        alpha: hu < 0.055 ? 0.95 : 0.84,
        jitterX,
        rimGlow: '#ffffff',
        rimAlpha: 0.32,
      };
    }
    // 阶段 2：立刻切炽红强闪，白→红形成极强视觉反差
    if (hu < 0.165) {
      return {
        color: '#ff2436',
        alpha: 0.82,
        jitterX,
        rimGlow: '#ff2838',
        rimAlpha: 0.30,
      };
    }
    // 阶段 3：极短回落，让怪物原色闪回一帧以强化频闪感
    if (hu < 0.215) {
      return {
        color: '#ff2838',
        alpha: 0.16,
        jitterX,
        rimGlow: '#ff2838',
        rimAlpha: 0.06,
      };
    }
    // 阶段 4：二次受击强闪（高档招式带一次暖白炽红爆闪）
    if (hu < 0.295) {
      const hotPop = tier >= 3 && hu < 0.25;
      return {
        color: hotPop ? '#ffd6d6' : '#ff2436',
        alpha: hotPop ? 0.86 : tier >= 3 ? 0.76 : 0.70,
        jitterX,
        rimGlow: hotPop ? '#ff9ea8' : '#ff2e3d',
        rimAlpha: 0.24,
      };
    }
    // 阶段 5：余震衰减炽红频闪（高档大招在 0.36~0.43s 追加一次连击爆闪）
    const decay = Math.pow(max(0, 1 - (hu - 0.295) / max(0.08, dur - 0.295)), 1.15);
    if (tier >= 4 && hu >= 0.36 && hu <= 0.43) {
      return {
        color: '#ffb8be',
        alpha: 0.74 * decay,
        jitterX,
        rimGlow: '#ff5263',
        rimAlpha: 0.24 * decay,
      };
    }
    const pulseOn = sin((hu - 0.295) * 44) > -0.15;
    return {
      color: '#ff2234',
      alpha: (pulseOn ? 0.66 : 0.14) * decay,
      jitterX,
      rimGlow: '#ff2434',
      rimAlpha: (pulseOn ? 0.20 : 0.04) * decay,
    };
  }

  private drawFoe(
    id: number,
    t: number,
    x: number,
    y: number,
    rage: number,
    hit: number,
    flash?: { color: string; alpha: number; jitterX: number; rimGlow: string; rimAlpha: number },
  ): void {
    const img = this.textures.rawImages.foes[id];
    if (!img || !img.naturalWidth) return;
    const cfg = FOE_CFG[id] || FOE_CFG[0];
    const w = img.width;
    const h = img.height;
    const ox = 58 - floor(w / 2);
    const oy = 92 - h;
    const dir = -cfg.flip;
    const floatY = id === 6 ? 10 + sin(t * 2.4) * 4 + rage * 6 : 0;
    const shScale = id === 6 ? max(0.55, 1 - floatY * 0.022) : 1;
    this.oval('#091125a4', x, 134, round(cfg.sh * shScale), 3);

    if (this.enemyAlive) {
      if (id === 4 || id === 9 || this.realmLoop > 0) {
        const n = id === 9 ? 16 : id === 4 ? 12 : 8;
        for (let k = 0; k < n; k++) {
          const u = (k * 0.37 + t * (id === 9 ? 0.46 : 0.34)) % 1;
          this.rect(k % 2 ? cfg.glow : '#ffe082', x + sin(k * 11 + u * 5) * (cfg.sh * 0.95), y - u * (h * cfg.scale * 0.95), 1 + (k % 3 === 0 ? 1 : 0), 2);
        }
      }
      if (id === 9) {
        this.ring(x, 133, 36 + sin(t * 3) * 3, '#ff4a33aa', 48, 0.16);
        this.glow(x, y - cfg.gy, 56, '#ff3822', 0.32 + sin(t * 3.2) * 0.08);
      } else if (id === 4) {
        this.glow(x, y - cfg.gy, 52, '#5ae06b', 0.24 + sin(t * 2.4) * 0.06);
      } else {
        this.glow(x, y - cfg.gy - floatY, 42, cfg.glow, 0.2);
      }
    }

    const fHz = rage || hit ? 30 : 12;
    const fKey = `${id}|${floor(t * fHz)}|${round(rage * 24)}|${round(hit * 24)}`;
    if (fKey !== this.foeBakeKey) {
      this.foeBakeKey = fKey;
      const world = this.g;
      this.g = this.rigG;
      this.g.setTransform(1, 0, 0, 1, 0, 0);
      this.g.clearRect(0, 0, 116, 104);
      this.g.imageSmoothingEnabled = false;
      const lunge = round((rage * 6 - hit * 4) * dir);
      if (id === 0) {
        const hop = round(Math.pow(max(0, sin(t * 4.8)), 3) * 3 + sin(rage * PI) * 11);
        const crouch = hop > 0 ? 0 : round(max(0, -sin(t * 4.8)) * 1.2);
        const lean = lunge + round(sin(t * 2.6) * 0.8 * dir);
        this.elasticDraw(img, ox, oy - hop, w, h, 10, 21, crouch, (r) => (r < 21 ? lean * (1 - r / 21) : 0));
      } else if (id === 1) {
        const jump = round(sin(rage * PI) * 7);
        const pant = round(sin(t * 4.4) * 1.1);
        this.elasticDraw(img, ox, oy - jump, w, h, 13, 25, pant, (r) => (r < 25 ? (lunge + sin(t * 4.4) * 0.7 * dir) * (1 - r / 25) : 0));
        this.rect(rage > 0.3 ? '#fff0a8' : '#ff2d3c', ox + w - 9 + lunge, oy + 12 + pant - jump, 2, 1);
      } else if (id === 2) {
        const shiver = sin(t * 7.2) * 0.35;
        const sway = sin(t * 2.2) * 0.9;
        const lift = round(sin(t * 2.5) * 0.9);
        this.elasticDraw(img, ox, oy, w, h, 34, 58, lift, (r) => (r < 58 ? (lunge + (sway + shiver) * dir) * (1 - r / 58) : 0));
      } else if (id === 3) {
        const wheelRock = round((sin(t * 2.6) + sin(t * 5.2) * 0.35) * 1.5);
        const neckTwitch = sin(t * 6.4) * 0.9;
        this.elasticDraw(img, ox + wheelRock, oy, w, h, 16, 32, round(sin(t * 5.2) * 0.7), (r) => (r < 18 ? neckTwitch + lunge : r < 32 ? lunge * 0.4 : 0));
      } else if (id === 4) {
        const breath = round(sin(t * 1.9) * 1.5);
        const slam = rage > 0 ? (rage < 0.45 ? -round(rage * 12) : round((rage - 0.45) * 6)) : 0;
        this.elasticDraw(img, ox, oy, w, h, 36, 64, breath + slam, (r) => (r < 64 ? lunge * (1 - r / 64) : 0));
      } else if (id === 5) {
        const lift = round(sin(t * 4.8) * 1.5 + sin(rage * PI) * 9);
        const tilt = round(sin(t * 2.4) * 0.8 * dir);
        this.elasticDraw(img, ox, oy - lift, w, h, 26, 43, round(sin(t * 4.8 + 0.8) * 0.8), (r) => (r < 43 ? (lunge + tilt) * (1 - r / 43) : 0));
      } else if (id === 6) {
        const sway = sin(t * 2.1) * 1.1;
        for (let r = 0; r < h; r++) {
          const hem = r > 38 ? sin(t * 3.8 - r * 0.22) * (r - 38) * 0.11 : 0;
          this.g.drawImage(img, 0, r, w, 1, ox + round(sway + lunge * (r < 42 ? 1 : 0.5) + hem), oy + r, w, 1);
        }
      } else if (id === 7) {
        const breath = round(sin(t * 2.1) * 0.9);
        this.elasticDraw(img, ox, oy, w, h, 34, 57, breath, (r) => (r < 57 ? lunge * (1 - r / 57) : 0) + (r < 20 ? sin(t * 6.4 - r * 0.28) * (20 - r) * 0.11 : 0));
      } else if (id === 8) {
        const squish = round(sin(t * 2.5) * 1.2);
        this.elasticDraw(img, ox, oy, w, h, 18, 44, squish, (r) => (r < 44 ? lunge * (1 - r / 44) : 0) + (r >= 18 && r < 40 ? sin(t * 3.2 + r * 0.16) : 0));
      } else {
        const breath = round(sin(t * 2.0) * 1.6) - round(rage * 3);
        const trem = rage > 0.1 ? sin(t * 36) * 1.2 : sin(t * 14) * 0.2;
        this.elasticDraw(img, ox, oy, w, h, 34, 57, breath, (r) => (r < 57 ? (lunge + trem) * (1 - r / 57) : 0));
      }
      this.g = world;
      this.bakeOutline(this.foeBG, 0.68);
    }

    const drawY = y - floatY;
    const drawX = round(x + (flash?.jitterX ?? 0));
    if (flash && flash.rimAlpha > 0.02 && flash.rimGlow) {
      this.glow(drawX, drawY - cfg.gy, 44, flash.rimGlow, flash.rimAlpha);
    }
    this.g.save();
    this.g.translate(drawX, round(drawY));
    this.g.scale(cfg.flip * cfg.scale, cfg.scale);
    this.g.drawImage(this.foeBaked, -58, -92);
    // 像素级精准剪影受击闪白 / 闪红叠加（仅覆盖怪物非透明像素，零方框溢色）
    if (flash && flash.alpha > 0.02 && flash.color) {
      const fg = this.foeFlashG;
      fg.globalCompositeOperation = 'source-over';
      fg.clearRect(0, 0, 116, 104);
      fg.imageSmoothingEnabled = false;
      fg.drawImage(this.foeBaked, 0, 0);
      fg.globalCompositeOperation = 'source-in';
      fg.fillStyle = flash.color;
      fg.fillRect(0, 0, 116, 104);
      fg.globalCompositeOperation = 'source-over';

      const prevAlpha = this.g.globalAlpha;
      this.g.globalAlpha = prevAlpha * clamp01(flash.alpha);
      this.g.drawImage(this.foeFlash, -58, -92);
      // 纯白瞬闪时额外叠一层轻量 additive 提亮，确保暗色怪物（如黑鸦/鬼王）也瞬间惨白
      if (flash.color === '#ffffff') {
        this.g.globalCompositeOperation = 'lighter';
        this.g.globalAlpha = prevAlpha * clamp01(flash.alpha * 0.45);
        this.g.drawImage(this.foeFlash, -58, -92);
        this.g.globalCompositeOperation = 'source-over';
      }
      this.g.globalAlpha = prevAlpha;
    }
    this.g.restore();

    if (!this.enemyAlive) return;
    if (id === 1) {
      for (let k = 0; k < 3; k++) { const p = (t * 0.85 + k * 0.33) % 1; this.rect(k % 2 ? '#d67070' : '#a8c4cf', x - 24 - p * 14, y - 22 - p * 7 + sin(t * 4 + k) * 2, 2, 1); }
    } else if (id === 2) {
      for (let k = 0; k < 5; k++) { const p = (t * 0.55 + k * 0.21) % 1; this.rect(k % 2 ? '#8ef2ff' : '#b692ff', x + sin(t * 2.8 + k * 2.1) * 18, y - 8 - p * 62, 1, 2); }
    } else if (id === 5) {
      for (let k = 0; k < 5; k++) { const p = (t * 0.45 + k * 0.21) % 1; const fx = x + sin(t * 2 + k * 1.9) * 28; const fy = y - 56 + p * 52; this.rect('#151c2e', fx, fy, 3, 1); this.rect('#708bb5', fx, fy, 1, 1); }
    } else if (id === 6) {
      for (let k = 0; k < 4; k++) { const a = t * 1.9 + k * PI * 0.5; const wx = x + cos(a) * 28; const wy = drawY - 36 + sin(a) * 14; const col = k % 2 ? '#7cf6ff' : '#f7a3ff'; this.glow(wx, wy, 8, col, 0.55); this.rect(col, wx - 1, wy - 1, 2, 2); }
    } else if (id === 8) {
      const lx = x - 31; const ly = y - 49 + sin(t * 2.7) * 1.5;
      this.glow(lx, ly, 16 + sin(t * 7) * 2, '#ffae3d', 0.65); this.rect('#fff3b0', lx, ly, 2, 2);
      for (let k = 0; k < 6; k++) { const p = (t * 0.48 + k * 0.17) % 1; this.rect(k % 2 ? '#99f249' : '#d9ff70', x + 6 + sin(t * 2 + k * 2) * 16, y - 54 - p * 26, 2, 2); }
    } else if (id === 9) {
      for (const oxH of [-15, 5]) {
        const hx = x + oxH; const hy = y - 81 + sin(t * 2.0) * 1.5;
        this.glow(hx, hy, 12, '#ff4a24', 0.58);
        for (let k = 0; k < 3; k++) { const p = (t * 1.4 + k * 0.33 + (oxH > 0 ? 0.5 : 0)) % 1; this.rect(k % 2 ? '#ff7526' : '#fff08a', hx + sin(t * 8 + k) * 3, hy - p * 14, 2, 2); }
      }
    }
  }

  private drawSceneLive(id: number, tt: number): void {
    const s0 = this.textures.rawImages.scenes[0];
    const boat = this.textures.rawImages.boat;
    if (id === 0) {
      if (s0?.naturalWidth) {
        const sx = s0.naturalWidth / 500;
        const sy = s0.naturalHeight / 150;
        for (let y = 70; y < 124; y += 4) {
          const dx = round(sin(tt * 2.1 + y * 0.52) * 0.95);
          if (dx) this.ctx.drawImage(s0, 176 * sx, y * sy, 212 * sx, 4 * sy, 176 + dx, y, 212, 4);
        }
      }
      this.g.save(); this.g.beginPath(); this.g.rect(168, 54, 230, 28); this.g.clip();
      this.mistBand(56, 22, 6, 5, 'rgba(146,216,214,0.13)', 42, 96, 3, tt);
      this.g.restore();
      const bob = round(sin(tt * 1.55) * 0.9);
      if (boat?.naturalWidth) { this.g.imageSmoothingEnabled = false; this.g.drawImage(boat, 178, 76 + bob); }
      for (const [lx, ly, r, sd] of [[191, 95 + bob, 13, 2.4], [260, 96 + bob, 12, 4.1], [111, 86, 16, 1]]) {
        this.glow(lx, ly, r + sin(tt * 5.2 + sd) * 1.8, '#ff9a3c', 0.34 + sin(tt * 5.8 + sd) * 0.07);
        this.flameTongue(lx, ly + 1, 2, '#ff7a24', '#ffd25a', '#fffbe0', sd, tt);
      }
      for (let k = 0; k < 6; k++) {
        const y = 114 + k * 1.7; const w = 5 + sin(tt * 3.6 + k) * 3;
        this.rect('#ffcf6e55', 191 - w / 2 + sin(tt * 2.8 + k) * 1.5, y, w, 1);
        this.rect('#ffcf6e44', 260 - w / 2 + cos(tt * 2.7 + k) * 1.5, y, w * 0.8, 1);
      }
      for (let i = 0; i < 16; i++) {
        const p = (tt * (0.10 + (i % 4) * 0.022) + i * 0.173) % 1;
        this.rect(i % 3 ? '#fff6ea' : '#ffd8de', (i * 37 + p * 135 + sin(tt * 1.8 + i) * 8) % 500, 6 + p * 134, 2, 1);
      }
    } else if (id === 1) {
      for (const [lx, ly, sd] of [[223, 52, 1.2], [391, 61, 3.7]]) {
        this.glow(lx, ly, 16 + sin(tt * 6.2 + sd) * 2.4, '#32f5e6', 0.42);
        this.flameTongue(lx, ly + 2, 3, '#18b8b8', '#5cfcf0', '#e8ffff', sd, tt);
      }
      for (const [lx, ly, r, sd] of [[123, 56, 16, 1], [206, 74, 11, 2], [287, 83, 9, 4], [358, 99, 11, 7]]) {
        this.glow(lx, ly, r + sin(tt * 4.5 + sd) * 1.6, '#ff5a2b', 0.28);
      }
      for (let i = 0; i < 20; i++) {
        const p = (tt * (0.13 + (i % 5) * 0.02) + i * 0.217) % 1;
        this.rect(i % 4 ? '#f0dca8cc' : '#ddb66ecc', (520 - ((i * 51 + p * 180) % 540)) + sin(tt * 3.1 + i) * 5, 4 + p * 136, 2, 2);
      }
    } else if (id === 2) {
      this.g.save(); this.g.beginPath(); this.g.rect(182, 58, 204, 68); this.g.clip();
      this.mistBand(64, 56, 9, 7, 'rgba(148,186,204,0.16)', 48, 116, 4, tt);
      this.g.restore();
      for (const [cx, cy, w, sd] of [[150, 62, 16, 1], [162, 95, 10, 2.3], [408, 66, 10, 5.1], [402, 96, 10, 6.4]]) {
        const pulse = 0.42 + sin(tt * 2.6 + sd) * 0.24;
        this.glow(cx, cy, 10 + pulse * 6, '#3df59a', pulse * 0.48);
        this.rect('#9effc8aa', cx - w / 3, cy, round(w * 0.66), 1);
      }
    } else if (id === 3) {
      this.glow(251, 42, 56, '#174556', 0.16 + sin(tt * 1.8) * 0.08);
      for (let k = 0; k < 20; k++) {
        const u = (tt * 0.26 + k / 20) % 1;
        this.g.fillStyle = `rgba(195,226,228,${(sin(u * PI) * 0.36).toFixed(2)})`;
        this.g.fillRect(round(251 + sin(u * 8 - tt * 2.2) * (1.8 + u * 7) + u * 8), round(106 - u * 68), 2 + round(u * 2), 2);
      }
      for (const [lx, ly, sd] of [[201, 100, 1], [308, 100, 2.7]]) {
        this.glow(lx, ly, 14 + sin(tt * 5.6 + sd) * 2, '#ff9b38', 0.38);
        this.flameTongue(lx, ly + 1, 2, '#ff7722', '#ffd866', '#fffbe6', sd, tt);
      }
    } else if (id === 4) {
      const beat = 0.5 + 0.5 * sin(tt * 2.6);
      this.glow(319, 25, 36 + beat * 6, '#ff282e', 0.26 + beat * 0.12);
      this.glow(277, 101, 18 + beat * 8, '#ff2432', 0.36 + beat * 0.24);
      this.mistBand(108, 18, -8, 5, 'rgba(176,34,62,0.14)', 48, 116, 3, tt);
    } else if (id === 5) {
      this.mistBand(88, 32, 8, 7, 'rgba(196,238,255,0.16)', 52, 124, 4, tt);
      for (const [wx, yTop, yBot, w] of [[215, 42, 102, 4], [252, 48, 96, 3], [286, 38, 94, 3], [302, 36, 96, 4], [326, 2, 52, 5]]) {
        const span = yBot - yTop;
        for (let k = 0; k < 7; k++) {
          const u = (tt * (0.72 + (k % 3) * 0.16) + k / 7) % 1;
          this.rect(k % 2 ? '#e0ffffcc' : '#82f0ffaa', wx + (k % w) - floor(w / 2), yBot - u * span, 1, 3);
        }
      }
      this.glow(295, 32, 20 + sin(tt * 2.4) * 2.5, '#ffe38a', 0.28);
    } else if (id === 6) {
      const stars = [[332, 16], [344, 24], [355, 34], [366, 28], [377, 17], [390, 14], [402, 22]];
      stars.forEach(([sx, sy], i) => {
        const lit = 0.35 + 0.65 * max(0, sin(tt * 3.4 - i * 0.7));
        this.glow(sx, sy, 5 + lit * 4, '#ffe696', lit * 0.58);
        if (lit > 0.76) this.sparkle(sx, sy, 2, '#fffbe0');
      });
      if (this.endless) {
        for (let k = 0; k < 2; k++) {
          const u = (tt * 0.4 + k * 0.5) % 1;
          if (u < 0.34) {
            const p = u / 0.34;
            const sx = 460 - p * 260 - k * 90;
            const sy = 4 + p * 56;
            this.line(k ? '#ffe28a88' : '#df9cff88', sx, sy, sx + 20, sy - 5, 2);
            this.rect('#ffffff', sx, sy, 2, 2);
          }
        }
      }
    } else {
      this.mistBand(104, 22, 10, 8, 'rgba(196,42,68,0.18)', 48, 124, 4, tt);
      for (const [fx, fy, h, sd] of [[112, 70, 3, 1], [388, 70, 3, 2], [199, 86, 5, 3], [302, 86, 5, 4], [250, 49, 5, 6]]) {
        this.glow(fx, fy - 1, 11 + sin(tt * 6.2 + sd) * 2, '#30f291', 0.34);
        this.flameTongue(fx, fy + 1, h, '#149e66', '#47ffa8', '#e4fff0', sd, tt);
      }
    }
  }

  private drawProc(now: number): void {
    if (!this.proc) return;
    const { at, duration, col } = this.proc;
    const p = clamp01((now - at) / duration);
    const end = clamp01((1 - p) * 7);
    const k = clamp01((p - 0.075) * 4.5);
    const r = (1 - (1 - k) ** 3) * 51;
    this.g.save();
    this.g.globalAlpha = k * end;
    this.rect('#060d2080', 0, 0, 500, 150);
    this.glow(200, 84, 92, col, 0.49 * k * end);
    this.ring(200, 84, r + 5, col + 'cc');
    this.seal(200, 84, r, p * 1.2, col);
    this.seal(200, 84, r * 0.72, -p * 0.83, '#ffe29d');
    for (let j = 0; j < 28; j++) {
      const a = j * 2.399;
      const rad = r + (17 + (j % 5) * 9) * p;
      const dx = cos(a);
      const dy = sin(a);
      const len = 2 + 10 * (1 - p) ** 3;
      this.line(j % 2 ? col : '#fff0b5', 200 + dx * rad, 84 + dy * rad, 200 + dx * (rad + len), 84 + dy * (rad + len), j % 3 ? 1 : 2);
    }
    this.g.restore();
  }

  private drawStill(now: number): void {
    if (!this.still) return;
    if (this.characterId === 'xuanfu') {
      this.drawTalismanStill(now);
      return;
    }
    this.drawSwordStill(now);
  }

  /** 玄符道专属 4/5/6 档太虚止时演出（保留三档时停星盘/翡翠/紫金氛围，将飞剑全面升级为悬停灵符、九宫符阵与五行敕令！） */
  private drawTalismanStill(now: number): void {
    if (!this.still) return;
    const tier = this.still.tier || 4;
    const v = clamp01((now - this.still.start) / this.still.duration);
    const p = clamp01(v * 2.6);
    const q = 1 - (1 - p) ** 4;
    const x = 250;
    const y = 86;
    const tt = now / 1000;
    this.g.save();

    if (tier === 4) {
      // 4 档 · 太虚镇符：蓝金太虚星盘 + 10 张定格燃烧悬停的青金镇符
      this.rect('#021937b4', 0, 0, 500, 150);
      this.glow(x, y, 134, '#076389', 0.68);
      const color = '#91f5ef'; const gold = '#ffdd84'; const r = 53 * q;
      this.ring(x, y, r + 7, color); this.ring(x, y, r, '#fff7bf'); this.ring(x, y, r * 0.69, '#84eef999');
      this.seal(x, y, r * 0.84, -q * PI / 2, '#5caada');
      for (let j = 0; j < 60; j += 5) {
        const a = (tau * j) / 60 - PI * 0.5;
        this.line(gold, x + r * cos(a), y + r * sin(a), x + (r - 7) * cos(a), y + (r - 7) * sin(a), 2);
        this.sparkle(x + (r + 6) * cos(a), y + (r + 6) * sin(a), 2, gold);
      }
      this.line(color, x, y, x + cos(q * PI * 2 - PI / 2) * 43 * q, y + sin(q * PI * 2 - PI / 2) * 43 * q, 2);
      this.line(gold, x, y, x + cos(q * 0.48 + 0.23) * 30 * q, y + sin(q * 0.48 + 0.23) * 30 * q, 2);
      this.oval('#ffc353', x, y, 5); this.oval('#fffce0', x, y, 3);
      for (let i = 0; i < 10; i++) {
        const left = i < 5; const j = i % 5;
        const dx = (left ? -1 : 1) * (88 + abs(j - 2) * 14 + (1 - q) * 90);
        const dy = (j - 2) * 20;
        this.line('#66dcea44', x, y, x + dx, y + dy, 1);
        this.talisman(x + dx, y + dy, Math.atan2(-dy, -dx), 1.05, '#ffe588', '#d43628', color, 18 * (1 - q), true, tt);
      }
      if (v > 0.82) {
        const n = (v - 0.82) / 0.18;
        this.glow(x, y, 138, '#59eaff', 0.98 * n);
        this.line('#a2f9ff', x - 240 * n, y, x + 240 * n, y, round(4 * n) + 1);
      }
    } else if (tier === 5) {
      // 5 档 · 九宫封魔阵：翡翠鎏金时停 + 9 张竖立环阵巨符（九宫方位）
      this.rect('#061918cc', 0, 0, 500, 150);
      this.glow(x, y, 162, '#d48a24', 0.55); this.glow(x, y, 98, '#38e8a8', 0.5);
      const gold = '#ffe074'; const jade = '#7affc9'; const r = 58 * q;
      this.ring(x, y, r + 11, gold); this.ring(x, y, r + 7, jade); this.ring(x, y, r, '#fff8c9');
      this.seal(x, y, r * 0.92, q * PI * 0.7, gold); this.seal(x, y, r * 0.62, -q * PI * 1.1, jade);
      for (let i = 0; i < 9; i++) {
        const a = (tau * i) / 9 - PI / 2 + v * 0.4;
        const rad = 108 + (1 - q) * 78;
        const sx = x + cos(a) * rad * 1.58;
        const sy = y + sin(a) * rad * 0.56;
        this.line(jade + '55', x, y, sx, sy, 1);
        this.talisman(sx, sy, PI / 2, 1.2, i % 2 ? '#ffe480' : '#a6ffdf', i % 2 ? '#c42e22' : '#186b54', i % 2 ? gold : jade, 0, true, tt);
      }
    } else {
      // 6 档 · 万符归墟：紫金黑幕时停 + 中心镇魔「敕」印雏形 + 内圈五行五色神符 + 外圈 12 道紫金神符
      this.rect('#0b0419e0', 0, 0, 500, 150);
      this.glow(x, y, 168, '#a62eff', 0.56); this.glow(x, y, 112, '#ffbf47', 0.5);
      const violet = '#f3a2ff'; const gold = '#ffe074'; const cyan = '#8ff8ff'; const r = 52 * q;
      this.ring(x, y, r + 11, violet); this.ring(x, y, r + 7, gold); this.ring(x, y, r + 2, cyan);
      this.seal(x, y, r * 0.96, q * PI, violet); this.seal(x, y, r * 0.7, -q * PI * 1.3, gold);
      if (v > 0.16) {
        this.bolt(x, y, x - 180 * q, y - 40 * q, violet, v * 16, 2);
        this.bolt(x, y, x + 184 * q, y - 36 * q, cyan, v * 16 + 2, 2);
      }
      // 内圈五行五色符（安全避开顶部横幅与血条）
      const elemCols = ['#ffda56', '#62efad', '#6ecbff', '#ff7766', '#d6a1ff'];
      for (let i = 0; i < 5; i++) {
        const a = (tau * i) / 5 + v * 1.1;
        const sx = x + cos(a) * (88 + (1 - q) * 55);
        const sy = y + sin(a) * (32 + (1 - q) * 14);
        this.talisman(sx, sy, Math.atan2(y - sy, x - sx), 1.2, elemCols[i], '#2b0b18', elemCols[i], 20 * (1 - q), true, tt);
      }
      // 外圈 12 紫金神符
      for (let i = 0; i < 12; i++) {
        const a = (tau * i) / 12 - v * 0.55;
        const sx = x + cos(a) * (174 + (1 - q) * 70);
        const sy = y + sin(a) * (46 + (1 - q) * 16);
        const col = i % 3 === 0 ? gold : i % 3 === 1 ? violet : cyan;
        this.talisman(sx, sy, Math.atan2(y - sy, x - sx), 1.0, '#ffe58f', '#b52236', col, 24 * (1 - q), true, tt);
      }
      if (v > 0.25) {
        this.edictStamp(x, y, 16 * q, 24 * q, min(0.95, (v - 0.25) * 2), tt);
      }
      if (v > 0.74) {
        const n = (v - 0.74) / 0.26;
        this.poly('#f29eff88', 0, y - 14 * n, 500, y - 4 * n, 500, y + 14 * n, 0, y + 4 * n);
        this.line('#ffffff', 0, y - 2, 500, y + 2, round(4 * n) + 1);
      }
    }
    this.g.restore();
  }

  private drawSwordStill(now: number): void {
    if (!this.still) return;
    const tier = this.still.tier || 4;
    const v = clamp01((now - this.still.start) / this.still.duration);
    const p = clamp01(v * 2.6);
    const q = 1 - (1 - p) ** 4;
    const x = 250;
    const y = 80;
    this.g.save();
    if (tier === 4) {
      this.rect('#021937b2', 0, 0, 500, 150);
      this.glow(x, y, 130, '#076389', 0.67);
      const color = '#91f5ef'; const gold = '#ffdd84'; const r = 53 * q;
      this.ring(x, y, r + 7, color); this.ring(x, y, r, '#fff7bf'); this.ring(x, y, r * 0.69, '#84eef999');
      this.seal(x, y, r * 0.83, -q * PI / 2, '#5caada');
      for (let j = 0; j < 60; j += 5) {
        const a = (tau * j) / 60 - PI * 0.5;
        this.line(gold, x + r * cos(a), y + r * sin(a), x + (r - 7) * cos(a), y + (r - 7) * sin(a), 2);
        this.sparkle(x + (r + 6) * cos(a), y + (r + 6) * sin(a), 2, gold);
      }
      this.line(color, x, y, x + cos(q * PI * 2 - PI / 2) * 43 * q, y + sin(q * PI * 2 - PI / 2) * 43 * q, 2);
      this.line(gold, x, y, x + cos(q * 0.48 + 0.23) * 30 * q, y + sin(q * 0.48 + 0.23) * 30 * q, 2);
      this.oval('#ffc353', x, y, 5); this.oval('#fffce0', x, y, 3);
      for (let i = 0; i < 8; i++) {
        const left = i < 4; const j = i % 4;
        const dx = (left ? -1 : 1) * (90 + abs(j - 1.5) * 10 + (1 - q) * 90);
        const dy = (j - 1.5) * 23;
        this.sword(x + dx, y + dy, Math.atan2(-dy, -dx), 33 + j * 2, color, 27 * (1 - q));
      }
      if (v > 0.82) {
        const n = (v - 0.82) / 0.18;
        this.glow(x, y, 135, '#59eaff', 0.98 * n);
        this.line('#a2f9ff', x - 240 * n, y, x + 240 * n, y, round(4 * n) + 1);
      }
    } else if (tier === 5) {
      this.rect('#061918c8', 0, 0, 500, 150);
      this.glow(x, y, 158, '#d48a24', 0.55); this.glow(x, y, 95, '#38e8a8', 0.48);
      const gold = '#ffe074'; const jade = '#7affc9'; const r = 58 * q;
      this.ring(x, y, r + 11, gold); this.ring(x, y, r + 7, jade); this.ring(x, y, r, '#fff8c9');
      this.seal(x, y, r * 0.92, q * PI * 0.7, gold); this.seal(x, y, r * 0.62, -q * PI * 1.1, jade);
      for (let i = 0; i < 12; i++) {
        const a = (tau * i) / 12 - PI / 2 + v * 0.35;
        const rad = 112 + (1 - q) * 75;
        const sx = x + cos(a) * rad * 1.55; const sy = y + sin(a) * rad * 0.58;
        this.sword(sx, sy, Math.atan2(y - sy, x - sx), 36 + (i % 3) * 4, i % 2 ? gold : jade, 30 * (1 - q));
      }
    } else {
      this.rect('#0b0419dc', 0, 0, 500, 150);
      this.glow(x, y, 185, '#a62eff', 0.6); this.glow(x, y, 120, '#ffbf47', 0.52);
      const violet = '#f3a2ff'; const gold = '#ffe074'; const cyan = '#8ff8ff'; const r = 62 * q;
      this.ring(x, y, r + 14, violet); this.ring(x, y, r + 9, gold); this.ring(x, y, r + 3, cyan);
      this.seal(x, y, r * 0.98, q * PI, violet); this.seal(x, y, r * 0.72, -q * PI * 1.3, gold);
      if (v > 0.18) {
        this.bolt(x, y, x - 180 * q, y - 58 * q, violet, v * 16, 2);
        this.bolt(x, y, x + 185 * q, y - 52 * q, cyan, v * 16 + 2, 2);
      }
      for (let i = 0; i < 16; i++) {
        const inner = i % 2 === 0;
        const a = (tau * i) / 16 + (inner ? v * 0.65 : -v * 0.45);
        const sx = x + cos(a) * ((inner ? 115 : 178) + (1 - q) * 70);
        const sy = y + sin(a) * ((inner ? 46 : 66) + (1 - q) * 25);
        this.sword(sx, sy, Math.atan2(y - sy, x - sx), inner ? 34 : 44, i % 3 === 0 ? gold : i % 3 === 1 ? violet : cyan, 34 * (1 - q));
      }
      if (v > 0.74) {
        const n = (v - 0.74) / 0.26;
        this.poly('#f29eff88', 0, y - 14 * n, 500, y - 4 * n, 500, y + 14 * n, 0, y + 4 * n);
        this.line('#ffffff', 0, y - 2, 500, y + 2, round(4 * n) + 1);
      }
    }
    this.g.restore();
  }

  private drawSpell(tier: number, u: number, t: number): void {
    if (this.characterId === 'xuanfu') {
      this.drawTalismanSpell(tier, u, t);
      return;
    }
    this.drawSwordSpell(tier, u, t);
  }

  /** 玄符道全新 7 档专属「符箓道法」像素技能特效（0 灵符破煞 → 6 万符归墟） */
  private drawTalismanSpell(tier: number, u: number, t: number): void {
    if (u < 0 || u > 0.9) return;
    const c = CAST_PALETTE[tier] || CAST_PALETTE[0];
    const f = clamp01(u / 0.19);
    const p = clamp01((u - 0.16) / 0.315);
    const q = clamp01((u - 0.45) / 0.43);

    // 0 档 · 灵符破煞：3 张旋转朱砂金符弧线疾射 + 贴脸八卦金爆
    if (tier === 0) {
      if (u > 0.15 && u < 0.56) {
        const sp = clamp01((u - 0.15) / 0.34);
        for (let i = 0; i < 3; i++) {
          const lp = clamp01((sp - i * 0.08) / 0.84);
          if (lp <= 0) continue;
          const x = 132 + lp * 272;
          const arcY = (i - 1) * 20 * sin(lp * PI) + sin(lp * 10 + i * 2) * 3;
          const y = 84 + arcY;
          this.glow(x, y, 16, '#ffd45b', 0.65);
          this.talisman(x, y, sin(lp * 12 + i) * 0.35, 1.0, '#ffe078', '#d43326', '#ffad32', 22 * lp, true, t);
        }
      }
      if (u > 0.45) {
        this.burst(402, 88, q, '#ffb734');
        if (q < 0.72) {
          this.g.save();
          this.g.globalAlpha = 1 - q;
          this.seal(402, 88, 22 + q * 34, t * 3, '#ffe482');
          this.ring(402, 88, 16 + q * 36, '#ff6b3d', 44, 0.85);
          // 炸散的燃烧符灰
          for (let i = 0; i < 10; i++) {
            const a = i * 0.63 + 0.2;
            const d = 14 + q * 44;
            this.rect(i % 2 ? '#ffe078' : '#e0422c', 402 + cos(a) * d, 88 + sin(a) * d * 0.7, 3, 2);
          }
          this.g.restore();
        }
      }
      return;
    }

    // 1 档 · 三清符阵：身前展开青金八卦阵 + 5 张青金灵符扇形齐射 + 三重太清涟漪
    if (tier === 1) {
      if (u < 0.54) {
        this.glow(146, 84, 34 * f, '#5cf3c6', 0.55 * (1 - p * 0.5));
        this.seal(146, 84, 24 * f, t * 4, '#5cf3c6');
        for (let i = 0; i < 5; i++) {
          const j = i - 2;
          const k = p ** 1.65;
          const x = 136 + 22 * f + 246 * k;
          const y = 84 + j * 16 * (1 - k * 0.85) * f + sin(p * PI) * j * 6;
          const ang = Math.atan2(86 - y, max(24, 404 - x));
          this.talisman(x, y, ang, 1.05, '#a8ffe0', '#16755d', '#5cf3c6', 28 * p, true, t);
        }
      }
      if (u > 0.445) {
        this.burst(403, 86, q, '#5cf3c6');
        this.g.save();
        this.g.globalAlpha = 1 - q;
        this.ring(403, 86, 18 + q * 54, '#5cf3c6', 56, 0.82);
        this.ring(403, 86, 10 + q * 38, '#ffe690', 48, 0.82);
        this.seal(403, 86, 26 + q * 36, -t * 2.5, '#7affd4');
        this.g.restore();
      }
      return;
    }

    // 2 档 · 离火焚符：7 张赤金火符连成流火链掠地疾驰 + 拔地而起的离火符柱墙
    if (tier === 2) {
      if (u < 0.54) {
        for (let i = 0; i < 7; i++) {
          const lp = clamp01((p - i * 0.05) / 0.72);
          if (lp <= 0) continue;
          const x = 132 + lp * 274;
          const y = 92 + sin(lp * 14 + i * 1.4) * (18 * (1 - lp * 0.5)) - (i % 2) * 10;
          this.glow(x, y, 22, '#ff6a26', 0.55);
          this.talisman(x, y, sin(lp * 10 + i) * 0.25, 1.1, '#ffcf5c', '#c92318', '#ff6a26', 34 * lp, true, t);
        }
        // 流火火星链
        for (let i = 0; i < 110; i++) {
          const a = (i * 0.37 + u * 2.2) % 1;
          this.rect(i % 3 ? '#ff6326' : '#ffef79', 150 + p * 248 - a * 92, 88 + sin(a * 16 + i * 2) * a * 38, 2 + (i % 3), 2);
        }
      }
      if (u > 0.445) {
        this.burst(403, 88, q, '#ff7733');
        this.g.save();
        this.g.globalAlpha = 1 - q;
        for (let i = 0; i < 20; i++) {
          const x = 330 + i * 7.5;
          const h = max(4, (74 + 22 * sin(i * 2.1 + u * 44)) * sin((PI * i) / 20));
          this.poly('#ff5c22cc', x, 130, x + 11, 130, x + sin(i * 3) * 14 + 6, round(130 - h));
          this.poly('#ffe68a', x + 2, 129, x + 8, 129, x + 5, round(128 - h * 0.6));
        }
        this.ring(403, 131, 28 + 92 * q, '#ff823d', 84, 0.16);
        this.seal(403, 88, 32 + q * 40, t * 2, '#ffd06b');
        this.g.restore();
      }
      return;
    }

    // 3 档 · 五雷天心符：高空悬停紫金敕令雷符（安全位于血条下方）+ 4 卫星雷符 + 五道像素天雷轰顶齐劈
    if (tier === 3) {
      const skyX = 403;
      const skyY = 40;
      if (u < 0.72) {
        const appear = clamp01(u / 0.24);
        const fade = u > 0.55 ? clamp01(1 - (u - 0.55) / 0.17) : 1;
        this.g.save();
        this.g.globalAlpha = appear * fade;
        this.glow(skyX, skyY, 44, '#b86bff', 0.65);
        this.ring(skyX, skyY, 24 + sin(t * 16) * 2.5, '#d79eff', 48, 0.36);
        // 中心主敕令雷符 + 四角卫星雷符
        this.edictStamp(skyX, skyY, 9, 13, 0.96, t);
        for (let i = 0; i < 4; i++) {
          const a = t * 5 + (i * tau) / 4;
          this.talisman(skyX + cos(a) * 32, skyY + sin(a) * 9, PI / 2, 0.78, '#ffe794', '#7020b8', '#d79eff', 0, false, t);
        }
        // 道士发射引雷金符连线至天心雷符
        if (u < 0.48) {
          const rx = 136 + p * 265;
          const ry = 84 - p * 44;
          this.talisman(rx, ry, -0.2, 1.1, '#ffe696', '#6b1eb5', '#c98cff', 30 * p, true, t);
          this.bolt(145, 80, skyX, skyY, '#d79eff', t * 22, 2);
        }
        this.g.restore();
      }
      if (u > 0.445) {
        this.burst(403, 92, q, '#c98cff');
        this.g.save();
        this.g.globalAlpha = 1 - q;
        // 五道天雷同时从高空雷符劈落
        const xs = [366, 384, 403, 422, 440];
        xs.forEach((tx, idx) => {
          this.bolt(skyX + (idx - 2) * 10, skyY + 4, tx, 130, idx === 2 ? '#e6b8ff' : '#a864ff', t * 28 + idx * 5, idx === 2 ? 4 : 2);
        });
        this.ring(403, 130, 26 + 96 * q, '#d79eff', 72, 0.16);
        this.seal(403, 92, 34 + q * 44, -t * 3, '#e6bdff');
        this.g.restore();
      }
      return;
    }

    // 4 / 5 / 6 档（必杀 / 超必杀，接在三档太虚止时之后释放！）
    if (u < 0.58) {
      this.rect(tier === 6 ? '#14042a7c' : tier === 5 ? '#0a21186a' : '#072e5568', 0, 0, 500, 150);
    }

    if (tier === 4) {
      // 4 档 · 太虚镇符：去掉重复星圆，改为「双弧太极星轨飞符 + 贴身十字星芒锁魂」
      if (u < 0.54) {
        // 两条优雅的苍蓝星轨拖带
        for (let k = 0; k < 44; k++) {
          const s = k / 44;
          const sx = 128 + s * 270 * clamp01(p * 1.35);
          const sy1 = 84 - sin(s * PI) * 30;
          const sy2 = 84 + sin(s * PI) * 26;
          this.rect(k % 2 ? '#80edff88' : '#ffe69066', sx, sy1, 3, 1);
          this.rect(k % 2 ? '#66dcea88' : '#ffffff66', sx, sy2, 3, 1);
        }
        for (let i = 0; i < 10; i++) {
          const upper = i % 2 === 0;
          const lane = floor(i / 2);
          const lp = clamp01((p - lane * 0.045) / 0.78);
          if (lp <= 0) continue;
          const x = 124 + lp * 280;
          const arc = sin(lp * PI) * (upper ? -32 : 28) + (lane - 2) * 4 * (1 - lp);
          const y = 84 + arc;
          const dy = cos(lp * PI) * (upper ? -32 : 28) * PI;
          const ang = Math.atan2(dy, 280);
          this.talisman(x, y, ang, 1.1, upper ? '#b8fbff' : '#ffe588', upper ? '#136b8c' : '#c43226', '#80edff', 32 * lp + 10, true, t);
        }
      }
      if (u > 0.445) {
        this.burst(403, 87, q, '#80edff');
        this.g.save();
        this.g.globalAlpha = 1 - q;
        // 锐利纵横十字星芒锁魂斩
        const spanX = 56 + q * 48;
        const spanY = 38 + q * 24;
        this.line('#80edff', 403 - spanX, 87, 403 + spanX, 87, 5);
        this.line('#ffffff', 403 - spanX * 0.88, 87, 403 + spanX * 0.88, 87, 2);
        this.line('#ffe68a', 403, 87 - spanY, 403, 87 + spanY, 4);
        this.line('#ffffff', 403, 87 - spanY * 0.85, 403, 87 + spanY * 0.85, 2);
        this.ring(403, 130, 24 + 78 * q, '#80edff', 64, 0.16);
        for (let j = 0; j < 18; j++) {
          const a = j * 2.4;
          const d = (22 + (j % 6) * 16) * sqrt(q);
          this.talisman(403 + d * cos(a), 87 + d * sin(a) * 0.68, a, 0.68, '#ffe68a', '#16748f', '#80edff', 0, false, t);
        }
        this.g.restore();
      }
      return;
    }

    if (tier === 5) {
      // 5 档 · 九宫封魔阵：去掉重复星圆，改为「地面透视九宫阵 + 9 张巨符高空列阵 + 垂直砸地九道篆文巨柱」
      if (u < 0.56) {
        // 妖魔脚下提前亮起透视地面九宫阵网格
        this.g.save();
        this.g.globalAlpha = clamp01(u * 2.4);
        this.ring(403, 130, 76, '#3ee6a8aa', 64, 0.15);
        this.ring(403, 130, 50, '#ffe074aa', 48, 0.15);
        for (let g = -1; g <= 1; g += 2) {
          this.line('#7affc966', 345, 130 + g * 5, 461, 130 + g * 5, 1);
          this.line('#7affc966', 403 + g * 24, 121, 403 + g * 24, 139, 1);
        }
        this.g.restore();
        // 9 张巨符从道士指尖跃上妖魔高空呈九宫列阵
        for (let i = 0; i < 9; i++) {
          const tx = 331 + i * 18;
          const k = clamp01((p - (i % 3) * 0.045) / 0.72);
          const x = 128 + (tx - 128) * (k ** 1.25);
          const y = 78 - sin(k * PI) * 34 - (1 - k) * 4;
          const targetY = 38 + (i % 2) * 5;
          const fy = k > 0.72 ? targetY + (y - targetY) * (1 - (k - 0.72) / 0.28) : y;
          this.talisman(x, fy, k > 0.68 ? PI / 2 : -0.28, 1.12, i % 2 ? '#ffe47d' : '#a8ffe2', '#176652', '#7affc9', 24 * k, true, t);
        }
      }
      if (u > 0.445) {
        this.burst(403, 87, q, '#7affc9');
        this.g.save();
        this.g.globalAlpha = 1 - q * 0.92;
        // 九道巨型篆文符柱轰然砸落封锁妖魔四周（顶部避开血条）
        for (let i = 0; i < 9; i++) {
          const px = 331 + i * 18;
          const drop = clamp01(q * 3.5 - abs(i - 4) * 0.12);
          const topY = round(34 + (1 - drop) * 38);
          if (drop > 0.05) {
            this.talismanPillar(px, topY, 132, i === 4 ? 9 : 6, i % 2 ? '#ffd95e' : '#3ee6a8', i % 2 ? '#fff4b5' : '#b8ffe8', t);
          }
        }
        // 中央翡翠鎏金天柱爆发
        const beamW = round((1 - q) * 38);
        if (beamW > 1) {
          this.rect('#ffe07477', 403 - beamW / 2, 30, beamW, 104);
          this.rect('#ffffffbb', 403 - beamW / 4, 30, max(2, beamW / 2), 104);
        }
        this.ring(403, 131, 34 + 106 * q, '#7affc9', 88, 0.16);
        this.g.restore();
      }
      return;
    }

    // 6 档 · 万符归墟（超必杀）：去掉重复星圆与斜白线，改为「紫金天门横裂 + 五行万符奔涌洪流 + 遮天「敕」字神印镇压」
    const elemCols = ['#ffda56', '#62efad', '#6ecbff', '#ff7766', '#d6a1ff'];
    if (u < 0.54) {
      // 妖魔上空撕开紫金天门横裂隙
      const riftW = round(78 * clamp01(u * 2.6));
      if (riftW > 2) {
        this.glow(403, 38, riftW * 0.9, '#b84aff', 0.65);
        this.poly('#f29effaa', 403 - riftW, 38, 403, 33, 403 + riftW, 38, 403, 43);
        this.line('#ffffff', 403 - riftW * 0.85, 38, 403 + riftW * 0.85, 38, 2);
      }
      // 18 道五行+紫金神符呈宽幅扇面洪流奔涌扑向妖魔
      for (let i = 0; i < 18; i++) {
        const j = i - 8.5;
        const k = p ** 1.55;
        const x = 122 + 24 * f + 260 * k - abs(j) * 3.5 * (1 - k);
        const y = 84 + j * 5.8 * (1 - k * 0.72) * f + sin(p * 10 + i * 1.3) * 5 * (1 - k);
        const ang = Math.atan2(86 - y, max(24, 404 - x));
        const col = elemCols[i % 5];
        this.talisman(x, y, ang, i % 3 === 0 ? 1.22 : 0.98, col, '#2b0818', i % 2 ? '#f7a3ff' : '#ffe074', 42 * p + 12, true, t);
      }
      // 巨型「敕」字镇魔神印自天门裂隙压下
      const stampY = 38 + (p ** 1.9) * 50;
      this.edictStamp(403, stampY, 20, 27, clamp01(p * 1.5), t);
    }
    if (u > 0.445) {
      const y = 88;
      this.burst(403, y, q, '#f7a3ff');
      this.g.save();
      const fade = 1 - q;
      this.g.globalAlpha = fade;
      // 紫金天门光柱 + 双色天雷 + 地面五行涟漪 + 外圈飞散五行符
      const beamW = round(fade * 48);
      if (beamW > 1) {
        this.rect('#f09bff66', 403 - beamW / 2, 32, beamW, 102);
        this.rect('#ffffffbb', 403 - beamW / 4, 32, max(2, beamW / 2), 102);
      }
      this.bolt(348, 32, 403, 128, '#ffe074', t * 30, 3);
      this.bolt(458, 32, 403, 128, '#8cf7ff', t * 30 + 5, 3);
      for (let i = 0; i < 5; i++) {
        this.ring(403, 130, 26 + q * (56 + i * 14), elemCols[i], 64, 0.16);
      }
      for (let j = 0; j < 14; j++) {
        const a = j * 2.4;
        const d = (36 + (j % 4) * 18) * sqrt(q + 0.14);
        this.talisman(403 + d * cos(a), y + d * sin(a) * 0.58, a, 0.72, elemCols[j % 5], '#240814', '#ffe074', 0, true, t);
      }
      // 最前景压轴渲染：清晰可读、安全避开血条的巨型「敕」字镇魔神印！
      this.edictStamp(403, y, 20 + q * 6, 27 + q * 7, min(1, fade * 1.45), t);
      this.g.restore();
    }
  }

  private drawSwordSpell(tier: number, u: number, t: number): void {
    if (u < 0 || u > 0.88) return;
    const c = CAST_PALETTE[tier] || CAST_PALETTE[0];
    const f = clamp01(u / 0.19);
    const p = clamp01((u - 0.16) / 0.315);
    const q = clamp01((u - 0.45) / 0.43);

    if (tier === 0) {
      if (u > 0.18 && u < 0.58) {
        const sp = clamp01((u - 0.18) / 0.34);
        const x = 148 + sp * 256;
        for (let j = 0; j < 5; j++) {
          for (let k = 0; k < 32; k++) {
            const a = sp * 8 + j * 1.25 - k * 0.05;
            this.rect(j % 2 ? '#ffad32' : '#fff4a0', x - k * 2, 81 + sin(a) * (4 + 8 * (1 - sp)) + k * 0.15, 3, 2);
          }
        }
        this.glow(x, 84, 34, '#ffe169', 0.85);
        this.path('#fffad5', 3, x - 54, 94, x + 10, 78, x - 7, 78);
      }
      if (u > 0.45) {
        this.burst(400, 91, q, '#ffb734');
        if (q < 0.68) {
          this.line('#f9a827', 355, 125, 444, 36, 7);
          this.line('#ffffda', 355, 125, 444, 36, 4);
          this.seal(400, 91, 29 + q * 31, t, '#fff59c');
        }
      }
      return;
    }

    if (tier >= 4 && u < 0.58) this.rect(tier === 6 ? '#14042a77' : tier === 5 ? '#0a211866' : '#072e5566', 0, 0, 500, 150);
    if (u < 0.53) {
      const n = [0, 3, 5, 7, 9, 12, 16][min(6, tier)];
      for (let i = 0; i < n; i++) {
        const j = i - (n - 1) / 2;
        const dist = (j / max(1, n - 1)) * 2;
        const k = p ** 1.75;
        const x = 106 + 48 * f + 252 * k - abs(dist) * (tier >= 5 ? 26 : 16) * (1 - k);
        const y = 84 + dist * (36 + tier * 3 + 9 * sin(PI * p)) * (1 - k) * f;
        const a = Math.atan2(86 - y, max(20, 404 - x));
        const sc = tier === 6 ? (i % 3 === 0 ? '#ffe074' : i % 3 === 1 ? '#f7a3ff' : '#8cf7ff') : tier === 5 ? (i % 2 ? '#ffe170' : '#76ffc6') : c;
        this.sword(x, y, a, round((j === 0 ? 42 + tier * 6 : 28 + tier * 2) * f + 1), sc, 24 + 65 * p);
        if (tier > 1) this.glow(x - 15, y, 24 + tier * 2, sc, 0.3);
      }
      if (tier === 2) {
        for (let i = 0; i < 125; i++) {
          const a = (i * 0.37 + u * 2) % 1;
          this.rect(i % 3 ? '#ff6326' : '#ffef79', 156 + p * 243 - a * 88, 84 + sin(a * 16 + i * 2) * a * 40, 2 + (i % 4), 2);
        }
      }
      if (tier === 3) {
        this.bolt(140 + p * 210, 16, 385 + sin(t * 30) * 18, 86, '#c98cff', t * 20, 2);
        for (let i = 0; i < 80; i++) {
          const a = (i * 0.41 + u * 2.4) % 1;
          this.rect(i % 2 ? '#d79eff' : '#fff5ff', 150 + p * 248 - a * 90, 82 + sin(a * 20 + i) * 36 * a, 2, 2);
        }
      }
      if (tier >= 4) {
        for (let j = 0; j < (tier >= 5 ? 4 : 3); j++) {
          const x = 152 + j * (tier >= 5 ? 62 : 74);
          this.ring(x, 82, 42 + tier * 2 + 8 * sin(t * 12 + j), tier === 6 ? '#f29eff' : tier === 5 ? '#76ffc6' : '#66dcea', 50, 0.98);
          this.seal(x, 82, 34 + tier * 2, t * (j % 2 ? 1 : -1) + j, c);
        }
      }
    }
    if (u > 0.445) {
      const y = 87;
      this.burst(403, y, q, c);
      this.g.save();
      this.g.globalAlpha = 1 - q;
      if (tier === 3) {
        this.bolt(403, 0, 403, 130, '#d093ff', t * 26, 4);
        this.bolt(378, 0, 403, 95, '#9d66ff', t * 26 + 3, 2);
        this.bolt(428, 0, 403, 95, '#ffffff', t * 26 + 6, 2);
      }
      if (tier >= 2) {
        for (let i = 0; i < 17 + tier * 2; i++) {
          const x = 335 + i * 7;
          const h = max(2, (62 + tier * 5 + 23 * sin(i * 2 + u * 44)) * sin((PI * i) / (17 + tier * 2)));
          this.poly(c + 'c4', x, 129, x + 11, 129, x + sin(i * 3) * 17 + 9, round(129 - h));
          this.poly('#ffe68a', x + 2, 128, x + 7, 128, x + 5, round(127 - h * 0.57));
        }
        this.ring(403, 131, 32 + (86 + tier * 10) * q, c, 96, 0.145);
      }
      for (let j = 0; j < min(9, tier * 2 - 1); j++) {
        const a = 0.79 + j * 1.65;
        const dx = cos(a) * (69 + q * 52);
        const dy = sin(a) * (69 + q * 52);
        this.line(c, 403 - dx, y - dy, 403 + dx, y + dy, j === 0 ? 7 : 3);
        this.line('#fffee1', 403 - dx, y - dy, 403 + dx, y + dy, j === 0 ? 3 : 1);
      }
      if (tier >= 4) {
        const x = 403 + q * 22;
        this.poly(tier === 6 ? '#ffd8ff' : tier === 5 ? '#fff2b0' : '#c3ffff', 95, 118, x - 26, 84, 498, 68, x, 92);
        if (tier >= 5) {
          const beamW = round((1 - q) * (tier === 6 ? 56 : 36));
          if (beamW > 1) {
            this.rect(tier === 6 ? '#f09bff88' : '#ffe07488', 403 - beamW / 2, 0, beamW, 134);
            this.rect('#ffffffcc', 403 - beamW / 4, 0, max(2, beamW / 2), 134);
          }
          if (tier === 6) {
            this.bolt(350, 0, 403, 128, '#ffe074', t * 30, 3);
            this.bolt(456, 0, 403, 128, '#8cf7ff', t * 30 + 5, 3);
            this.ring(403, y, 48 + q * 88, '#ffe074', 72, 0.55);
          }
        }
        for (let j = 0; j < 24 + tier * 4; j++) {
          const a = j * 2.4;
          const d = (20 + (j % 7) * 16) * sqrt(q);
          const sx = x + d * cos(a);
          const sy = y + d * sin(a) * 0.83;
          this.poly(j % 3 === 0 ? '#ffffff' : j % 2 ? c : '#ffe68a', sx, sy, sx + 4, sy, sx + 12 * cos(a), sy + 10 * sin(a));
        }
      }
      this.seal(403, y, 34 + q * (35 + tier * 4), t, c);
      this.g.restore();
    }
  }

  /** 1:1 复刻 v14.2 全部 10 只怪物各自专属反击视觉特效（含飞行弹道 + 10 种命中特效） */
  private drawCounterFx(id: number, u: number, t: number): void {
    const span = (s0: number, d: number) => clamp01((u - s0) / d);
    if (u > 0.82 && u < 1.2) {
      const q = span(0.82, 0.34);
      const x = 378 - 282 * q;
      if (id === 0) {
        // 刀魈：旋转血锈飞刀
        const y = 114 - sin(q * PI) * 24;
        const ang = -t * 28;
        this.glow(x, y, 22, '#ff7440', 0.7);
        this.g.save();
        this.g.translate(round(x), round(y));
        this.g.rotate(ang);
        this.poly('#c95838', -9, -3, 10, -4, 12, 2, -7, 4);
        this.poly('#ffe7ba', -8, -3, 9, -4, 9, -1, -8, -1);
        this.rect('#5e3824', -12, -1, 5, 3);
        this.g.restore();
        for (let k = 1; k <= 6; k++) this.rect(k % 2 ? '#ff9c54' : '#c94932', x + k * 8, y + sin(q * 18 + k) * 4, 3, 2);
      } else if (id === 1) {
        // 噬骨犬：三道交叉血红利爪扑袭
        const y = 104 - sin(q * PI) * 14;
        this.glow(x, y, 28, '#e62938', 0.75);
        for (let k = -1; k <= 1; k++) {
          const cy = y + k * 9;
          this.line('#8c101c', x - 18, cy - 5, x + 28, cy + 6, 4);
          this.line('#ff4d5a', x - 16, cy - 4, x + 24, cy + 5, 2);
          this.line('#ffd6cc', x - 12, cy - 3, x + 14, cy + 3, 1);
        }
      } else if (id === 2) {
        // 符枪骷：三道幽蓝符纸枪芒贯刺
        for (let k = 0; k < 3; k++) {
          const qq = clamp01((q - k * 0.09) / 0.82);
          if (qq <= 0) continue;
          const bx = 372 - 278 * qq;
          const by = 72 + k * 16;
          this.glow(bx, by, 20, '#76e6ff', 0.68);
          this.line('#6b48d6', bx - 14, by, bx + 44, by, 5);
          this.line('#8ff4ff', bx - 18, by, bx + 32, by, 2);
          this.rect('#ffeeb8', bx + 14, by - 4, 4, 8);
          this.rect('#d13b3b', bx + 15, by - 2, 2, 4);
        }
      } else if (id === 3) {
        // 怨轮尸：翻滚腐黄怨气弹 + 飞转木轮残影
        const y = 112 - abs(sin(q * PI * 2)) * 10;
        this.glow(x, y, 26, '#d8a43b', 0.72);
        this.ring(x, y, 13, '#8f6532', 24, 1, -t * 18);
        for (let k = 0; k < 6; k++) {
          const a = -t * 18 + (k * PI) / 3;
          this.line('#c9944a', x, y, x + cos(a) * 12, y + sin(a) * 12, 1);
        }
        for (let k = 0; k < 18; k++) {
          this.rect(k % 3 ? '#d6b252' : '#b83a2d', x + 12 + k * 5, y + sin(t * 14 + k * 0.7) * 8, 3, 3);
        }
      } else if (id === 4) {
        // 青面夜叉 (BOSS①)：碎山震棒地裂冲击波
        const gx = 368 - 274 * q;
        this.glow(gx, 126, 34, '#7be86e', 0.72);
        this.line('#6ee87c', gx, 132, 374, 132, 4);
        this.line('#fff1a6', gx, 131, 374, 131, 2);
        for (let i = 0; i < 9; i++) {
          const sx = gx + i * 14;
          if (sx > 378) continue;
          const h = max(3, (24 - i * 2) * sin(clamp01((378 - sx) / 40) * PI * 0.5));
          this.poly('#596957', sx - 4, 133, sx + 5, 133, sx + 1, 133 - h);
          this.poly('#a8ff8a', sx - 2, 132, sx + 2, 132, sx, 132 - h * 0.85);
        }
        for (let k = 0; k < 16; k++) {
          this.rect(k % 2 ? '#c6ff8c' : '#8a7e63', gx + cos(k * 2.1 + q * 9) * 16, 126 - abs(sin(k * 1.7 + q * 8)) * 26, 2, 2);
        }
      } else if (id === 5) {
        // 鸦骨煞：黑羽漫天箭雨
        for (let k = 0; k < 11; k++) {
          const qq = clamp01((q - k * 0.028) / 0.76);
          if (qq <= 0) continue;
          const fx = 382 - 290 * qq;
          const fy = 64 + (k % 5) * 13 + sin(qq * 6 + k) * 5;
          this.line('#121826', fx - 10, fy, fx + 12, fy - 2, 3);
          this.line('#7993bf', fx - 10, fy, fx + 4, fy - 1, 1);
          this.rect('#e8f0ff', fx - 11, fy, 2, 1);
        }
        this.glow(x, 90, 26, '#6882b8', 0.55);
      } else if (id === 6) {
        // 四臂鬼姬：六团螺旋幽火噬魂
        for (let k = 0; k < 6; k++) {
          const qq = clamp01((q - k * 0.045) / 0.78);
          if (qq <= 0) continue;
          const fx = 378 - 286 * qq;
          const fy = 86 + sin(qq * PI * 3 + k * 1.05) * (22 * (1 - qq * 0.5));
          const col = k % 2 ? '#69f5ff' : '#f28dff';
          this.glow(fx, fy, 15, col, 0.75);
          this.oval(col, fx, fy, 4, 3);
          this.oval('#ffffff', fx - 1, fy, 2, 2);
          this.rect(col, fx + 6, fy + sin(t * 16 + k) * 2, 3, 2);
        }
      } else if (id === 7) {
        // 玄甲鬼将：巨大弯月形居合血斩
        const y = 92;
        this.glow(x, y, 38, '#ff3842', 0.82);
        for (let a = -1.05; a <= 1.05; a += 0.11) {
          const cx = x - cos(a) * 22;
          const cy = y + sin(a) * 34;
          this.rect('#450912', cx + 4, cy, 7, 4);
          this.rect('#ff2a3c', cx, cy, 5, 3);
          this.rect('#fff0e8', cx - 2, cy, 2, 2);
        }
        for (let k = 0; k < 18; k++) this.rect(k % 2 ? '#ff4a56' : '#220a14', x + 10 + k * 5, y + sin(k * 1.3 + t * 14) * 22, 4, 2);
      } else if (id === 8) {
        // 腐腹灯魔：翻滚翠绿毒雾弹与腐液气泡
        for (let k = 0; k < 9; k++) {
          const qq = clamp01((q - k * 0.035) / 0.78);
          if (qq <= 0) continue;
          const fx = 372 - 280 * qq;
          const fy = 96 - sin(qq * PI) * (22 + (k % 3) * 10) + ((k % 4) - 1.5) * 6;
          const col = k % 3 === 0 ? '#d9ff59' : '#4ad649';
          this.glow(fx, fy, 14, col, 0.65);
          this.oval('#1f5e24', fx, fy, 5, 4);
          this.oval(col, fx - 1, fy - 1, 3, 3);
          this.rect('#f2ffad', fx - 2, fy - 2, 1, 1);
        }
      } else {
        // 赤牛鬼王 (BOSS②)：修罗焚天血炎魔雷巨波
        const bx = 372 - 282 * q;
        const y = 86;
        this.glow(bx, y, 46, '#ff2e1f', 0.92);
        this.glow(bx + 24, y, 36, '#ffaa33', 0.72);
        this.poly('#7a0c14cc', bx - 16, y, bx + 72, y - 24, bx + 72, y + 24);
        this.poly('#ff3d24dd', bx - 12, y, bx + 56, y - 14, bx + 56, y + 14);
        this.poly('#ffe68a', bx - 6, y, bx + 36, y - 6, bx + 36, y + 6);
        this.bolt(bx + 64, y - 10, bx - 12, y + sin(t * 24) * 8, '#ff5964', t * 26, 2);
        this.bolt(bx + 64, y + 10, bx - 10, y - sin(t * 22) * 8, '#ffd266', t * 26 + 4, 1);
        for (let k = 0; k < 28; k++) this.rect(k % 3 ? '#ff5226' : '#ffeb85', bx + k * 4, y + sin(k * 2.1 + t * 20) * 18, 3, 2);
      }
    }
    if (u > 1.16 && u < 1.56) {
      const q = span(1.16, 0.4);
      const hx = 95;
      const hy = 91;
      const cols = ['#ff8345', '#ff3648', '#7eeeff', '#d9a941', '#7cf072', '#7e98c9', '#b688ff', '#ff384c', '#6ee84f', '#ff4426'];
      this.burst(hx, hy, q, cols[id] || '#ec5ca7');
      this.g.save();
      this.g.globalAlpha = 1 - q;
      if (id === 1) {
        for (let k = -1; k <= 1; k++) {
          this.line('#ff2e44', hx - 24 + k * 7, hy - 20, hx + 24 + k * 7, hy + 20, 3);
          this.line('#ffe0dc', hx - 22 + k * 7, hy - 19, hx + 22 + k * 7, hy + 19, 1);
        }
      } else if (id === 4) {
        this.ring(hx, 132, 14 + 56 * q, '#96ff78', 48, 0.18);
      } else if (id === 6) {
        this.seal(hx, hy, 16 + 22 * q, t * 3, '#8ff8ff');
      } else if (id === 7) {
        this.line('#ff243a', hx - 36, hy + 22, hx + 38, hy - 24, 6);
        this.line('#ffffff', hx - 36, hy + 22, hx + 38, hy - 24, 2);
      } else if (id === 8) {
        for (let k = 0; k < 10; k++) {
          this.oval(k % 2 ? '#7cf24b' : '#d8ff66', hx + cos(k * 1.9) * 26 * q, hy + 16 - q * 28 + (k % 3) * 8, 3, 2);
        }
      } else if (id === 9) {
        const w = round((1 - q) * 26);
        if (w > 1) {
          this.rect('#ff352288', hx - w / 2, 12, w, 122);
          this.rect('#ffe996cc', hx - w / 4, 12, max(2, w / 2), 122);
        }
        this.bolt(hx, 14, hx + sin(t * 30) * 12, 130, '#ff6961', t * 24, 3);
        this.ring(hx, 132, 18 + 66 * q, '#ff5433', 56, 0.2);
      }
      this.g.restore();
    }
  }

  /** 每帧由 PixiJS Ticker 调用，自动按战斗 60fps / 待机 30fps 节流并上传 GPU 纹理 */
  render(now: number): void {
    const effectiveNow = this.qaFreezeNow ?? now;
    const activeFx = Boolean(this.action || this.still || this.proc);
    const minStep = activeFx ? 15 : 31;
    if (this.qaFreezeNow === null && now - this.lastDrawMs < minStep) return;
    this.lastDrawMs = now;

    this.g = this.ctx;
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.imageSmoothingEnabled = false;
    this.ctx.fillStyle = '#0f1926';
    this.ctx.fillRect(0, 0, 500, 150);

    const t = ((this.still?.start ?? effectiveNow) - this.pausedMs) / 1000;
    let ageMs = this.action ? effectiveNow - this.action.start : -1;
    // 掉帧跨过指尖闪光时，让人物与技能一起显示发射帧一次。定格审核保留指定时间。
    if (this.action && this.characterId === 'xuanfu' && this.qaFreezeNow === null &&
        this.releasedAction !== this.action && ageMs >= RELEASE_MS) {
      this.releasedAction = this.action;
      if (ageMs < RELEASE_MS + 160) ageMs = RELEASE_MS;
    }
    const u = this.action ? (ageMs - (this.characterId === 'xuanfu' ? FX_START_MS : 0)) / 1000 : -1;
    const span = (start: number, d: number) => clamp01((u - start) / d);
    const pulse = (a: number, b: number) => sin(PI * span(a, b));
    const pfxMaxDur = this.action ? pfxActionDuration(this.action.tier) : 1.25;
    // 精准对帧施法曲线：0~65ms 凌厉瞬间抬手剑指（赶在技能飞出前），全程保持剑指御法，78%~94% 从容收招！
    const slash = this.action && u >= 0 && u <= pfxMaxDur
      ? (u < 0.065
          ? u / 0.065
          : u < pfxMaxDur * 0.78
            ? 1
            : clamp01((pfxMaxDur * 0.94 - u) / (pfxMaxDur * 0.16)))
      : 0;
    const hit = pulse((HIT_MS - FX_START_MS) / 1000, 0.32);
    const counter = this.action?.counter ? pulse(0.82, 0.48) : 0;
    const pain = this.action?.counter ? pulse(1.16, 0.30) : 0;
    const activeFoe = this.action?.foeId ?? this.foeId;
    const foeCfg = FOE_CFG[activeFoe] || FOE_CFG[0];

    const hdActive = this.isHDRealmActive();
    const realmShakeBoost = hdActive ? (this.realmTier === 3 ? 2.6 : this.realmTier === 2 ? 1.4 : 0.6) : 0;
    this.g.save();
    const shake = hit * (3 + (this.action?.tier || 0) + realmShakeBoost) + pain * (activeFoe === 9 ? 5 : activeFoe === 4 ? 4 : 2.4);
    const shakeX = shake > 0.2 ? round(shake * sin(t * 99)) : 0;
    const shakeY = shake > 0.2 ? round(shake * cos(t * 132)) : 0;
    if (shake > 0.2) this.g.translate(shakeX, shakeY);

    // 1. 1:1 原画秘境底图
    const bgImg = this.textures.rawImages.scenes[this.sceneId] ?? this.textures.rawImages.scenes[0];
    if (bgImg?.naturalWidth) {
      this.ctx.drawImage(bgImg, 0, 0, 500, 150);
    }
    // 2. 8 大秘境实时动态特效层
    this.drawSceneLive(this.sceneId, t);

    // 3. 主角脚影、施法聚灵环与玄符/剑修角色动画
    //    四境玄符道由高清层绘制，保留旧版对照入口。
    const heroX = this.characterId === 'xuanfu' ? 93 - pain * 10 : 93 + slash * 27 - pain * 10;
    const effHurt = max(pain, this.forceHurt);
    const effSlash = this.forceCastPose ? 0.85 : slash;
    if (!hdActive) {
      this.oval('#081325ab', 93, 134, 28, 3);
      if (u >= 0 && u < 0.7 && this.action) {
        const c = CAST_PALETTE[this.action.tier] || '#ffd45b';
        if (this.characterId === 'xuanfu') {
          this.glow(93, 126, 36, c, 0.34);
          this.ring(93, 132, 24 + 8 * sin(u * 5), c, 48, 0.18);
        } else {
          this.glow(109, 96, 67, c, 0.44);
          this.seal(109, 96, 31 + sin(u * 6) * 11, t * 2, c);
          if (this.action.tier > 1) this.ring(101, 127, 39 + 18 * sin(u * 4), c, 64, 0.2);
        }
      }
      this.drawTaoHero(t, heroX, 134, effSlash, effHurt, this.action?.tier || 0);
    }

    // 4. 10 只原画怪物定制动画 + 两段式受击闪白→炽红频闪
    const foeX = 404 + hit * 13 - counter * foeCfg.adv;
    const foeFlash = this.computeFoeHitFlash(u, this.action?.tier || 0, Boolean(this.action?.counter));
    this.g.save();
    if (!this.enemyAlive) this.g.globalAlpha = this.action ? 1 - span(0.60, 0.40) : 0;
    this.drawFoe(activeFoe, t, foeX, 132, counter, hit, foeFlash);
    this.g.restore();

    // 击杀金屑
    if (this.action && !this.action.counter && u > 0.64 && u < 1.08) {
      const q = span(0.64, 0.44);
      for (let i = 0; i < 36; i++) {
        this.rect(i % 3 ? '#ffd875' : '#fffade', 402 + cos(i * 9) * (23 + q * 27), 85 + sin(i * 9) * 28 - 48 * q, 2, 3);
      }
    }

    // 仅压缩命中后的长尾，保持各档原有起手、弹道与受击帧。
    const afterHit = (ATTACK_MS - HIT_MS) / 1000;
    const contact = (HIT_MS - FX_START_MS) / 1000;
    const fxTime = u <= contact ? u : contact + (u - contact) * max(1, (pfxMaxDur - contact) / afterHit);
    const pfxUltActive =
      this.characterId === 'xuanfu' &&
      this.usePixelFxUlts &&
      (Boolean(this.still && (this.still.tier || 4) >= 4) || Boolean(this.action && fxTime >= 0 && fxTime <= pfxMaxDur));

    if (this.proc) this.drawProc(effectiveNow);
    if (!hdActive) {
      if (this.still && !(pfxUltActive && (this.still.tier || 4) >= 4)) this.drawStill(effectiveNow);
      if (this.action && !pfxUltActive && u >= 0) this.drawSpell(this.action.tier, u, t);
    }
    if (this.action?.counter) this.drawCounterFx(activeFoe, u, t);

    this.g.restore();
    this.texture.source.update();

    // 5. 玄符道四阶（炼气/筑基/元婴/化神）原生 1338×374 高清透明叠加层（逐帧手绘动态待机与施法）
    if (hdActive) {
      this.hdRenderer.render({
        realmTier: this.realmTier,
        t,
        u,
        motionTime: this.action ? (this.action.start + ageMs - this.pausedMs) / 1000 : t,
        ageMs,
        hurt: effHurt,
        heroX500: heroX,
        heroY500: 134,
        foeX500: foeX,
        shakeX500: shakeX,
        shakeY500: shakeY,
        tier: this.action?.tier || 0,
        actionActive: Boolean(this.action),
        still: this.still,
        effectiveNow,
        forceCastPose: this.forceCastPose,
        showOldGhost: this.showOldGhost,
        skipHighUltSpell: this.usePixelFxUlts,
      });
    } else {
      this.hdRenderer.hide();
    }

    // 6. PixelFX 双缓冲高精像素全 7 档技能叠加层（669×187 精确 2× 像素映射至 1338×374）
    if (pfxUltActive) {
      this.pfxUltRenderer.render({
        realmTier: this.realmTier,
        t,
        u: fxTime,
        tier: this.action ? this.action.tier : (this.still?.tier ?? 4),
        actionActive: Boolean(this.action),
        actionStart: this.action?.start ?? 0,
        still: this.still,
        effectiveNow,
        heroX500: heroX,
        heroY500: 134,
        foeX500: foeX,
        shakeX500: shakeX,
        shakeY500: shakeY,
      });
    } else {
      this.pfxUltRenderer.hide();
    }
  }
}
