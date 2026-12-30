import { Sprite, Texture } from 'pixi.js';
import type { CharacterId } from '../core/types';
import type { HeroTextures } from './assets';
import { ZONES } from './layout';

const { sin, cos, PI, floor, round, abs, max, min, atan2, sqrt } = Math;
const TAU = PI * 2;
const clamp01 = (v: number): number => max(0, min(1, v));

const HD_W = ZONES.arena.w; // 1338
const HD_H = ZONES.arena.h; // 374
const SX = HD_W / 500; // 2.676
const SY = HD_H / 150; // 2.4933

// 480×360 高清角色透明底精灵统一锚点：双靴中心 (200, 306)，角色身高 220px
const HERO_SCALE = 0.85;
const HERO_FOOT_X = 200;
const HERO_FOOT_Y = 306;

const ELEM_COLS = ['#ffda56', '#62efad', '#6ecbff', '#ff7766', '#d6a1ff'] as const;

export interface HDRenderParams {
  realmTier: number; // 0=炼气, 1=筑基, 2=元婴, 3=化神
  t: number;
  u: number; // 攻击经过秒数，<0 表示无攻击
  slash: number; // 0..1 施法抬手曲线
  hurt: number; // 0..1 受击强度
  heroX500: number;
  heroY500: number;
  foeX500: number;
  shakeX500: number;
  shakeY500: number;
  tier: number; // 0..6 技能档位
  actionActive: boolean;
  actionDuration?: number;
  still: { start: number; duration: number; tier: number } | null;
  effectiveNow: number;
  forceCastPose: boolean;
  showOldGhost: boolean;
  /** 当 PixelFX 接管玄符道全 0~6 档技能时，跳过旧版矢量技能与时停，保留高清动态人物骨骼 */
  skipHighUltSpell?: boolean;
}

/**
 * 原生 1338×374 高清透明叠加渲染引擎：
 * 1. 筑基 / 元婴 / 化神三阶 480×360 高清人物拆区无缝动态骨骼（绝对零黑条撕裂！）+ 真实流动飘带 / 3D金丹 / 千辐金轮 / 悬浮仙山
 * 2. 完整保留原版 0~6 七个完全不同的招式骨架（灵符破煞 / 三清符阵 / 离火焚符 / 五雷天心符 / 太虚镇符 / 九宫封魔阵 / 万符归墟），
 *    并在此基础上按 筑基 → 元婴 → 化神 逐阶大幅强化范围、数量、视觉层次与境界招牌法相！
 */
export class RealmHeroHDRenderer {
  readonly sprite: Sprite;
  readonly portraitTexture: Texture;
  readonly hallTexture: Texture;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private texture: Texture;
  private portraitCanvas: HTMLCanvasElement;
  private portraitCtx: CanvasRenderingContext2D;
  private hallCanvas: HTMLCanvasElement;
  private hallCtx: CanvasRenderingContext2D;
  private taoParts: HTMLCanvasElement[] | null = null;
  private taoRigCanvas: HTMLCanvasElement;
  private taoRigCtx: CanvasRenderingContext2D;
  private taoSilCanvas: HTMLCanvasElement;
  private taoSilCtx: CanvasRenderingContext2D;
  private lastPortraitMs = 0;
  private lastHallMs = 0;
  private textures: HeroTextures;

  constructor(textures: HeroTextures) {
    this.textures = textures;
    this.canvas = document.createElement('canvas');
    this.canvas.width = HD_W;
    this.canvas.height = HD_H;
    this.ctx = this.canvas.getContext('2d')!;
    this.ctx.imageSmoothingEnabled = true;
    this.ctx.imageSmoothingQuality = 'high';

    this.texture = Texture.from(this.canvas);
    this.texture.source.scaleMode = 'linear';
    this.sprite = new Sprite(this.texture);
    this.sprite.position.set(ZONES.arena.x, ZONES.arena.y);
    this.sprite.width = HD_W;
    this.sprite.height = HD_H;
    this.sprite.visible = false;

    // BOSS 结算页专用主角实时待机展示画布（540×420，复用同一套零黑条无缝高清骨骼动画）
    this.portraitCanvas = document.createElement('canvas');
    this.portraitCanvas.width = 540;
    this.portraitCanvas.height = 420;
    this.portraitCtx = this.portraitCanvas.getContext('2d')!;
    this.portraitCtx.imageSmoothingEnabled = true;
    this.portraitCtx.imageSmoothingQuality = 'high';
    this.portraitTexture = Texture.from(this.portraitCanvas);
    this.portraitTexture.source.scaleMode = 'linear';

    // 选角大厅四阶试炼实时展示画布（608×634 2×超清：叠实景夜战秘境背景 + 炼气/筑基/元婴/化神全动态待机）
    this.hallCanvas = document.createElement('canvas');
    this.hallCanvas.width = 608;
    this.hallCanvas.height = 634;
    this.hallCtx = this.hallCanvas.getContext('2d')!;
    this.hallCtx.imageSmoothingEnabled = true;
    this.hallCtx.imageSmoothingQuality = 'high';
    this.hallTexture = Texture.from(this.hallCanvas);
    this.hallTexture.source.scaleMode = 'linear';

    // 炼气期原版像素拂尘/发带/衣摆分段骨骼离屏缓冲
    this.taoRigCanvas = document.createElement('canvas');
    this.taoRigCanvas.width = 116;
    this.taoRigCanvas.height = 104;
    this.taoRigCtx = this.taoRigCanvas.getContext('2d')!;
    this.taoSilCanvas = document.createElement('canvas');
    this.taoSilCanvas.width = 116;
    this.taoSilCanvas.height = 104;
    this.taoSilCtx = this.taoSilCanvas.getContext('2d')!;
  }

  /** 拆分原版 tao.png 6 部件，供大厅与结算页炼气期复刻原版动态拂尘、飘带与呼吸衣摆 */
  private ensureTaoRig(): HTMLCanvasElement[] | null {
    if (this.taoParts) return this.taoParts;
    const src = this.textures.rawImages.tao;
    if (!src || !src.naturalWidth) return null;
    const w = src.width;
    const h = src.height;
    const sheets = Array.from({ length: 6 }, () => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      return c;
    });
    const base = sheets[0].getContext('2d')!;
    base.drawImage(src, 0, 0);
    const data = base.getImageData(0, 0, w, h);
    const parts = sheets.map(() => base.createImageData(w, h));
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        if (!data.data[i + 3]) continue;
        let n = 0;
        if (y < 16 && x <= 17 && data.data[i] > 132) n = 1; // 发带
        if (x <= 9 && y >= 18 && y < 41) n = 2; // 背后拂尘
        if (x >= 39 && y >= 30) n = 3; // 剑穗
        if (y >= 62) n = 4; // 双靴
        if (y >= 44 && y < 62 && x < 14) n = 5; // 飘动衣摆
        parts[n].data.set(data.data.subarray(i, i + 4), i);
      }
    }
    sheets.forEach((c, idx) => c.getContext('2d')!.putImageData(parts[idx], 0, 0));
    this.taoParts = sheets;
    return sheets;
  }

  /** 在当前 this.ctx 上以清晰像素倍率绘制原版炼气期动态拂尘骨骼待机 */
  private drawLianqiDynamicRig(footX: number, footY: number, pxScale: number, t: number, defeated = false): void {
    const p = this.ensureTaoRig();
    const g = this.ctx;
    if (!p) {
      const taoImg = this.textures.rawImages.tao;
      if (taoImg?.naturalWidth) {
        g.save();
        g.imageSmoothingEnabled = false;
        if (defeated) g.globalAlpha = 0.78;
        const dw = round(taoImg.width * pxScale);
        const dh = round(taoImg.height * pxScale);
        g.drawImage(taoImg, round(footX - dw * 0.5), round(footY - dh + sin(t * 2.8) * 3), dw, dh);
        g.restore();
      }
      return;
    }

    const rg = this.taoRigCtx;
    rg.setTransform(1, 0, 0, 1, 0, 0);
    rg.clearRect(0, 0, 116, 104);
    rg.imageSmoothingEnabled = false;
    rg.save();

    const w = p[0].width;
    const h = p[0].height;
    const breath = round(sin(t * 3.1) * 1.0);
    const sway = sin(t * 4.1);
    rg.translate(58 - floor(w / 2), 92 - h);

    const strip = (n: number, from: number, to: number, fn: (j: number) => number) => {
      for (let j = from; j < to; j++) {
        rg.drawImage(p[n], 0, j, w, 1, round(fn(j)), j, w, 1);
      }
    };
    rg.drawImage(p[4], 0, 0);
    const join = 62;
    rg.drawImage(p[0], 0, 0, w, 41, 0, breath, w, 41);
    for (let j = 41; j < join; j++) {
      const y1 = round((breath * (join - j)) / (join - 41));
      const y2 = round((breath * (join - j - 1)) / (join - 41));
      if (1 + y2 - y1 > 0) rg.drawImage(p[0], 0, j, w, 1, 0, j + y1, w, 1 + y2 - y1);
    }
    strip(5, 42, join, (j) => sin(t * 4.8 - j * 0.24) * 1.2);
    rg.translate(0, breath);
    strip(1, 5, 16, (j) => sin(t * 5.4 + j * 0.51) * (j - 6) * 0.17);
    strip(2, 18, 41, (j) => sin(t * 3.3 - j * 0.14) * (j - 18) * 0.11);
    strip(3, 30, 41, (j) => sway * (j - 30) * 0.14);
    rg.restore();

    // 1px 像素暗描边，贴在实景夜战背景上轮廓极度清晰
    const sg = this.taoSilCtx;
    sg.globalCompositeOperation = 'source-over';
    sg.clearRect(0, 0, 116, 104);
    sg.drawImage(this.taoRigCanvas, 0, 0);
    sg.globalCompositeOperation = 'source-in';
    sg.fillStyle = '#09111a';
    sg.fillRect(0, 0, 116, 104);
    sg.globalCompositeOperation = 'source-over';

    g.save();
    g.imageSmoothingEnabled = false;
    if (defeated) g.globalAlpha = 0.8;
    g.translate(round(footX), round(footY));
    g.scale(pxScale, pxScale);
    g.save();
    g.globalAlpha = defeated ? 0.45 : 0.72;
    for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
      g.drawImage(this.taoSilCanvas, -58 + dx, -92 + dy);
    }
    g.restore();
    g.drawImage(this.taoRigCanvas, -58, -92);
    g.restore();
  }

  /** 为选角大厅渲染「实景秘境背景 + 四阶动态待机主角」（608×592 超清动态展示窗，脚底严丝合缝踩在秘境地面） */
  renderHallShowcase(characterId: CharacterId, realmTier: number, t: number, sceneId: number, force = false): void {
    const now = performance.now();
    if (!force && now - this.lastHallMs < 24) return;
    this.lastHallMs = now;

    const hw = this.hallCanvas.width; // 608
    const hh = this.hallCanvas.height; // 592
    const prevCtx = this.ctx;
    this.ctx = this.hallCtx;
    const g = this.ctx;

    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, hw, hh);

    // 主角双脚精准落在画面下方 89% 处（y = 564），并将秘境原画的真实站立地面（134/150）1:1 对齐到此像素！
    // 以面部中心为横向基准，抵消各原画头部相对靴底的偏移。战斗坐标保持不变。
    const footX = [294, 310, 302, 301][realmTier] ?? hw / 2;
    const footY = 564;

    // 1. 叠入对应境界的对战夜战秘境实景底图（横向对准战斗内主角站立石台 x≈102/500，纵向地面 134/150 严丝合缝对齐 footY！）
    const bgImg = this.textures.rawImages.scenes[sceneId] ?? this.textures.rawImages.scenes[0];
    if (bgImg?.naturalWidth) {
      g.save();
      g.imageSmoothingEnabled = false;
      const iw = bgImg.naturalWidth; // 500
      const ih = bgImg.naturalHeight; // 150
      // 令绘制高度 = 684（地面位于 684 * 134 / 150 ≈ 611），向上偏移 -47px 使原画地面精准落在 y = 564 且底部无黑边
      const bgScale = 684 / ih;
      const drawW = iw * bgScale;
      const drawH = ih * bgScale;
      const groundInBg = (134 / 150) * drawH;
      const bgY = min(0, max(hh - drawH, footY - groundInBg));
      // 战斗内主角站于 x=93/500（各场景左下石阶/渡口/云台实体地面区），按场景微调取景让建筑与地面最佳入画
      const heroSceneX = sceneId === 0 ? 96 : sceneId === 2 ? 102 : sceneId === 5 ? 98 : 108;
      const driftX = sin(t * 0.42) * 5;
      const sx = max(0, min(drawW - hw, heroSceneX * bgScale - footX + driftX));
      g.drawImage(bgImg, -sx, bgY, drawW, drawH);
      g.restore();
    } else {
      g.fillStyle = '#0d161e';
      g.fillRect(0, 0, hw, hh);
    }

    // 2. 轻度顶部暗角与极低底部压暗（保留完整地面石砖与台阶质感，绝不遮挡脚底接地感）
    const topGrad = g.createLinearGradient(0, 0, 0, 110);
    topGrad.addColorStop(0, 'rgba(6, 12, 18, 0.52)');
    topGrad.addColorStop(1, 'rgba(6, 12, 18, 0)');
    g.fillStyle = topGrad;
    g.fillRect(0, 0, hw, 110);

    const botGrad = g.createLinearGradient(0, hh - 74, 0, hh);
    botGrad.addColorStop(0, 'rgba(5, 10, 15, 0)');
    botGrad.addColorStop(1, 'rgba(5, 10, 15, 0.54)');
    g.fillStyle = botGrad;
    g.fillRect(0, hh - 74, hw, 74);

    const auraCol = realmTier >= 3 ? '#ffd868' : realmTier === 2 ? '#6ee8ff' : realmTier === 1 ? '#5ef0b4' : '#7ef2c2';

    // 3. 主角背后柔和氛围逆光 + 紧贴靴底的真实接地投影（确保双靴牢牢踩在实景地面上！）
    this.glow(footX, footY - 196, 232, auraCol, realmTier === 0 ? 0.14 : 0.22);
    g.save();
    g.fillStyle = 'rgba(4, 9, 15, 0.72)';
    g.beginPath();
    g.ellipse(footX, footY + 2, realmTier >= 3 ? 124 : 78, 11, 0, 0, TAU);
    g.fill();
    g.fillStyle = 'rgba(3, 6, 11, 0.85)';
    g.beginPath();
    g.ellipse(footX, footY + 1, realmTier >= 3 ? 84 : 54, 6.5, 0, 0, TAU);
    g.fill();
    g.restore();

    // 4. 对应四境界的实时动态待机主角（100% 原生超清真透明底原画 + 精准身高统一 + 视频纯光效 Additive 叠加）
    if (characterId === 'xuanfu' && realmTier >= 1) {
      g.save();
      g.imageSmoothingEnabled = true;
      g.imageSmoothingQuality = 'high';
      const sc = 2.02;
      g.translate(footX, footY);
      g.scale(sc, sc);
      g.translate(-footX, -footY);
      this.drawArticulatedHero(
        max(1, min(3, realmTier)),
        {
          realmTier: max(1, min(3, realmTier)),
          t,
          u: -1,
          slash: 0,
          hurt: 0,
          heroX500: 93,
          heroY500: 134,
          foeX500: 404,
          shakeX500: 0,
          shakeY500: 0,
          tier: 0,
          actionActive: false,
          still: null,
          effectiveNow: now,
          forceCastPose: false,
          showOldGhost: false,
        },
        footX,
        footY,
      );
      g.restore();
    } else {
      // 炼气期：复刻原版 6 部件动态拂尘/飘带/呼吸像素骨骼（72 * 5.2 = 374px，与高三阶身高完全齐平！）
      this.drawLianqiDynamicRig(footX, footY, 5.25, t, false);
      for (let i = 0; i < 6; i++) {
        const ang = t * 1.35 + (i * TAU) / 6;
        const sx = footX + cos(ang) * 116;
        const sy = footY - 185 + sin(ang * 1.3) * 76;
        this.hdSparkle(sx, sy, 4 + (i % 2) * 2.5, auraCol, 0.72);
      }
    }

    // 5. 前景缓升灵火星尘，让实景与人物融为一体
    for (let i = 0; i < 12; i++) {
      const ph0 = (t * (0.22 + (i % 3) * 0.06) + i * 0.173) % 1;
      const px = 42 + ((i * 89) % (hw - 84)) + sin(t * 1.1 + i * 2.1) * 18;
      const py = hh - 52 - ph0 * (hh - 96);
      const a = sin(ph0 * PI) * 0.68;
      g.save();
      g.globalAlpha = clamp01(a);
      g.fillStyle = i % 3 === 0 ? '#fff6cf' : auraCol;
      const sz = i % 4 === 0 ? 4 : 3;
      g.fillRect(px, py, sz, sz);
      g.restore();
    }

    this.ctx = prevCtx;
    this.hallTexture.source.update();
  }

  /** 为 BOSS 结算黑幕实时渲染主角高清待机动画（炼气期清晰像素立绘 + 筑基/元婴/化神全套高清骨骼与法相） */
  renderPortrait(characterId: CharacterId, realmTier: number, t: number, defeated = false, force = false): void {
    const now = performance.now();
    if (!force && now - this.lastPortraitMs < 24) return;
    this.lastPortraitMs = now;

    const pw = this.portraitCanvas.width;
    const ph = this.portraitCanvas.height;
    const prevCtx = this.ctx;
    this.ctx = this.portraitCtx;
    const g = this.ctx;

    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, pw, ph);

    const footX = pw * 0.47;
    const footY = ph * 0.87;
    const auraCol = defeated ? '#c94b4b' : realmTier >= 3 ? '#ffd868' : realmTier === 2 ? '#6ee8ff' : '#5ef0b4';

    // 脚下淡雅道门灵阵与柔和氛围光晕（化神自带原画金阵，无需叠画重复椭圆环）
    this.glow(footX, footY - 125, 195, auraCol, defeated ? 0.16 : 0.24);
    if (!(characterId === 'xuanfu' && realmTier >= 3)) {
      this.ellipseRing(footX, footY + 4, 128, 22, auraCol, 2, defeated ? 0.25 : 0.52);
      this.ellipseRing(footX, footY + 4, 86, 14, '#fff4cf', 1.3, defeated ? 0.16 : 0.4);
    }

    if (characterId === 'xuanfu' && realmTier >= 1) {
      g.save();
      g.imageSmoothingEnabled = true;
      g.imageSmoothingQuality = 'high';
      if (defeated) g.globalAlpha = 0.82;
      // 放大 1.24 倍居中立绘，脚底落于 (footX, footY)
      const sc = 1.24;
      g.translate(footX, footY);
      g.scale(sc, sc);
      g.translate(-footX, -footY);
      this.drawArticulatedHero(
        max(1, min(3, realmTier)),
        {
          realmTier: max(1, min(3, realmTier)),
          t,
          u: -1,
          slash: 0,
          hurt: 0,
          heroX500: 93,
          heroY500: 134,
          foeX500: 404,
          shakeX500: 0,
          shakeY500: 0,
          tier: 0,
          actionActive: false,
          still: null,
          effectiveNow: now,
          forceCastPose: false,
          showOldGhost: false,
        },
        footX,
        footY,
      );
      g.restore();
    } else {
      // 炼气期 / 其他角色：复刻原版 6 部件动态拂尘/发带/呼吸像素骨骼 + 灵气星点
      this.drawLianqiDynamicRig(footX + 4, footY + 2, 3.85, t, defeated);
      for (let i = 0; i < 6; i++) {
        const ang = t * 0.85 + (i * TAU) / 6;
        const sx = footX + cos(ang) * 98;
        const sy = footY - 120 + sin(ang * 1.4) * 58;
        this.hdSparkle(sx, sy, 4 + (i % 2) * 2, auraCol, defeated ? 0.25 : 0.65);
      }
    }

    // 战败时点缀少量缓落冷灰微粒；胜利时点缀缓升金灵光点
    for (let i = 0; i < 10; i++) {
      const ph0 = (t * (defeated ? 0.22 : 0.32) + i * 0.137) % 1;
      const px = footX + sin(i * 4.7 + t * 0.9) * 145;
      const py = defeated ? 40 + ph0 * (ph - 80) : ph - 30 - ph0 * (ph - 70);
      const a = sin(ph0 * PI) * (defeated ? 0.45 : 0.72);
      g.save();
      g.globalAlpha = clamp01(a);
      g.fillStyle = defeated ? '#9ca4ae' : i % 2 === 0 ? '#ffe794' : auraCol;
      const sz = defeated ? 2.5 : 3;
      g.fillRect(px, py, sz, sz);
      g.restore();
    }

    this.ctx = prevCtx;
    this.portraitTexture.source.update();
  }

  hide(): void {
    if (this.sprite.visible) {
      this.sprite.visible = false;
      this.ctx.clearRect(0, 0, HD_W, HD_H);
      this.texture.source.update();
    }
  }

  render(p: HDRenderParams): void {
    this.sprite.visible = true;
    const g = this.ctx;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, HD_W, HD_H);
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';

    const rt = max(1, min(3, p.realmTier));
    const hx = p.heroX500 * SX;
    const hy = p.heroY500 * SY;
    const ex = p.foeX500 * SX;
    const ey = 86 * SY;

    g.save();
    if (abs(p.shakeX500) > 0.1 || abs(p.shakeY500) > 0.1) {
      g.translate(round(p.shakeX500 * SX), round(p.shakeY500 * SY));
    }

    // 1. 高阶攻击期间的全场氛围压暗与化神千辐金轮底幕（仅随境界递增，绝不覆盖各招式独有特色）
    const pfxTakesOverAction = Boolean(p.skipHighUltSpell);
    const pfxTakesOverStill = Boolean(p.skipHighUltSpell && p.still && (p.still.tier || 4) >= 4);
    if (p.actionActive && p.u >= 0 && p.u <= 0.96 && !pfxTakesOverAction) {
      this.drawArenaBackdropMood(rt, p.tier, p.u, p.t, hx, hy);
    }

    // 2. 高清无缝拆区动态骨骼角色 + 真实立体飘带 + 视频纯发光叠加层（青风 / 千辐金轮光芒）
    this.drawArticulatedHero(rt, p, hx, hy);

    // 3. 4~6 档各自不同的高清时停演出（4 太虚星盘 / 5 九宫翠金阵 / 6 万符紫金天门）并叠加境界进化！
    if (p.still && !pfxTakesOverStill) {
      this.drawHDStill(rt, p.still.tier || 4, p.effectiveNow, p.still.start, p.still.duration);
    }

    // 4. 0~6 七个完全不同招式的高清进化演出（每个档位保留独有骨架，按筑基/元婴/化神大幅升级数量、范围与招牌法相！）
    if (p.actionActive && p.u >= 0 && p.u <= 0.96 && !pfxTakesOverAction) {
      this.drawHDSpell(rt, p.tier, p.u, p.t, hx, hy, ex, ey);
    }

    g.restore();
    this.texture.source.update();
  }

  // ===================== 通用高清绘图基元 =====================

  private glow(x: number, y: number, r: number, col: string, alpha = 1): void {
    if (r <= 1 || alpha <= 0.005) return;
    const g = this.ctx;
    g.save();
    g.globalCompositeOperation = 'lighter';
    g.globalAlpha = clamp01(alpha);
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, col);
    gr.addColorStop(0.42, col + (col.length === 7 ? '77' : ''));
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.beginPath();
    g.arc(x, y, r, 0, TAU);
    g.fill();
    g.restore();
  }

  private hdSparkle(x: number, y: number, size: number, col: string, alpha = 1): void {
    const g = this.ctx;
    g.save();
    g.globalCompositeOperation = 'lighter';
    g.globalAlpha = clamp01(alpha);
    g.strokeStyle = col;
    g.lineWidth = max(1.5, size * 0.24);
    g.beginPath();
    g.moveTo(x - size, y);
    g.lineTo(x + size, y);
    g.moveTo(x, y - size);
    g.lineTo(x, y + size);
    g.stroke();
    g.fillStyle = '#fffee2';
    g.beginPath();
    g.arc(x, y, max(1.8, size * 0.26), 0, TAU);
    g.fill();
    g.restore();
  }

  private ellipseRing(x: number, y: number, rx: number, ry: number, col: string, lw = 2, alpha = 1, rot = 0): void {
    if (rx <= 1 || ry <= 1 || alpha <= 0.01) return;
    const g = this.ctx;
    g.save();
    g.globalAlpha = clamp01(alpha);
    g.translate(x, y);
    if (rot) g.rotate(rot);
    g.strokeStyle = col;
    g.lineWidth = lw;
    g.beginPath();
    g.ellipse(0, 0, rx, ry, 0, 0, TAU);
    g.stroke();
    g.restore();
  }

  /** 完整高清道家 {8/3} 八芒星八卦阵（外八边形 + 交错八芒星 + 八道流金阵芒，还原并超越原版 seal() 质感！） */
  private magicCircle(x: number, y: number, r: number, rot: number, col: string, alpha = 1, lw = 2): void {
    if (r <= 2 || alpha <= 0.01) return;
    const g = this.ctx;
    g.save();
    g.globalAlpha = clamp01(alpha);
    g.translate(x, y);
    g.rotate(rot);
    g.shadowColor = col;
    g.shadowBlur = 10;
    g.strokeStyle = col;
    g.lineWidth = lw;

    // 外双环
    g.beginPath();
    g.arc(0, 0, r, 0, TAU);
    g.stroke();
    g.beginPath();
    g.arc(0, 0, r * 0.84, 0, TAU);
    g.stroke();

    const pt = (i: number, k: number): [number, number] => [cos((i * TAU) / 8) * r * k, sin((i * TAU) / 8) * r * k];
    // 外接正八边形 + 交错 {8/3} 八芒星线
    g.beginPath();
    for (let i = 0; i < 8; i++) {
      const [x1, y1] = pt(i, 0.98);
      const [x2, y2] = pt(i + 1, 0.98);
      g.moveTo(x1, y1);
      g.lineTo(x2, y2);
      const [q1x, q1y] = pt(i, 0.82);
      const [q2x, q2y] = pt(i + 3, 0.82);
      g.moveTo(q1x, q1y);
      g.lineTo(q2x, q2y);
    }
    g.stroke();

    // 八方位耀目白金阵芒刻度
    g.shadowBlur = 0;
    g.strokeStyle = '#fff8bf';
    g.lineWidth = max(1.8, lw * 1.25);
    g.beginPath();
    for (let i = 0; i < 8; i++) {
      const [s1x, s1y] = pt(i, 1.02);
      const [s2x, s2y] = pt(i, 0.84);
      g.moveTo(s1x, s1y);
      g.lineTo(s2x, s2y);
    }
    g.stroke();
    g.restore();
  }

  private flowingRibbon(
    pts: Array<[number, number]>,
    outerCol: string,
    coreCol: string,
    maxWidth: number,
    alpha = 1,
  ): void {
    if (pts.length < 3 || alpha <= 0.01) return;
    const g = this.ctx;
    g.save();
    g.lineCap = 'round';
    g.lineJoin = 'round';
    for (let i = 0; i < pts.length - 1; i++) {
      const f = i / (pts.length - 1);
      const env = sin(f * PI);
      const w = max(1, maxWidth * env);
      g.strokeStyle = outerCol;
      g.globalAlpha = clamp01(alpha * 0.42 * env);
      g.lineWidth = w * 2.4;
      g.beginPath();
      g.moveTo(pts[i][0], pts[i][1]);
      g.lineTo(pts[i + 1][0], pts[i + 1][1]);
      g.stroke();

      g.strokeStyle = coreCol;
      g.globalAlpha = clamp01(alpha * 0.9 * env);
      g.lineWidth = max(1, w * 0.85);
      g.beginPath();
      g.moveTo(pts[i][0], pts[i][1]);
      g.lineTo(pts[i + 1][0], pts[i + 1][1]);
      g.stroke();
    }
    g.restore();
  }

  private hdTalisman(
    x: number,
    y: number,
    angle: number,
    scale: number,
    paperCol: string,
    runeCol: string,
    glowCol: string,
    trailLen = 0,
    alpha = 1,
    burning = false,
    t = 0,
  ): void {
    const g = this.ctx;
    g.save();
    g.globalAlpha = clamp01(alpha);
    g.translate(x, y);
    g.rotate(angle);

    const len = 18 * scale;
    const wid = 9.5 * scale;

    if (trailLen > 2) {
      const gr = g.createLinearGradient(-len - trailLen, 0, len * 0.3, 0);
      gr.addColorStop(0, 'rgba(0,0,0,0)');
      gr.addColorStop(0.65, glowCol + '88');
      gr.addColorStop(1, '#ffffffcc');
      g.fillStyle = gr;
      g.beginPath();
      g.moveTo(-len - trailLen, 0);
      g.lineTo(-len * 0.4, -wid * 0.72);
      g.lineTo(len * 0.5, 0);
      g.lineTo(-len * 0.4, wid * 0.72);
      g.closePath();
      g.fill();
    }

    // 符尾跃动燃烧烈焰（还原原版 burning 质感！）
    if (burning) {
      const fl = (6 + abs(sin(t * 24 + x * 0.1)) * 9) * scale;
      g.fillStyle = glowCol;
      g.beginPath();
      g.moveTo(-len * 0.5, -wid * 0.48);
      g.lineTo(-len * 0.5 - fl, -wid * 0.18);
      g.lineTo(-len * 0.5 - fl * 0.72, 0);
      g.lineTo(-len * 0.5 - fl * 1.05, wid * 0.22);
      g.lineTo(-len * 0.5, wid * 0.48);
      g.closePath();
      g.fill();
      g.fillStyle = '#fff7c8';
      g.beginPath();
      g.moveTo(-len * 0.5, -wid * 0.26);
      g.lineTo(-len * 0.5 - fl * 0.62, 0);
      g.lineTo(-len * 0.5, wid * 0.26);
      g.closePath();
      g.fill();
    }

    g.shadowColor = glowCol;
    g.shadowBlur = 11 * scale;
    g.fillStyle = '#150b0c';
    g.fillRect(-len * 0.5 - 1.5, -wid * 0.5 - 1.5, len + 3, wid + 3);
    g.fillStyle = paperCol;
    g.fillRect(-len * 0.5, -wid * 0.5, len, wid);

    g.shadowBlur = 0;
    g.fillStyle = '#fffbe0';
    g.fillRect(-len * 0.5, -wid * 0.5, len, 1.5);
    g.strokeStyle = runeCol;
    g.lineWidth = max(1.4, 1.85 * scale);
    g.beginPath();
    g.moveTo(len * 0.32, -wid * 0.32);
    g.lineTo(len * 0.32, wid * 0.32);
    g.moveTo(len * 0.16, -wid * 0.25);
    g.lineTo(-len * 0.02, wid * 0.25);
    g.lineTo(-len * 0.22, -wid * 0.25);
    g.lineTo(-len * 0.36, 0);
    g.stroke();
    g.restore();
  }

  /** 高清高耸滚动篆文符柱（专供 5 档 · 九宫封魔阵！） */
  private hdTalismanPillar(
    x: number,
    topY: number,
    botY: number,
    width: number,
    outerCol: string,
    coreCol: string,
    t: number,
    alpha = 1,
  ): void {
    const h = max(16, botY - topY);
    const hw = width * 0.5;
    const g = this.ctx;
    g.save();
    g.globalAlpha = clamp01(alpha);
    g.shadowColor = outerCol;
    g.shadowBlur = 14;
    g.fillStyle = '#071714';
    g.fillRect(x - hw - 2, topY - 2, width + 4, h + 4);
    g.fillStyle = outerCol;
    g.fillRect(x - hw, topY, width, h);
    g.shadowBlur = 0;
    g.fillStyle = coreCol;
    g.fillRect(x - hw * 0.58, topY + 4, width * 0.58, max(4, h - 8));

    // 柱内持续滚动的篆文符纹
    const step = 22;
    const scroll = (t * 88) % step;
    g.fillStyle = '#113a30';
    for (let ry = topY + 8 + scroll; ry < botY - 12; ry += step) {
      g.fillRect(x - hw * 0.45, ry, width * 0.45, 3.5);
      g.fillStyle = '#fff9cc';
      g.fillRect(x - 2, ry + 6, 4, 7);
      g.fillStyle = '#113a30';
    }
    // 顶部与底部金冠压边
    g.fillStyle = '#fffad6';
    g.fillRect(x - hw - 3, topY, width + 6, 4);
    g.fillRect(x - hw - 3, botY - 4, width + 6, 4);
    g.restore();
  }

  private hdLightning(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    outerCol: string,
    seed: number,
    width = 3.2,
    alpha = 1,
  ): void {
    const g = this.ctx;
    g.save();
    g.globalAlpha = clamp01(alpha);
    g.lineCap = 'round';
    g.lineJoin = 'round';
    const segs = 14;
    const pts: Array<[number, number]> = [[x0, y0]];
    const dx = x1 - x0;
    const dy = y1 - y0;
    const dist = Math.hypot(dx, dy) || 1;
    const nx = -dy / dist;
    const ny = dx / dist;
    for (let i = 1; i < segs; i++) {
      const f = i / segs;
      const jitter = sin(seed * 19.7 + i * 9.1) * 20 * sin(f * PI);
      pts.push([x0 + dx * f + nx * jitter, y0 + dy * f + ny * jitter]);
    }
    pts.push([x1, y1]);

    const strokePath = (c: string, lw: number, a: number) => {
      g.strokeStyle = c;
      g.lineWidth = lw;
      g.globalAlpha = clamp01(alpha * a);
      g.beginPath();
      pts.forEach(([px, py], idx) => (idx === 0 ? g.moveTo(px, py) : g.lineTo(px, py)));
      g.stroke();
    };
    strokePath(outerCol, width * 3.2, 0.36);
    strokePath(outerCol, width * 1.5, 0.85);
    strokePath('#ffffff', max(1.4, width * 0.6), 0.96);

    for (let b = 0; b < 2; b++) {
      const bi = 3 + b * 4;
      const [bx, by] = pts[bi];
      const ang = atan2(dy, dx) + (b ? 0.62 : -0.62);
      const bl = 34 + b * 14;
      g.strokeStyle = outerCol;
      g.lineWidth = 1.8;
      g.globalAlpha = clamp01(alpha * 0.65);
      g.beginPath();
      g.moveTo(bx, by);
      g.lineTo(bx + cos(ang) * bl * 0.55, by + sin(ang) * bl * 0.55 + 8);
      g.lineTo(bx + cos(ang) * bl, by + sin(ang) * bl);
      g.stroke();
    }
    g.restore();
  }

  private drawDharmaWheel(cx: number, cy: number, r: number, rot: number, alpha = 1): void {
    if (r <= 4 || alpha <= 0.01) return;
    const g = this.ctx;
    g.save();
    g.globalAlpha = clamp01(alpha);
    g.translate(cx, cy);
    g.rotate(rot);

    this.glow(0, 0, r * 1.2, '#ffd24d', 0.32);
    g.strokeStyle = '#ffe588';
    g.lineWidth = 3.0;
    g.beginPath();
    g.arc(0, 0, r, 0, TAU);
    g.stroke();
    g.strokeStyle = '#fff8cf';
    g.lineWidth = 1.5;
    g.beginPath();
    g.arc(0, 0, r * 0.86, 0, TAU);
    g.stroke();
    g.strokeStyle = '#ffbf47';
    g.lineWidth = 1.8;
    g.beginPath();
    g.arc(0, 0, r * 0.56, 0, TAU);
    g.stroke();

    for (let i = 0; i < 16; i++) {
      const a = (i * TAU) / 16;
      const major = i % 2 === 0;
      g.strokeStyle = major ? '#fff6c8' : '#ffd25e';
      g.lineWidth = major ? 2.2 : 1.2;
      g.beginPath();
      g.moveTo(cos(a) * r * 0.56, sin(a) * r * 0.56);
      g.lineTo(cos(a) * r * (major ? 1.16 : 1.05), sin(a) * r * (major ? 1.16 : 1.05));
      g.stroke();
      if (major) {
        g.fillStyle = '#fffbe0';
        g.beginPath();
        g.arc(cos(a) * r * 0.93, sin(a) * r * 0.93, 2.6, 0, TAU);
        g.fill();
      }
    }
    g.restore();
  }

  /** 实绘鎏金镶边像素古卷「敕令」镇魔神符（替代旧版程序化红框，全境界通用！） */
  private drawHDEdictSeal(cx: number, cy: number, halfW: number, halfH: number, alpha: number): void {
    const g = this.ctx;
    const edict = this.textures.rawImages.xuanfuRealms.edict;
    const h = halfH * 2.25;
    const aspect = edict?.naturalWidth && edict?.naturalHeight ? edict.naturalWidth / edict.naturalHeight : 168 / 276;
    const w = max(halfW * 1.9, h * aspect);

    g.save();
    g.globalAlpha = clamp01(alpha);
    this.glow(cx, cy, max(w, h) * 0.92, '#ffca4a', 0.62 * alpha);

    if (edict?.naturalWidth) {
      g.shadowColor = '#ffd452';
      g.shadowBlur = 22;
      g.drawImage(edict, cx - w * 0.5, cy - h * 0.5, w, h);
      g.shadowBlur = 0;
    } else {
      const x0 = cx - halfW;
      const y0 = cy - halfH;
      g.fillStyle = '#ffe178';
      g.fillRect(x0, y0, halfW * 2, halfH * 2);
      g.fillStyle = '#cf2a38';
      g.fillRect(x0 + 6, y0 + 6, halfW * 2 - 12, halfH * 2 - 12);
    }
    g.restore();
  }

  /** 绘制高悬于敌方上方（安全避开右上血条框）的化神悬浮仙山助威/压顶 */
  private drawHuashenIslandAssist(
    u: number,
    hx: number,
    hy: number,
    ex: number,
    targetY: number,
    maxScale: number,
    withBeam: boolean,
    beamCol = '255, 204, 68',
  ): void {
    const island = this.textures.rawImages.xuanfuRealms.island;
    if (!island?.naturalWidth || u < 0.06 || u > 0.88) return;
    const g = this.ctx;
    const fly = clamp01((u - 0.06) / 0.30);
    const easeFly = 1 - (1 - fly) ** 3;
    const slam = clamp01((u - 0.40) / 0.14);
    const fade = u > 0.68 ? 1 - clamp01((u - 0.68) / 0.20) : 1;

    const startX = hx + 102;
    const startY = hy - 144;
    const ix = startX + easeFly * (ex - startX);
    const iy = startY + easeFly * (targetY - startY) - sin(easeFly * PI) * 40 + slam * 8;
    const sc = 0.88 + easeFly * (maxScale - 0.88);

    g.save();
    g.globalAlpha = fade;
    if (fly < 0.92) {
      const trailPts: Array<[number, number]> = [];
      for (let i = 0; i <= 14; i++) {
        const tf = max(0, fly - (1 - i / 14) * 0.28);
        const ef = 1 - (1 - tf) ** 3;
        trailPts.push([startX + ef * (ex - startX), startY + ef * (targetY - startY) - sin(ef * PI) * 40 + 14]);
      }
      this.flowingRibbon(trailPts, '#ffbf3f', '#fff8d4', 14, 0.8 * fade);
    }

    if (withBeam && u > 0.32) {
      const bEnv = clamp01((u - 0.32) / 0.12) * fade;
      const halfW = 64 * sc * 0.65;
      const top = max(0, iy + 22 * sc);
      const gr = g.createLinearGradient(ex - halfW * 1.3, 0, ex + halfW * 1.3, 0);
      gr.addColorStop(0, `rgba(${beamCol}, 0)`);
      gr.addColorStop(0.25, `rgba(${beamCol}, ${0.38 * bEnv})`);
      gr.addColorStop(0.5, `rgba(255, 252, 224, ${0.72 * bEnv})`);
      gr.addColorStop(0.75, `rgba(${beamCol}, ${0.38 * bEnv})`);
      gr.addColorStop(1, `rgba(${beamCol}, 0)`);
      g.fillStyle = gr;
      g.fillRect(ex - halfW * 1.3, top, halfW * 2.6, 340 - top);
    }

    this.glow(ix, iy, 82 * sc, '#ffd452', 0.68);
    g.translate(ix, iy);
    g.scale(sc, sc);
    g.drawImage(island, -island.width * 0.5, -island.height * 0.5);
    g.restore();
  }

  // ===================== 1. 境界底幕氛围 =====================

  private drawArenaBackdropMood(rt: number, tier: number, u: number, t: number, hx: number, hy: number): void {
    const g = this.ctx;
    const env = sin(clamp01(u / 0.90) * PI);
    if (rt === 1) {
      if (tier >= 4) {
        g.fillStyle = `rgba(4, 24, 34, ${0.24 * env})`;
        g.fillRect(0, 0, HD_W, HD_H);
      }
    } else if (rt === 2) {
      g.fillStyle = `rgba(6, 10, 32, ${(0.20 + tier * 0.03) * env})`;
      g.fillRect(0, 0, HD_W, HD_H);
      this.glow(hx + 76, hy - 140, 180, '#ffd45b', 0.22 * env);
    } else {
      // 化神：按档位强度压暗天幕 + 背后巨型千辐金轮 + 脚下扩散金阵
      g.fillStyle = `rgba(14, 5, 24, ${(0.26 + tier * 0.04) * env})`;
      g.fillRect(0, 0, HD_W, HD_H);
      const ar = 135 + env * (85 + tier * 16);
      this.ellipseRing(hx, hy + 4, ar, ar * 0.16, '#ffe074', 2.4, 0.66 * env);
      this.ellipseRing(hx, hy + 4, ar * 0.72, ar * 0.11, '#fff6c8', 1.6, 0.58 * env);
      this.drawDharmaWheel(hx - 6, hy - 150, 128 + tier * 11 + env * 24, t * 1.05, (0.44 + tier * 0.04) * env);
    }
  }

  // ===================== 2. 无缝零黑条高清拆区骨骼角色 =====================

  /** 绘制视频剥离的纯发光 Additive 叠加层（筑基青风旋涡 / 化神背后千辐金轮万丈光），天生零黑边、零污染人物 */
  private drawAdditiveFxSheet(
    fx: { img: HTMLImageElement; meta: { cols: number; frames: number; frameW: number; frameH: number; fps: number } } | undefined,
    frameFloat: number,
    cx: number,
    cy: number,
    drawW: number,
    drawH: number,
    alpha: number,
  ): void {
    if (!fx?.img?.naturalWidth || alpha <= 0.01) return;
    const { img, meta } = fx;
    const idx = ((floor(frameFloat) % meta.frames) + meta.frames) % meta.frames;
    const col = idx % meta.cols;
    const row = floor(idx / meta.cols);
    const g = this.ctx;
    g.save();
    g.globalCompositeOperation = 'lighter';
    g.globalAlpha = clamp01(alpha);
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    g.drawImage(
      img,
      col * meta.frameW,
      row * meta.frameH,
      meta.frameW,
      meta.frameH,
      cx - drawW * 0.5,
      cy - drawH * 0.5,
      drawW,
      drawH,
    );
    g.restore();
  }

  private drawArticulatedHero(rt: number, p: HDRenderParams, hx: number, hy: number): void {
    const realms = this.textures.rawImages.xuanfuRealms;
    const casting = p.slash > 0.05 || p.forceCastPose;
    const castAmt = p.forceCastPose ? 0.85 : p.slash;
    const img = casting ? realms.cast[rt] : realms.idle[rt];
    if (!img?.naturalWidth) return;

    const g = this.ctx;
    const t = p.t;
    const drawX = hx - p.hurt * 14;
    const drawY = hy;

    const windBoost = 1 + castAmt * 1.15 + (rt - 1) * 0.25;
    // 严格锁定人物净高：breathLift 仅做极其轻微的 2px 自然呼吸，绝不改变人物整体尺度
    const breathLift = sin(t * 2.9) * 2.2 - castAmt * 1.8 + p.hurt * 2.6;
    const upperSway = sin(t * 2.2) * 1.0;
    const swayScreen = upperSway * HERO_SCALE;
    const liftScreen = breathLift * HERO_SCALE;

    // 2a. 身后层流动长飘带与境界法相（化神背后叠加 12fps 视频纯金轮万丈光芒，零黑洞零挡脸！）
    this.drawHeroBackFX(rt, t, drawX, drawY, casting, castAmt, swayScreen, liftScreen, p.u, p.actionDuration ?? 1.65);

    // 对比旧版 tao.png 虚影
    if (p.showOldGhost) {
      const oldImg = casting ? this.textures.rawImages.taoCast : this.textures.rawImages.tao;
      if (oldImg?.naturalWidth) {
        g.save();
        g.globalAlpha = 0.34;
        g.imageSmoothingEnabled = false;
        const ow = oldImg.width * SX;
        const oh = oldImg.height * SY;
        g.drawImage(oldImg, drawX - ow * 0.5, drawY - oh, ow, oh);
        g.restore();
      }
    }

    // 2b. 绝对零黑条无缝高清动态骨骼（全宽连续水平分段，零竖向切缝、每段重叠 +2px，数学上杜绝任何黑条闪烁！）：
    //   • 上半身/头冠/光环 (sy: 0..204)：整块平稳呼吸起伏（五官、眼睛、化神光环 100% 锐利零扭曲）
    //   • 腰部至下摆衣袍与低垂飘带 (sy: 202..292)：全宽 3px 连续水平分段，腰部无缝衔接呼吸、中下摆迎风摇曳、靴口收敛归零
    //   • 底部双靴与化神脚阵基座 (sy: 290..360)：100% 钉死地面绝不悬空不滑移！
    g.save();
    g.translate(drawX, drawY);
    g.scale(HERO_SCALE, HERO_SCALE);
    g.translate(-HERO_FOOT_X, -HERO_FOOT_Y);

    const waistY = 202;
    const bootY = 292;

    // 1) 底部双靴与化神脚阵基座 (sy: 290..360)：100% 钉死地面（向上多覆盖 2px 杜绝脚踝缝）
    g.drawImage(img, 0, bootY - 2, 480, 360 - (bootY - 2), 0, bootY - 2, 480, 360 - (bootY - 2));

    // 2) 下摆衣袍与低垂飘带区 (sy: 202..292)：全宽 0..480 连续分段 + 每条高度重叠 +2.0px，零黑条、真飘摆！
    const stripH = 3;
    const skirtSpan = bootY - waistY;
    for (let sy = waistY; sy < bootY; sy += stripH) {
      const sh = min(stripH, bootY - sy);
      const f0 = (sy - waistY) / skirtSpan;
      const f1 = (sy + sh - waistY) / skirtSpan;
      const y0 = sy + breathLift * (1 - f0);
      const y1 = sy + sh + breathLift * (1 - f1);
      const hemBell = sin(((f0 + f1) * 0.5) * PI);
      const xShift = upperSway * (1 - f0) + sin(t * 4.5 - f0 * 3.2) * (4.4 * windBoost * hemBell) - castAmt * 5.0 * hemBell;
      g.drawImage(img, 0, sy, 480, sh, xShift, y0, 480, max(1, y1 - y0) + 2.0);
    }

    // 3) 上身躯干、肩袖、发冠与光环 (sy: 0..204)：整块平稳呼吸起伏，与下摆区在 waistY 重叠 2px 严丝合缝！
    g.drawImage(img, 0, 0, 480, waistY + 2, upperSway, breathLift, 480, waistY + 2);

    // 受击高光闪帧
    if (p.hurt > 0.08) {
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = p.hurt * 0.36;
      g.drawImage(img, 0, 0);
    }
    g.restore();

    // 2c. 身前层立体长飘带、独立旋转金丹、悬浮仙山与上升灵尘（锚点与实绘上身 0.0px 严丝合缝）
    this.drawHeroFrontFX(rt, t, drawX, drawY, casting, castAmt, p.actionActive && !p.forceCastPose, swayScreen, liftScreen);
  }

  private drawHeroBackFX(
    rt: number,
    t: number,
    hx: number,
    hy: number,
    casting: boolean,
    castAmt: number,
    swayScreen: number,
    liftScreen: number,
    actionU = -1,
    actionDur = 1.65,
  ): void {
    const g = this.ctx;
    const realms = this.textures.rawImages.xuanfuRealms;
    g.save();
    g.fillStyle = 'rgba(4, 10, 22, 0.56)';
    g.beginPath();
    g.ellipse(hx, hy + 2, rt === 3 ? 86 : 56, 9, 0, 0, TAU);
    g.fill();
    g.restore();

    if (rt === 1) {
      this.glow(hx, hy - 96, casting ? 92 : 68, '#6ef0ff', casting ? 0.34 : 0.18 + sin(t * 2.8) * 0.05);
      // 筑基背后层：叠加 16fps 纯青色御风旋涡（Additive 透明发光，零黑边）
      this.drawAdditiveFxSheet(realms.fxWind, t * (casting ? 22 : 16), hx + 4, hy - 82, 228, 242, casting ? 0.85 : 0.65);
      for (let k = 0; k < 2; k++) {
        const pts: Array<[number, number]> = [];
        for (let i = 0; i <= 18; i++) {
          const f = i / 18;
          pts.push([
            hx + 28 - f * (132 + castAmt * 40),
            hy - 125 + k * 42 + sin(f * 5.2 - t * (3.6 + k * 0.7) + k * 2.1) * (24 + castAmt * 14),
          ]);
        }
        this.flowingRibbon(pts, k === 0 ? '#5cecff' : '#9ff5ff', k === 0 ? '#e8fcff' : '#fff5cf', k === 0 ? 5.2 : 3.6, 0.78);
      }
    } else if (rt === 2) {
      this.glow(hx, hy - 102, casting ? 108 : 78, '#ffd45b', casting ? 0.36 : 0.2);
      this.glow(hx - 14, hy - 90, 68, '#5ceeff', 0.18);
      for (let k = 0; k < 2; k++) {
        const pts: Array<[number, number]> = [];
        for (let i = 0; i <= 20; i++) {
          const f = i / 20;
          pts.push([
            hx + 40 - f * (162 + castAmt * 46),
            hy - 134 + k * 54 + sin(f * 5.8 - t * (4.1 + k * 0.5) + k * PI) * (28 + castAmt * 16),
          ]);
        }
        this.flowingRibbon(pts, k === 0 ? '#ffbf42' : '#5ceeff', k === 0 ? '#fff6cc' : '#dcfaff', k === 0 ? 6.2 : 4.4, 0.86);
      }
    } else {
      const pulse = 0.5 + 0.5 * sin(t * 3.4);
      this.glow(hx, hy + 2, 128, '#ffca4d', 0.34 + pulse * 0.14 + castAmt * 0.18);
      this.ellipseRing(hx, hy + 3, 98 + pulse * 6 + castAmt * 18, 17 + castAmt * 3, '#ffe27c', 2.4, 0.78);
      this.ellipseRing(hx, hy + 3, 124 + castAmt * 28, 22 + castAmt * 4, '#ffbf47', 1.6, 0.55);
      for (let i = 0; i < 12; i++) {
        const a = t * 1.4 + (i * TAU) / 12;
        g.fillStyle = i % 2 ? '#fffad4' : '#ffcf54';
        g.fillRect(hx + cos(a) * (108 + castAmt * 18) - 2, hy + 3 + sin(a) * 19 - 2, 4, 4);
      }
      // 精准对齐实测化神背环中心 (-12, -165)：叠加视频剥离的 12fps 千辐金轮万丈光芒（仅在背后层发光，零挡脸零黑洞！）
      const wheelFxFrame = casting && actionU >= 0
        ? clamp01(actionU / max(0.4, actionDur * 0.75)) * 23
        : t * (casting ? 14 : 7);
      this.drawAdditiveFxSheet(
        realms.fxWheelBurst,
        wheelFxFrame,
        hx - 12 + swayScreen,
        hy - 160 + liftScreen,
        casting ? 215 : 185,
        casting ? 215 : 185,
        casting ? 0.92 : 0.42 + pulse * 0.14,
      );
      this.drawDharmaWheel(hx - 12 + swayScreen, hy - 165 + liftScreen, 44 + castAmt * 9, t * 0.85, 0.52 + pulse * 0.16 + castAmt * 0.22);
      for (let k = 0; k < 3; k++) {
        const pts: Array<[number, number]> = [];
        for (let i = 0; i <= 22; i++) {
          const f = i / 22;
          pts.push([
            hx + 52 - f * (195 + k * 14 + castAmt * 55),
            hy - 152 + k * 48 + sin(f * 6.0 - t * (4.4 + k * 0.45) + k * 2.1) * (30 + castAmt * 18),
          ]);
        }
        this.flowingRibbon(pts, k === 1 ? '#fff0c4' : '#ffbd3c', k === 1 ? '#ffffff' : '#fff7cc', k === 0 ? 7.0 : 5.0, 0.88);
      }
    }
  }

  private drawHeroFrontFX(
    rt: number,
    t: number,
    hx: number,
    hy: number,
    casting: boolean,
    castAmt: number,
    isLaunchingSpell: boolean,
    swayScreen: number,
    liftScreen: number,
  ): void {
    const g = this.ctx;
    const realms = this.textures.rawImages.xuanfuRealms;

    if (rt === 1) {
      const frontPts: Array<[number, number]> = [];
      for (let i = 0; i <= 14; i++) {
        const f = i / 14;
        frontPts.push([hx - 46 + f * 102, hy - 68 - f * 48 + sin(f * 4.5 - t * 4.4) * (14 + castAmt * 8)]);
      }
      this.flowingRibbon(frontPts, '#66f2ff', '#ffffff', 3.4, 0.56);
      for (let i = 0; i < 6; i++) {
        const ang = t * 2.2 + (i * TAU) / 6;
        if (sin(ang) > 0) {
          g.fillStyle = i % 2 ? '#aef4ff' : '#fff3be';
          g.fillRect(hx + cos(ang) * 56, hy - 35 - ((t * 42 + i * 28) % 120), 4, 4);
        }
      }
      if (casting) {
        // 精准对齐实测筑基剑指尖 (+55, -146) 并与上身呼吸同频
        const fx = hx + 55 + swayScreen;
        const fy = hy - 146 + liftScreen;
        this.glow(fx, fy, 36 + castAmt * 20, '#6df4ff', 0.78);
        this.magicCircle(fx, fy, 16 + castAmt * 14, t * 4.5, '#b8fcff', 0.85, 1.8);
      }
    } else if (rt === 2) {
      // 精准对齐实测元婴待机金丹中心 (+49, -144) 与施法掌前金丹 (+84, -145)，并严格同步上身呼吸位移零错位！
      const ox = hx + (casting ? 84 : 49) + swayScreen;
      const oy = hy - (casting ? 145 : 144) + liftScreen + (casting ? sin(t * 3.8) * 4.5 - castAmt * 4 : 0);
      const orbScale = 0.82 * (1 + sin(t * 6.5) * 0.04 + (casting ? castAmt * 0.24 : 0));

      this.glow(ox, oy, 44 + castAmt * 28, '#ffd24d', 0.48 + castAmt * 0.24);
      const rot1 = -0.32 + sin(t * 2.2) * 0.14;
      const rot2 = 0.50 - sin(t * 2.6) * 0.14;
      this.ellipseRing(ox, oy, 32 * orbScale, 11 * orbScale, '#ffe794', 1.9, 0.82, rot1);
      this.ellipseRing(ox, oy, 26 * orbScale, 9.5 * orbScale, '#78f4ff', 1.5, 0.72, rot2);

      if (casting && realms.orb?.naturalWidth) {
        g.save();
        g.translate(ox, oy);
        g.scale(orbScale, orbScale);
        g.drawImage(realms.orb, -realms.orb.width * 0.5, -realms.orb.height * 0.5);
        g.restore();
      }
      // 4 颗绕丹星粒严格贴合倾斜星轨曲线运行！
      for (let i = 0; i < 4; i++) {
        const useSecond = i >= 2;
        const a = t * (useSecond ? -4.4 : 4.8) + (i % 2) * PI;
        const rx = (useSecond ? 26 : 32) * orbScale;
        const ry = (useSecond ? 9.5 : 11) * orbScale;
        const rot = useSecond ? rot2 : rot1;
        const lx = cos(a) * rx;
        const ly = sin(a) * ry;
        const sx = ox + lx * cos(rot) - ly * sin(rot);
        const sy = oy + lx * sin(rot) + ly * cos(rot);
        g.fillStyle = useSecond ? '#8ef6ff' : '#fffce0';
        g.fillRect(sx - 2, sy - 2, 4, 4);
      }
    } else {
      // 精准对齐实测化神待机仙山 (+49, -148) 与施法仙山 (+96, -146)
      const ix = hx + (casting ? 96 : 49) + swayScreen;
      const iy = hy - (casting ? 146 : 148) + liftScreen + (casting ? sin(t * 2.6) * 5.0 - castAmt * 10 : 0);
      if (!casting) {
        this.glow(ix, iy, 38, '#ffd456', 0.34 + sin(t * 3.8) * 0.08);
      }
      if (casting && !isLaunchingSpell && realms.island?.naturalWidth) {
        const sc = 0.86 * (1 + sin(t * 4.0) * 0.04 + castAmt * 0.12);
        this.glow(ix, iy, 64 + castAmt * 26, '#ffd456', 0.55 + castAmt * 0.22);
        g.save();
        g.translate(ix, iy);
        g.scale(sc, sc);
        g.drawImage(realms.island, -realms.island.width * 0.5, -realms.island.height * 0.5);
        g.restore();
        g.save();
        g.strokeStyle = 'rgba(255, 236, 152, 0.55)';
        g.lineWidth = 1.6;
        for (let k = -2; k <= 2; k++) {
          g.beginPath();
          g.moveTo(ix + k * 11, iy + 22);
          g.lineTo(ix + k * 14, iy + 46 + sin(t * 6 + k) * 6);
          g.stroke();
        }
        g.restore();
      }
      for (let i = 0; i < 12; i++) {
        const ang = t * 1.8 + (i * TAU) / 12;
        const sz = i % 3 === 0 ? 4.5 : 3;
        g.fillStyle = i % 3 === 0 ? '#ffffff' : i % 2 ? '#ffe684' : '#ffbf42';
        g.fillRect(hx + cos(ang) * (64 + (i % 3) * 24) - sz * 0.5, hy - 18 - ((t * 52 + i * 26) % 210) - sz * 0.5, sz, sz);
      }
    }
  }

  // ===================== 3. 4/5/6 档各自独立时停（完整继承原版全部精髓 + 筑基/元婴/化神三阶华丽升级！） =====================

  private drawHDStill(rt: number, tier: number, now: number, start: number, duration: number): void {
    const g = this.ctx;
    const v = clamp01((now - start) / duration);
    const p = clamp01(v * 2.55);
    const q = 1 - (1 - p) ** 4;
    const cx = HD_W * 0.5;
    const cy = HD_H * 0.55;
    const t = now / 1000;

    g.save();
    if (tier === 4) {
      // 4 档 · 太虚镇符时停：
      // 完整保留原版 3 层发光星盘环 + 12 大时标 + 60 细刻度 + 12 颗发光十字星芒 + {8/3}八芒星阵 + 双指针表芯 + 每张燃焰镇符连星链 + 结尾横贯破空光刃，
      // 并按 筑基(青风双环14符) → 元婴(金丹表芯+3D星轨18符+电链) → 化神(千辐金轮+仙山虚影+24燃焰神符) 逐阶爆裂升级！
      g.fillStyle = rt === 3 ? 'rgba(6, 20, 48, 0.78)' : 'rgba(2, 24, 54, 0.74)';
      g.fillRect(0, 0, HD_W, HD_H);
      this.glow(cx, cy, (280 + rt * 60) * q, '#0b93c8', 0.72);
      if (rt >= 2) this.glow(cx, cy, 175 * q, '#ffd45b', 0.34);

      const cyan = '#91f5ef';
      const gold = '#ffdd84';
      const r = (128 + rt * 14) * q;

      // 化神先铺背后巨型旋转千辐金轮 + 仙山虚影
      if (rt === 3) {
        this.drawDharmaWheel(cx, cy, r * 1.48, t * 0.85, 0.58);
      }

      // 3 层发光同心星盘环 + 繁复 {8/3} 八芒星阵
      this.ellipseRing(cx, cy, r + 18, r + 18, cyan, 3.2, 0.94);
      this.ellipseRing(cx, cy, r, r, '#fff7bf', 2.6, 0.98);
      this.ellipseRing(cx, cy, r * 0.69, r * 0.69, '#84eef9', 1.8, 0.72);
      this.magicCircle(cx, cy, r * 0.84, -q * PI * 0.55, '#5cccf2', 0.92, 2.2);
      if (rt >= 2) {
        this.magicCircle(cx, cy, r * 0.54, q * PI * 0.8, gold, 0.72, 1.8);
      }

      // 60 格精细时钟刻度 + 12 处粗金时标 + 外圈 12 颗发光十字星芒！
      g.save();
      for (let j = 0; j < 60; j++) {
        const a = (TAU * j) / 60 - PI * 0.5;
        const major = j % 5 === 0;
        g.strokeStyle = major ? gold : 'rgba(145, 245, 239, 0.45)';
        g.lineWidth = major ? 3.2 : 1.2;
        const inner = major ? r - 18 : r - 8;
        g.beginPath();
        g.moveTo(cx + r * cos(a), cy + r * sin(a));
        g.lineTo(cx + inner * cos(a), cy + inner * sin(a));
        g.stroke();
        if (major) {
          this.hdSparkle(cx + (r + 16) * cos(a), cy + (r + 16) * sin(a), 7 + rt * 1.5, gold, 0.92);
        }
      }
      g.restore();

      // 太虚时钟双指针 + 耀目金白表芯（元婴期升级为旋转金丹核+3D倾斜双星环！）
      g.save();
      g.lineCap = 'round';
      g.shadowColor = cyan;
      g.shadowBlur = 12;
      g.strokeStyle = cyan;
      g.lineWidth = 4.2;
      g.beginPath();
      g.moveTo(cx, cy);
      g.lineTo(cx + cos(q * PI * 2 - PI * 0.5) * (r * 0.82), cy + sin(q * PI * 2 - PI * 0.5) * (r * 0.82));
      g.stroke();
      g.shadowColor = gold;
      g.strokeStyle = gold;
      g.lineWidth = 3.8;
      g.beginPath();
      g.moveTo(cx, cy);
      g.lineTo(cx + cos(q * 0.48 + 0.23) * (r * 0.56), cy + sin(q * 0.48 + 0.23) * (r * 0.56));
      g.stroke();
      g.restore();

      if (rt >= 2) {
        const orb = this.textures.rawImages.xuanfuRealms.orb;
        this.ellipseRing(cx, cy, r * 0.92, r * 0.30, gold, 2.2, 0.78, -0.25 + v * 0.6);
        this.ellipseRing(cx, cy, r * 0.92, r * 0.30, cyan, 1.8, 0.72, 0.25 - v * 0.6);
        if (rt === 2 && orb?.naturalWidth) {
          g.save();
          g.translate(cx, cy);
          g.scale(1.45 * q, 1.45 * q);
          g.drawImage(orb, -orb.width * 0.5, -orb.height * 0.5);
          g.restore();
        }
      }
      g.fillStyle = '#ffc353';
      g.beginPath();
      g.arc(cx, cy, 12, 0, TAU);
      g.fill();
      g.fillStyle = '#fffce0';
      g.beginPath();
      g.arc(cx, cy, 6.5, 0, TAU);
      g.fill();

      // 左右成排燃焰悬停镇符 + 发光能量星链（筑基 14 / 元婴 18 / 化神 24 张！）
      const perSide = 5 + rt * 2;
      for (let i = 0; i < perSide * 2; i++) {
        const left = i < perSide;
        const j = i % perSide;
        const mid = (perSide - 1) * 0.5;
        const dx = (left ? -1 : 1) * (232 + abs(j - mid) * 34 + (1 - q) * 230);
        const dy = (j - mid) * (232 / max(4, perSide));
        const sx = cx + dx;
        const sy = cy + dy;

        g.save();
        g.strokeStyle = rt === 3 && j % 2 === 0 ? 'rgba(255, 224, 116, 0.45)' : 'rgba(102, 220, 234, 0.42)';
        g.lineWidth = 1.8;
        g.beginPath();
        g.moveTo(cx, cy);
        g.lineTo(sx, sy);
        g.stroke();
        g.restore();

        if (rt >= 2 && j % 3 === 0 && v > 0.25) {
          this.hdLightning(cx, cy, sx, sy, rt === 3 ? gold : cyan, v * 16 + i, 1.8, 0.52);
        }

        this.hdTalisman(
          sx, sy, atan2(-dy, -dx), 1.08 + rt * 0.08,
          '#ffe68c', '#d43628', rt === 3 ? gold : cyan,
          48 * (1 - q), 1, true, t,
        );
      }

      // 结尾 80%~100%：耀眼中心爆发 + 横贯 1338px 全屏破空光刃！
      if (v > 0.80) {
        const n = (v - 0.80) / 0.20;
        this.glow(cx, cy, 360 * n, '#59eaff', 0.95 * n);
        g.save();
        g.globalCompositeOperation = 'lighter';
        g.fillStyle = `rgba(162, 249, 255, ${0.72 * n})`;
        g.fillRect(cx - 660 * n, cy - 10 * n, 1320 * n, 20 * n);
        g.fillStyle = `rgba(255, 255, 255, ${0.95 * n})`;
        g.fillRect(cx - 640 * n, cy - 3.5 * n, 1280 * n, 7 * n);
        g.restore();
      }
    } else if (tier === 5) {
      // 5 档 · 九宫封魔阵时停：
      // 完整保留原版翡翠鎏金氛围 + 3 层厚实同心环 + 双层逆转 {8/3} 八芒星阵 + 9 向翡翠连线 + 竖立燃焰巨符，
      // 并按 筑基(9巨符+翠风飘带) → 元婴(金丹镇眼+18双环燃焰巨符+雷链) → 化神(千辐金轮+仙山虚影+27燃焰巨符+9道翠金光柱) 升级！
      g.fillStyle = 'rgba(5, 24, 21, 0.80)';
      g.fillRect(0, 0, HD_W, HD_H);
      this.glow(cx, cy, (340 + rt * 65) * q, '#d48a24', 0.56);
      this.glow(cx, cy, (230 + rt * 50) * q, '#38e8a8', 0.58);

      const gold = '#ffe074';
      const jade = '#7affc9';
      const r = (138 + rt * 15) * q;

      if (rt === 3) {
        this.drawDharmaWheel(cx, cy, r * 1.48, t * 0.78, 0.62);
      }

      // 3 层发光翡翠鎏金环 + 双层逆转 {8/3} 星阵
      this.ellipseRing(cx, cy, r + 26, r + 26, gold, 3.6, 0.94);
      this.ellipseRing(cx, cy, r + 15, r + 15, jade, 2.8, 0.92);
      this.ellipseRing(cx, cy, r, r, '#fff8c9', 2.4, 0.96);
      this.magicCircle(cx, cy, r * 0.94, q * PI * 0.7, gold, 0.94, 2.6);
      this.magicCircle(cx, cy, r * 0.64, -q * PI * 1.15, jade, 0.9, 2.2);

      // 外圈 9 颗九宫方位发光星芒
      for (let i = 0; i < 9; i++) {
        const a = (TAU * i) / 9 - PI * 0.5 + v * 0.4;
        this.hdSparkle(cx + cos(a) * (r + 26), cy + sin(a) * (r + 26), 8 + rt * 1.5, i % 2 ? gold : jade, 0.9);
      }

      if (rt === 2) {
        const orb = this.textures.rawImages.xuanfuRealms.orb;
        if (orb?.naturalWidth) {
          g.save();
          g.translate(cx, cy);
          g.scale(1.65 * q, 1.65 * q);
          g.drawImage(orb, -orb.width * 0.5, -orb.height * 0.5);
          g.restore();
        }
      } else if (rt === 3) {
        const island = this.textures.rawImages.xuanfuRealms.island;
        if (island?.naturalWidth) {
          g.save();
          g.globalAlpha = 0.85 * q;
          g.translate(cx, cy - 86 * q);
          g.scale(1.9 * q, 1.9 * q);
          g.drawImage(island, -island.width * 0.5, -island.height * 0.5);
          g.restore();
        }
      }

      // 筑基 9 / 元婴 18 / 化神 27 张燃焰竖立环阵巨符！
      const total = rt * 9;
      for (let i = 0; i < total; i++) {
        const ringLayer = floor(i / 9);
        const idx = i % 9;
        const dir = ringLayer % 2 === 0 ? 1 : -1;
        const a = (TAU * idx) / 9 - PI * 0.5 + v * 0.45 * dir + ringLayer * 0.35;
        const rx = (278 + ringLayer * 112) + (1 - q) * 190;
        const ry = 98 + ringLayer * 34;
        const sx = cx + cos(a) * rx;
        const sy = cy + sin(a) * ry;

        g.save();
        g.strokeStyle = ringLayer === 0 ? 'rgba(122, 255, 201, 0.48)' : 'rgba(255, 224, 116, 0.34)';
        g.lineWidth = ringLayer === 0 ? 2.0 : 1.4;
        g.beginPath();
        g.moveTo(cx, cy);
        g.lineTo(sx, sy);
        g.stroke();
        g.restore();

        // 化神期 9 处主方位落下竖直翠金光束
        if (rt === 3 && ringLayer === 0 && v > 0.25) {
          const bAlpha = min(0.32, (v - 0.25) * 0.6);
          g.fillStyle = idx % 2 ? `rgba(255, 224, 116, ${bAlpha})` : `rgba(122, 255, 201, ${bAlpha})`;
          g.fillRect(sx - 6, 0, 12, HD_H);
        }
        // 元婴期向内圈 9 符放出翡翠金电链
        if (rt === 2 && ringLayer === 0 && idx % 2 === 0 && v > 0.25) {
          this.hdLightning(cx, cy, sx, sy, idx % 4 === 0 ? gold : jade, v * 15 + idx, 2.0, 0.58);
        }

        this.hdTalisman(
          sx, sy, PI * 0.5, ringLayer === 0 ? 1.32 : 1.0,
          i % 2 ? '#ffe480' : '#a6ffdf', i % 2 ? '#c42e22' : '#186b54',
          i % 2 ? gold : jade, 0, 1, true, t,
        );
      }

      if (v > 0.80) {
        const n = (v - 0.80) / 0.20;
        this.glow(cx, cy, 420 * n, '#7affc9', 0.85 * n);
        this.ellipseRing(cx, cy, 120 + 480 * n, 50 + 180 * n, gold, 6 * n, n);
      }
    } else {
      // 6 档 · 万符归墟时停：
      // 完整保留原版紫金黑幕 + 3 层紫/金/青发光大环 + 双层逆转 {8/3} 星阵 + 双侧贯空天雷 + 内圈五行燃焰巨符 + 外圈燃焰紫金神符 + 中心「敕」印 + 结尾 74%~100% 标志性斜向撕裂全屏紫金巨斩！
      g.fillStyle = 'rgba(11, 4, 25, 0.84)';
      g.fillRect(0, 0, HD_W, HD_H);
      this.glow(cx, cy, (370 + rt * 70) * q, '#a62eff', 0.65);
      this.glow(cx, cy, (240 + rt * 55) * q, '#ffbf47', 0.58);

      const violet = '#f3a2ff';
      const gold = '#ffe074';
      const cyan = '#8ff8ff';
      const r = (132 + rt * 16) * q;

      if (rt === 3) {
        this.drawDharmaWheel(cx, cy, r * 1.52, t * 0.95, 0.72);
        const island = this.textures.rawImages.xuanfuRealms.island;
        if (island?.naturalWidth) {
          g.save();
          g.globalAlpha = 0.8 * q;
          g.translate(cx, cy - 92 * q);
          g.scale(2.0 * q, 2.0 * q);
          g.drawImage(island, -island.width * 0.5, -island.height * 0.5);
          g.restore();
        }
      }

      // 3 层霓虹发光环 + 双层逆转 {8/3} 星阵
      this.ellipseRing(cx, cy, r + 26, r + 26, violet, 3.6, 0.95);
      this.ellipseRing(cx, cy, r + 15, r + 15, gold, 3.0, 0.94);
      this.ellipseRing(cx, cy, r + 4, r + 4, cyan, 2.4, 0.92);
      this.magicCircle(cx, cy, r * 0.96, q * PI, violet, 0.94, 2.6);
      this.magicCircle(cx, cy, r * 0.70, -q * PI * 1.3, gold, 0.9, 2.2);

      // 元婴期在星阵背后叠放耀目金丹太阳核
      if (rt === 2) {
        const orb = this.textures.rawImages.xuanfuRealms.orb;
        if (orb?.naturalWidth) {
          g.save();
          g.globalAlpha = 0.75;
          g.translate(cx, cy);
          g.scale(2.2 * q, 2.2 * q);
          g.drawImage(orb, -orb.width * 0.5, -orb.height * 0.5);
          g.restore();
        }
      }

      // 贯屏多道紫/青/金天雷（筑基 2 / 元婴 4 / 化神 6 道！）
      if (v > 0.14) {
        const pairs = rt;
        for (let k = 0; k < pairs; k++) {
          const yOff = (k - (pairs - 1) * 0.5) * 68;
          this.hdLightning(cx, cy, cx - 510 * q, cy - 82 * q + yOff, k % 2 ? gold : violet, v * 16 + k * 3, 3.0, 0.85);
          this.hdLightning(cx, cy, cx + 510 * q, cy - 76 * q - yOff, k % 2 ? gold : cyan, v * 16 + 5 + k * 3, 3.0, 0.85);
        }
      }

      // 内圈五行五色燃焰巨符
      for (let i = 0; i < 5; i++) {
        const a = (TAU * i) / 5 + v * 1.15;
        const sx = cx + cos(a) * (232 + (1 - q) * 145);
        const sy = cy + sin(a) * (82 + (1 - q) * 35);
        this.hdTalisman(sx, sy, atan2(cy - sy, cx - sx), 1.38, ELEM_COLS[i], '#2b0b18', ELEM_COLS[i], 52 * (1 - q), 1, true, t);
      }

      // 外圈燃焰紫金神符（筑基 16 / 元婴 24 / 化神 36 张！）
      const outerCnt = 8 + rt * 9;
      for (let i = 0; i < outerCnt; i++) {
        const a = (TAU * i) / outerCnt - v * 0.6;
        const sx = cx + cos(a) * (465 + (1 - q) * 185);
        const sy = cy + sin(a) * (132 + (1 - q) * 42);
        const col = i % 3 === 0 ? gold : i % 3 === 1 ? violet : cyan;
        this.hdTalisman(sx, sy, atan2(cy - sy, cx - sx), 1.08 + rt * 0.08, '#ffe58f', '#b52236', col, 60 * (1 - q), 1, true, t);
      }

      // 中心威严朱金「敕」印
      if (v > 0.20) {
        const sc = min(1, (v - 0.20) * 3.0);
        this.drawHDEdictSeal(cx, cy + 4, (36 + rt * 6) * sc, (50 + rt * 8) * sc, min(0.96, sc * 1.2));
      }

      // 结尾 74%~100%：标志性斜向撕裂全屏 1338px 的紫金裂空巨斩！
      if (v > 0.74) {
        const n = (v - 0.74) / 0.26;
        g.save();
        g.globalCompositeOperation = 'lighter';
        g.fillStyle = `rgba(242, 158, 255, ${0.65 * n})`;
        g.beginPath();
        g.moveTo(0, cy - 38 * n);
        g.lineTo(HD_W, cy - 12 * n);
        g.lineTo(HD_W, cy + 38 * n);
        g.lineTo(0, cy + 12 * n);
        g.closePath();
        g.fill();

        g.strokeStyle = '#ffffff';
        g.lineWidth = max(3, 12 * n);
        g.beginPath();
        g.moveTo(0, cy - 6);
        g.lineTo(HD_W, cy + 6);
        g.stroke();

        if (rt === 3) {
          g.fillStyle = `rgba(255, 224, 116, ${0.34 * n})`;
          g.fillRect(0, 0, HD_W, HD_H);
        }
        g.restore();
      }
    }
    g.restore();
  }

  // ===================== 4. 七个完全不同的招式 × 三阶进化 =====================

  private drawHDSpell(
    rt: number,
    tier: number,
    u: number,
    t: number,
    hx: number,
    hy: number,
    ex: number,
    ey: number,
  ): void {
    switch (tier) {
      case 0: this.drawSpell0_Poxie(rt, u, t, hx, hy, ex, ey); break;
      case 1: this.drawSpell1_Sanqing(rt, u, t, hx, hy, ex, ey); break;
      case 2: this.drawSpell2_Lihuo(rt, u, t, hx, hy, ex, ey); break;
      case 3: this.drawSpell3_Wulei(rt, u, t, hx, hy, ex, ey); break;
      case 4: this.drawSpell4_Taixu(rt, u, t, hx, hy, ex, ey); break;
      case 5: this.drawSpell5_Jiugong(rt, u, t, hx, hy, ex, ey); break;
      default: this.drawSpell6_Wanfu(rt, u, t, hx, hy, ex, ey); break;
    }
  }

  /**
   * 0 档 · 灵符破煞（独特特征：旋转弧线飞符齐射 + 贴脸八卦金爆 + 炸散符灰）
   * - 筑基：6 张青金符随青白流风弧线齐射 + 双重八卦风爆
   * - 元婴：掌前金丹旋转连发 10 张金蓝爆符 + 细锐金芒穿刺 + 金丹爆环
   * - 化神：16 张炽金破煞神符宽幅流星弧齐射 + 巨型三重金红八卦轰爆 + 漫天燃灰
   */
  private drawSpell0_Poxie(rt: number, u: number, t: number, hx: number, hy: number, ex: number, ey: number): void {
    const g = this.ctx;
    const castX = hx + 76;
    const castY = hy - 134;
    const q = clamp01((u - 0.44) / 0.46);
    const count = rt === 1 ? 6 : rt === 2 ? 10 : 16;

    // 筑基流风飘带 / 元婴金丹微光束
    if (rt === 1 && u > 0.10 && u < 0.58) {
      const sp = clamp01((u - 0.10) / 0.36);
      const pts: Array<[number, number]> = [];
      for (let i = 0; i <= 16; i++) {
        const f = i / 16;
        const px = castX + f * sp * (ex - castX);
        pts.push([px, castY + (ey - castY) * f * sp + sin(f * 8 - t * 14) * 26]);
      }
      this.flowingRibbon(pts, '#58f2e0', '#eaffff', 6, 0.78 * (1 - clamp01((u - 0.42) / 0.16)));
    } else if (rt === 2 && u > 0.16 && u < 0.52) {
      const f = sin(clamp01((u - 0.16) / 0.36) * PI);
      g.save();
      g.strokeStyle = `rgba(255, 212, 82, ${0.72 * f})`;
      g.lineWidth = 10 * f;
      g.beginPath();
      g.moveTo(castX + 8, castY - 6);
      g.lineTo(ex, ey);
      g.stroke();
      g.strokeStyle = `rgba(255, 255, 255, ${0.9 * f})`;
      g.lineWidth = 3 * f;
      g.stroke();
      g.restore();
    }

    // 弧线齐射旋转符箓
    if (u > 0.10 && u < 0.60) {
      const sp = clamp01((u - 0.10) / 0.38);
      for (let i = 0; i < count; i++) {
        const lp = clamp01((sp - (i / count) * 0.24) / 0.76);
        if (lp <= 0 || lp >= 1) continue;
        const lane = ((i % 5) - 2) * (24 + rt * 10);
        const x = castX + lp * (ex - castX + 12);
        const y = castY + (ey - castY) * lp + sin(lp * PI) * lane + sin(lp * 12 + i * 2) * 8;
        const paper = rt === 1 && i % 2 ? '#b4ffe8' : '#ffe47c';
        const rune = rt === 1 && i % 2 ? '#0e6b58' : '#cc2920';
        const glw = rt === 1 ? '#58f2e0' : rt === 2 ? '#ffd24d' : '#ff8c38';
        this.hdTalisman(x, y, sin(lp * 14 + i) * 0.35, 0.95 + rt * 0.12, paper, rune, glw, 46 * lp + rt * 14);
      }
    }

    // 贴脸八卦金爆 + 炸散燃烧符灰
    if (u > 0.44) {
      const fade = 1 - q;
      const blastR = 95 + rt * 44;
      this.glow(ex, ey, blastR * (0.7 + q * 0.5), rt === 1 ? '#6df5df' : '#ffb838', 0.78 * fade);
      this.magicCircle(ex, ey, 42 + q * (76 + rt * 32), t * 3.5, '#ffe482', fade, 2.2 + rt * 0.5);
      this.ellipseRing(ex, ey, 28 + q * blastR, 28 + q * blastR, rt === 1 ? '#80f8e8' : '#ff683b', 3.5 * fade + 1, fade);
      if (rt >= 2) {
        this.ellipseRing(ex, ey, 16 + q * blastR * 0.75, 16 + q * blastR * 0.75, rt === 3 ? '#ffe074' : '#74f4ff', 2.6, fade * 0.9);
      }
      if (rt === 3) {
        this.magicCircle(ex, ey, 72 + q * 135, -t * 4.5, '#ff6842', fade * 0.8, 2.5);
      }
      const sparks = 18 + rt * 12;
      g.save();
      g.globalAlpha = fade;
      for (let i = 0; i < sparks; i++) {
        const a = (i * TAU) / sparks + 0.2;
        const d = 22 + q * (blastR * (0.65 + (i % 3) * 0.25));
        g.fillStyle = i % 3 === 0 ? '#ffffff' : i % 2 ? '#ffe078' : rt === 1 ? '#6ef5e0' : '#eb452c';
        g.fillRect(ex + cos(a) * d - 3, ey + sin(a) * d * 0.74 - 2, 6, 4);
      }
      g.restore();
    }
  }

  /**
   * 1 档 · 三清符阵（独特特征：身前展开巨大旋转三清八卦阵 + 宽幅扇形齐射 + 多重太清涟漪！）
   * - 筑基：双层青金八卦阵 + 9 张扇形齐射 + 3 重青白太清涟漪
   * - 元婴：金丹居中三清复合大阵 + 14 张双排扇形齐射 + 4 重金青太清巨环
   * - 化神：巨型三清千辐金轮大阵 + 22 张三排排山倒海扇形神符 + 5 重通地太清仙光大阵！
   */
  private drawSpell1_Sanqing(rt: number, u: number, t: number, hx: number, hy: number, ex: number, ey: number): void {
    const f = clamp01(u / 0.22);
    const p = clamp01((u - 0.14) / 0.36);
    const q = clamp01((u - 0.44) / 0.46);
    const castX = hx + 92;
    const castY = hy - 132;

    // 1. 身前展开巨大三清八卦阵（随境界显著放大加环！）
    if (u < 0.62) {
      const fade = u > 0.44 ? 1 - clamp01((u - 0.44) / 0.18) : f;
      const r = (74 + rt * 24) * f;
      this.glow(castX, castY, r * 1.4, rt === 3 ? '#ffd85e' : '#5cf3c6', 0.56 * fade);
      this.magicCircle(castX, castY, r, t * 4.0, rt === 3 ? '#ffe074' : '#5cf3c6', 0.92 * fade, 2.5 + rt * 0.4);
      this.magicCircle(castX, castY, r * 0.66, -t * 5.4, rt === 1 ? '#ffe896' : '#78f4ff', 0.85 * fade, 2.0);
      if (rt === 3) {
        this.drawDharmaWheel(castX, castY, r * 1.15, t * 2.2, 0.55 * fade);
      }

      // 扇形齐射（筑基 9 / 元婴 14 / 化神 22 张，扇面跨度越大越震撼！）
      const count = rt === 1 ? 9 : rt === 2 ? 14 : 22;
      const rows = rt;
      for (let i = 0; i < count; i++) {
        const row = i % rows;
        const idxInRow = floor(i / rows);
        const rowCnt = Math.ceil(count / rows);
        const j = idxInRow - (rowCnt - 1) * 0.5;
        const k = clamp01((p - row * 0.09) / (1 - row * 0.09)) ** 1.55;
        if (k <= 0) continue;
        const x = castX + 24 * f + (ex - castX) * k;
        const spreadY = j * (34 + rt * 4) * (1 - k * 0.82) * f + sin(k * PI) * j * 14;
        const y = castY + (ey - castY) * k + spreadY;
        const ang = atan2(ey - y, max(36, ex - x));
        const isGold = rt === 3 || (rt === 2 && row === 0);
        this.hdTalisman(
          x, y, ang, 1.0 + rt * 0.08,
          isGold ? '#ffe588' : '#a8ffe0',
          isGold ? '#b82520' : '#12705a',
          isGold ? '#ffd24d' : '#5cf3c6',
          56 * k + rt * 14,
        );
      }
    }

    // 2. 命中：多重太清涟漪 + 逆转三清八卦阵
    if (u > 0.44) {
      const fade = 1 - q;
      const rings = 2 + rt;
      this.glow(ex, ey, (130 + rt * 48) * (0.7 + q * 0.5), rt === 3 ? '#ffd85e' : '#5cf3c6', 0.76 * fade);
      for (let i = 0; i < rings; i++) {
        const rr = 28 + q * (110 + rt * 34 + i * 28);
        const col = i % 2 === 0 ? (rt === 3 ? '#ffe074' : '#5cf3c6') : (rt === 2 ? '#78f4ff' : '#ffe896');
        this.ellipseRing(ex, ey, rr, rr * 0.92, col, (4.2 - i * 0.5) * fade + 1, fade);
      }
      this.magicCircle(ex, ey, 58 + q * (95 + rt * 28), -t * 3.2, '#7affd4', fade * 0.9, 2.5);
      if (rt >= 2) {
        this.ellipseRing(ex, 330, 70 + q * (190 + rt * 40), 18 + q * 32, rt === 3 ? '#ffe074' : '#7affd4', 3.0, fade * 0.85);
      }
    }
  }

  /**
   * 2 档 · 离火焚符（独特特征：赤金流火符链掠地疾驰 + 漫天火星流 + 拔地而起冲天离火炎墙与火海！）
   * - 筑基：10 张赤金火符连成流火链 + 18 簇冲天赤橙离火炎墙 + 灼热火环
   * - 元婴：掌前金丹燃作赤金丹阳 + 16 张双链丹火符 + 26 簇半屏赤金丹火烈焰墙 + 5 道喷涌火柱
   * - 化神：悬浮仙山燃起焚天仙火倾泻 24 张焚天陨火符链 + 整片 540px 地面化作 34 簇冲天金红火海 + 7 道贯天炎柱！
   */
  private drawSpell2_Lihuo(rt: number, u: number, t: number, hx: number, hy: number, ex: number, ey: number): void {
    const g = this.ctx;
    const p = clamp01((u - 0.12) / 0.36);
    const q = clamp01((u - 0.44) / 0.48);
    const castX = hx + 76;
    const castY = hy - 126;

    // 1. 赤金流火符链 + 漫天火星流
    if (u < 0.62) {
      const fade = u > 0.46 ? 1 - clamp01((u - 0.46) / 0.16) : 1;
      const count = rt === 1 ? 10 : rt === 2 ? 16 : 24;

      // 炽热火流长飘带
      for (let s = 0; s < rt; s++) {
        const pts: Array<[number, number]> = [];
        for (let i = 0; i <= 18; i++) {
          const frac = i / 18;
          const px = castX + frac * min(1, p * 1.2) * (ex - castX);
          const py = castY + (ey - castY) * frac + sin(frac * 10 - t * 18 + s * 2.1) * (24 + s * 10);
          pts.push([px, py]);
        }
        this.flowingRibbon(pts, s === 0 ? '#ff5820' : '#ffaa28', '#fff0a8', 7 + rt * 1.5, 0.85 * fade);
      }

      for (let i = 0; i < count; i++) {
        const lp = clamp01((p - (i / count) * 0.25) / 0.75);
        if (lp <= 0 || lp >= 1) continue;
        const x = castX + lp * (ex - castX + 18);
        const y = castY + (ey - castY) * lp + sin(lp * 14 + i * 1.5) * (36 * (1 - lp * 0.45)) - ((i % 3) - 1) * (14 * rt);
        this.glow(x, y, 28 + rt * 8, '#ff5c1e', 0.48 * fade);
        this.hdTalisman(x, y, sin(lp * 10 + i) * 0.25, 1.05 + rt * 0.1, '#ffd45c', '#c41c14', '#ff6420', 64 * lp + rt * 14, fade);
      }

      // 漫天飞溅火星流
      const embers = 45 + rt * 25;
      g.save();
      g.globalAlpha = fade;
      for (let i = 0; i < embers; i++) {
        const a = (i * 0.37 + u * 2.4) % 1;
        const ex0 = castX + 40 + p * (ex - castX - 20) - a * (220 + rt * 60);
        const ey0 = ey + sin(a * 16 + i * 2) * a * (68 + rt * 22);
        g.fillStyle = i % 3 === 0 ? '#fff4a8' : i % 2 ? '#ff6a22' : '#ff2e18';
        g.fillRect(ex0, ey0, 4 + (i % 4), 3);
      }
      g.restore();
    }

    // 2. 拔地而起的冲天离火炎墙 + 喷涌火柱 + 灼热火海！
    if (u > 0.44) {
      const fade = 1 - q;
      const wallW = 280 + rt * 130;
      const tongues = 18 + rt * 8;
      this.glow(ex, ey + 24, 150 + rt * 55, '#ff5e1a', 0.85 * fade);

      g.save();
      g.globalAlpha = fade;
      // 滚烫火焰舌墙（铺展宽度从 410px 增至 670px！）
      for (let i = 0; i < tongues; i++) {
        const frac = i / (tongues - 1);
        const fx = ex - wallW * 0.5 + frac * wallW;
        const arch = sin(frac * PI);
        const h = max(14, (145 + rt * 42 + 44 * sin(i * 2.1 + u * 44)) * arch);
        const baseW = wallW / tongues * 1.6;
        g.fillStyle = rt === 3 && i % 4 === 0 ? 'rgba(255, 198, 56, 0.88)' : 'rgba(255, 76, 24, 0.86)';
        g.beginPath();
        g.moveTo(fx - baseW * 0.5, 336);
        g.lineTo(fx + baseW * 0.5, 336);
        g.lineTo(fx + sin(i * 3 + t * 24) * 18, 336 - h);
        g.closePath();
        g.fill();

        g.fillStyle = '#fff0a4';
        g.beginPath();
        g.moveTo(fx - baseW * 0.25, 335);
        g.lineTo(fx + baseW * 0.25, 335);
        g.lineTo(fx + sin(i * 3 + t * 24) * 8, 335 - h * 0.62);
        g.closePath();
        g.fill();
      }

      // 元婴 5 道 / 化神 7 道冲天炽金炎柱！
      if (rt >= 2) {
        const pillars = rt === 2 ? 5 : 7;
        for (let k = 0; k < pillars; k++) {
          const px = ex + (k - (pillars - 1) * 0.5) * (rt === 3 ? 74 : 58);
          const pw = (18 + rt * 6) * fade;
          const gr = g.createLinearGradient(px - pw, 0, px + pw, 0);
          gr.addColorStop(0, 'rgba(255, 84, 22, 0)');
          gr.addColorStop(0.5, 'rgba(255, 232, 130, 0.82)');
          gr.addColorStop(1, 'rgba(255, 84, 22, 0)');
          g.fillStyle = gr;
          g.fillRect(px - pw, 36, pw * 2, 302);
        }
      }

      this.ellipseRing(ex, 334, 80 + q * (wallW * 0.58), 18 + q * 34, '#ff7d30', 4.0, fade);
      this.magicCircle(ex, ey, 68 + q * (95 + rt * 28), t * 2.5, '#ffd06b', fade * 0.85, 2.5);
      g.restore();
    }

    // 化神期悬浮仙山置顶悬压火海正上方（不被亮炎柱遮没）
    if (rt === 3) {
      this.drawHuashenIslandAssist(u, hx, hy, ex, 106, 1.78, false);
    }
  }

  /**
   * 3 档 · 五雷天心符（独特特征：高空悬停天心主雷符 + 卫星雷符阵 + 引雷电链 + 天降多道锯齿天雷连环劈落！）
   * - 筑基：高空紫青主雷符 + 6 卫星雷符 + 5 道粗壮锯齿天雷劈落 + 青紫雷网
   * - 元婴：高空金丹雷眼 + 8 卫星金紫雷符 + 掌心金丹高压引雷柱 + 7 道金紫分叉狂雷 + 半屏雷爆环
   * - 化神：雷霆千辐金轮劫云 + 12 卫星神雷符 + 9 道贯天紫金/炽白天劫神雷齐劈 + 满地高压雷网！
   */
  private drawSpell3_Wulei(rt: number, u: number, t: number, hx: number, hy: number, ex: number, ey: number): void {
    const g = this.ctx;
    const p = clamp01((u - 0.10) / 0.36);
    const q = clamp01((u - 0.44) / 0.48);
    const skyX = ex;
    const skyY = 104; // 稳稳处于右上 BOSS 血条框正下方！
    const castX = hx + 82;
    const castY = hy - 140;

    // 1. 高空天心雷阵与引雷电链
    if (u < 0.76) {
      const appear = clamp01(u / 0.20);
      const fade = u > 0.58 ? clamp01(1 - (u - 0.58) / 0.18) : 1;
      g.save();
      g.globalAlpha = appear * fade;

      const cloudR = 96 + rt * 40;
      this.glow(skyX, skyY, cloudR * 1.4, rt === 3 ? '#c86aff' : '#9c5cff', 0.68);
      this.ellipseRing(skyX, skyY, cloudR, cloudR * 0.32, '#dfa8ff', 2.8, 0.9);
      this.ellipseRing(skyX, skyY, cloudR * 0.7, cloudR * 0.22, rt >= 2 ? '#ffe074' : '#7ef4ff', 2.0, 0.85);
      if (rt === 3) {
        this.drawDharmaWheel(skyX, skyY, 92, -t * 1.6, 0.55);
      }

      // 中心天心主敕令神符（使用实绘鎏金镶边古卷「敕令」！）
      if (rt === 2) {
        const orb = this.textures.rawImages.xuanfuRealms.orb;
        if (orb?.naturalWidth) {
          g.save();
          g.translate(skyX, skyY);
          g.scale(1.25, 1.25);
          g.drawImage(orb, -orb.width * 0.5, -orb.height * 0.5);
          g.restore();
        }
      }
      this.drawHDEdictSeal(skyX, skyY, 17 + rt * 2.5, 24 + rt * 3.5, 0.96);

      // 卫星雷符（筑基 6 / 元婴 8 / 化神 12 枚高速公转！）
      const sats = rt === 1 ? 6 : rt === 2 ? 8 : 12;
      for (let i = 0; i < sats; i++) {
        const a = t * 4.8 + (i * TAU) / sats;
        const sx = skyX + cos(a) * (cloudR * 0.95);
        const sy = skyY + sin(a) * (cloudR * 0.28);
        this.hdTalisman(sx, sy, PI * 0.5, 0.88 + rt * 0.06, i % 2 ? '#ffe896' : '#e6c4ff', '#6c1eb5', '#d79eff', 0);
      }

      // 主角发射引雷金符 + 紫金引雷电链直连高空天心阵
      if (u < 0.50) {
        const rx = castX + p * (skyX - castX);
        const ry = castY + p * (skyY - castY);
        this.hdTalisman(rx, ry, atan2(skyY - castY, skyX - castX), 1.15, '#ffe896', '#6b1eb5', '#d79eff', 66 * p);
        this.hdLightning(castX, castY, skyX, skyY, rt >= 2 ? '#ffd85e' : '#d79eff', floor(t * 24), 2.8 + rt * 0.5, 0.85);
      }
      g.restore();
    }

    // 2. 天降多道粗壮锯齿天雷连环劈顶（筑基 5 / 元婴 7 / 化神 9 道！）
    if (u > 0.42) {
      const fade = 1 - q;
      const bolts = 3 + rt * 2;
      const spread = 190 + rt * 70;
      if (rt === 3 && q < 0.16) {
        g.fillStyle = `rgba(232, 196, 255, ${0.34 * (1 - q / 0.16)})`;
        g.fillRect(0, 0, HD_W, HD_H);
      }
      this.glow(ex, ey + 24, 150 + rt * 55, '#c882ff', 0.8 * fade);

      for (let i = 0; i < bolts; i++) {
        const frac = bolts > 1 ? i / (bolts - 1) - 0.5 : 0;
        const tx = ex + frac * spread;
        const isCenter = abs(frac) < 0.08;
        const col = rt === 3 && i % 2 === 0 ? '#ffe074' : isCenter ? '#f2ceff' : rt === 2 && i % 2 ? '#78f4ff' : '#b26bff';
        const topY = rt === 3 ? 0 : skyY + 6;
        this.hdLightning(
          skyX + frac * (spread * 0.55), topY,
          tx, 336,
          col,
          floor(t * 30) + i * 5,
          isCenter ? 4.6 + rt * 0.6 : 2.8 + rt * 0.35,
          fade,
        );
      }

      // 地面高压雷霆震环与跳动电弧
      this.ellipseRing(ex, 334, 65 + q * (210 + rt * 55), 16 + q * 34, '#e0adff', 3.8, fade);
      this.ellipseRing(ex, 334, 40 + q * (150 + rt * 40), 11 + q * 24, rt >= 2 ? '#ffe074' : '#8ef6ff', 2.4, fade * 0.9);
      this.magicCircle(ex, ey + 10, 74 + q * (105 + rt * 32), -t * 4.2, '#e6bdff', fade * 0.88, 2.6);
    }
  }

  /**
   * 4 档 · 太虚镇符（必杀·接太虚星盘时停之后：双弧太极星轨飞符 + 贯穿太虚光波 + 贴身十字星芒锁魂斩！）
   * - 筑基：14 张青金双弧星轨飞符 + 锐利苍蓝十字星芒锁魂斩 + 环散 20 张镇符
   * - 元婴：20 张双弧星轨飞符 + 金丹贯空蓝金太虚主光柱 + 巨型纵横十字星芒锁魂斩 + 环散 28 张镇符
   * - 化神：28 张白金星河双弧飞符 + 贯穿全屏 1338px 太虚星河炮 + 撑满半屏十字星芒大斩 + 环散 36 张星符！
   */
  private drawSpell4_Taixu(rt: number, u: number, t: number, hx: number, hy: number, ex: number, ey: number): void {
    const g = this.ctx;
    const p = clamp01((u - 0.12) / 0.36);
    const q = clamp01((u - 0.44) / 0.48);
    const castX = hx + 82;
    const castY = hy - 138;

    // 1. 双弧太极星轨飘带 + 成群双弧飞符（14 / 20 / 28 张）
    if (u < 0.62) {
      const fade = u > 0.46 ? 1 - clamp01((u - 0.46) / 0.16) : 1;
      const arcH = 84 + rt * 18;
      for (const sign of [-1, 1]) {
        const pts: Array<[number, number]> = [];
        for (let i = 0; i <= 22; i++) {
          const s = (i / 22) * min(1, p * 1.3);
          pts.push([castX + s * (ex - castX), castY + (ey - castY) * s + sign * sin(s * PI) * arcH]);
        }
        this.flowingRibbon(
          pts,
          sign < 0 ? '#68ecff' : rt >= 2 ? '#ffd254' : '#8ef8ff',
          '#ffffff',
          6 + rt * 2,
          0.86 * fade,
        );
      }

      // 元婴/化神额外轰出贯穿全屏的太虚主光柱！
      if (rt >= 2 && u > 0.16) {
        const extend = clamp01((u - 0.16) / 0.16);
        const endX = castX + extend * (HD_W - castX + 30);
        const bw = (rt === 3 ? 52 : 34) * fade;
        g.save();
        g.lineCap = 'round';
        g.strokeStyle = rt === 3 ? 'rgba(128, 238, 255, 0.42)' : 'rgba(92, 234, 255, 0.4)';
        g.lineWidth = bw * 2.1;
        g.beginPath();
        g.moveTo(castX, castY);
        g.lineTo(endX, ey);
        g.stroke();
        g.strokeStyle = rt === 3 ? 'rgba(255, 224, 118, 0.85)' : 'rgba(255, 212, 86, 0.78)';
        g.lineWidth = bw;
        g.stroke();
        g.strokeStyle = '#ffffff';
        g.lineWidth = max(4, bw * 0.36);
        g.stroke();
        g.restore();
      }

      const count = rt === 1 ? 14 : rt === 2 ? 20 : 28;
      for (let i = 0; i < count; i++) {
        const upper = i % 2 === 0;
        const lane = floor(i / 2);
        const lp = clamp01((p - (lane / (count * 0.5)) * 0.24) / 0.76);
        if (lp <= 0 || lp >= 1) continue;
        const x = castX + lp * (ex - castX + 16);
        const y = castY + (ey - castY) * lp + sin(lp * PI) * (upper ? -arcH : arcH) + ((lane % 3) - 1) * 14 * (1 - lp);
        const dy = cos(lp * PI) * (upper ? -arcH : arcH) * PI;
        const ang = atan2(dy, ex - castX);
        this.hdTalisman(
          x, y, ang, 1.05 + rt * 0.08,
          upper ? '#b8fbff' : '#ffe588',
          upper ? '#136b8c' : '#c43226',
          upper ? '#7ef0ff' : '#ffd862',
          68 * lp + rt * 14,
          fade,
        );
      }
    }

    // 2. 命中：巨型锐利纵横十字星芒锁魂斩 + 满场环散镇符！
    if (u > 0.44) {
      const fade = 1 - q;
      if (rt >= 2 && q < 0.16) {
        g.fillStyle = `rgba(210, 250, 255, ${0.34 * (1 - q / 0.16)})`;
        g.fillRect(0, 0, HD_W, HD_H);
      }
      this.glow(ex, ey, 160 + rt * 60, '#78eeff', 0.85 * fade);

      const spanX = 165 + rt * 65 + q * (130 + rt * 45);
      const spanY = 105 + rt * 36 + q * (68 + rt * 22);
      g.save();
      g.globalAlpha = fade;
      // 横向星芒斩
      g.fillStyle = '#7ef0ff';
      g.beginPath();
      g.moveTo(ex - spanX, ey);
      g.lineTo(ex, ey - (10 + rt * 4));
      g.lineTo(ex + spanX, ey);
      g.lineTo(ex, ey + (10 + rt * 4));
      g.closePath();
      g.fill();
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.moveTo(ex - spanX * 0.88, ey);
      g.lineTo(ex, ey - (4 + rt * 1.5));
      g.lineTo(ex + spanX * 0.88, ey);
      g.lineTo(ex, ey + (4 + rt * 1.5));
      g.closePath();
      g.fill();

      // 纵向金芒斩
      g.fillStyle = '#ffe47c';
      g.beginPath();
      g.moveTo(ex, ey - spanY);
      g.lineTo(ex + (9 + rt * 3.5), ey);
      g.lineTo(ex, ey + spanY);
      g.lineTo(ex - (9 + rt * 3.5), ey);
      g.closePath();
      g.fill();
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.moveTo(ex, ey - spanY * 0.86);
      g.lineTo(ex + (3.5 + rt * 1.2), ey);
      g.lineTo(ex, ey + spanY * 0.86);
      g.lineTo(ex - (3.5 + rt * 1.2), ey);
      g.closePath();
      g.fill();

      this.ellipseRing(ex, 334, 70 + q * (210 + rt * 55), 18 + q * 32, '#80edff', 3.5, fade);
      if (rt === 3) {
        this.ellipseRing(ex, ey, 45 + q * 240, 45 + q * 240, '#ffe482', 4.0 * fade + 1, fade);
      }

      // 环散镇符（20 / 28 / 36 张）
      const ringTals = 12 + rt * 8;
      for (let j = 0; j < ringTals; j++) {
        const a = j * 2.399;
        const d = (48 + (j % 6) * 34) * sqrt(q + 0.08) * (0.85 + rt * 0.18);
        this.hdTalisman(
          ex + d * cos(a), ey + d * sin(a) * 0.66, a, 0.78 + rt * 0.06,
          j % 2 ? '#ffe68a' : '#b8fbff', '#16748f', '#80edff', 0, fade,
        );
      }
      g.restore();
    }
  }

  /**
   * 5 档 · 九宫封魔阵（必杀·接九宫翡翠时停之后：地面透视九宫格阵 + 9 张巨符高空列阵 + 9 根通天旋转滚动篆文符柱轰然砸落！）
   * - 筑基：地面青金九宫格 + 9 张巨符列阵 → 9 根高清翡翠鎏金滚动篆文巨柱砸地 + 中央翠金天柱
   * - 元婴：掌前金丹升至阵眼正中向 9 根通天金翠巨柱倾泻电链 + 9 柱齐爆金丹震环！
   * - 化神：9 根贯穿全屏高度的巍峨鎏金神柱（覆盖宽 520px）+ 悬浮仙山稳压阵眼正中倾泻翠金天柱 + 柱间金红神链锁阵齐爆！
   */
  private drawSpell5_Jiugong(rt: number, u: number, t: number, hx: number, hy: number, ex: number, ey: number): void {
    const g = this.ctx;
    const p = clamp01((u - 0.10) / 0.36);
    const q = clamp01((u - 0.44) / 0.50);
    const spanW = 290 + rt * 95; // 筑基 385 / 元婴 480 / 化神 575 px！
    const stepX = spanW / 8;

    // 1. 地面透视九宫格阵 + 9 张巨符高空列阵
    if (u < 0.62) {
      const aGrid = clamp01(u * 2.6) * (u > 0.48 ? 1 - clamp01((u - 0.48) / 0.14) : 1);
      g.save();
      g.globalAlpha = aGrid;
      this.ellipseRing(ex, 332, spanW * 0.56, 36, '#3ee6a8', 3.0, 0.9);
      this.ellipseRing(ex, 332, spanW * 0.38, 24, '#ffe074', 2.4, 0.9);
      // 透视九宫井字网格
      g.strokeStyle = 'rgba(122, 255, 201, 0.65)';
      g.lineWidth = 2;
      for (const gy of [-12, 12]) {
        g.beginPath();
        g.moveTo(ex - spanW * 0.45, 332 + gy);
        g.lineTo(ex + spanW * 0.45, 332 + gy);
        g.stroke();
      }
      for (const gx of [-spanW * 0.18, spanW * 0.18]) {
        g.beginPath();
        g.moveTo(ex + gx, 304);
        g.lineTo(ex + gx, 358);
        g.stroke();
      }
      g.restore();

      // 9 张巨符高空一字/弧形列阵就位
      for (let i = 0; i < 9; i++) {
        const tx = ex - spanW * 0.5 + i * stepX;
        const k = clamp01((p - (i % 3) * 0.045) / 0.72);
        const x = hx + 80 + (tx - (hx + 80)) * (k ** 1.25);
        const y = hy - 140 - sin(k * PI) * 85;
        const targetY = 102 + (i % 2) * 14;
        const fy = k > 0.70 ? targetY + (y - targetY) * (1 - (k - 0.70) / 0.30) : y;
        this.hdTalisman(
          x, fy, k > 0.66 ? PI * 0.5 : -0.25, 1.2 + rt * 0.1,
          i % 2 ? '#ffe47d' : '#a8ffe2', '#176652', i % 2 ? '#ffe074' : '#7affc9',
          56 * k,
        );
      }
    }

    // 2. 命中：9 根高清滚动篆文巨柱轰然砸落封锁妖魔 + 柱间金线/雷链锁阵 + 中央翡翠鎏金天柱！
    if (u > 0.44) {
      const fade = 1 - q * 0.92;
      this.glow(ex, ey, 165 + rt * 55, '#58f5bf', 0.82 * fade);

      // 9 根通天滚动篆文符柱！
      for (let i = 0; i < 9; i++) {
        const px = ex - spanW * 0.5 + i * stepX;
        const drop = clamp01(q * 3.8 - abs(i - 4) * 0.11);
        if (drop <= 0.04) continue;
        const topBase = rt === 3 ? 86 : 98;
        const topY = topBase + (1 - drop) * 95;
        const pw = (i === 4 ? 22 : 14) + rt * 3;
        this.hdTalismanPillar(
          px, topY, 336, pw,
          i % 2 ? '#ffd95e' : '#3ee6a8',
          i % 2 ? '#fff4b5' : '#b8ffe8',
          t, fade,
        );
      }

      // 柱间横贯金线锁阵（元婴期由阵眼金丹发射雷链连向各柱；化神期红金神链交织！）
      g.save();
      g.globalAlpha = fade * 0.85;
      for (let i = 0; i < 8; i++) {
        const x1 = ex - spanW * 0.5 + i * stepX;
        const x2 = x1 + stepX;
        const ly = 168 + (i % 2) * 58;
        g.strokeStyle = rt === 3 ? '#ff7058' : '#ffe074';
        g.lineWidth = 2.2;
        g.beginPath();
        g.moveTo(x1, ly);
        g.lineTo(x2, ly + (i % 2 ? -24 : 24));
        g.stroke();
      }
      g.restore();

      if (rt === 2) {
        // 元婴：阵眼高空悬浮金丹，向左右符柱放出紫金雷链！
        const orb = this.textures.rawImages.xuanfuRealms.orb;
        if (orb?.naturalWidth) {
          g.save();
          g.globalAlpha = fade;
          g.translate(ex, 104);
          g.scale(1.45, 1.45);
          g.drawImage(orb, -orb.width * 0.5, -orb.height * 0.5);
          g.restore();
        }
        this.hdLightning(ex, 104, ex - spanW * 0.45, 320, '#ffd85e', floor(t * 26), 2.8, fade * 0.85);
        this.hdLightning(ex, 104, ex + spanW * 0.45, 320, '#78f4ff', floor(t * 26) + 4, 2.8, fade * 0.85);
      }

      // 中央翡翠鎏金天柱爆发
      const beamW = (48 + rt * 22) * fade;
      if (beamW > 2) {
        const gr = g.createLinearGradient(ex - beamW, 0, ex + beamW, 0);
        gr.addColorStop(0, 'rgba(62, 230, 168, 0)');
        gr.addColorStop(0.3, `rgba(255, 224, 116, ${0.55 * fade})`);
        gr.addColorStop(0.5, `rgba(255, 255, 240, ${0.88 * fade})`);
        gr.addColorStop(0.7, `rgba(255, 224, 116, ${0.55 * fade})`);
        gr.addColorStop(1, 'rgba(62, 230, 168, 0)');
        g.fillStyle = gr;
        g.fillRect(ex - beamW, 92, beamW * 2, 246);
      }

      this.ellipseRing(ex, 334, 80 + q * (spanW * 0.56), 20 + q * 36, '#7affc9', 4.0, fade);
      if (rt >= 2) {
        this.ellipseRing(ex, 334, 50 + q * (spanW * 0.42), 14 + q * 26, '#ffe074', 2.8, fade);
      }
    }

    // 化神期悬浮仙山置顶稳压九宫阵眼上方（清晰立于九柱与翠金光柱之上！）
    if (rt === 3) {
      this.drawHuashenIslandAssist(u, hx, hy, ex, 104, 1.82, false);
    }
  }

  /**
   * 6 档 · 万符归墟（超必杀·接紫金天门时停之后：紫金天门横裂 + 五行五色万符扇面洪流 + 遮天朱金「敕」印自天门轰然砸落！）
   * - 筑基：紫金天门横裂 + 22 道五行神符洪流 + 巨型朱金「敕」印镇压 + 2 道天雷 + 五行地面涟漪
   * - 元婴：扩大天门 + 金丹喷涌 32 道五行神符洪流 + 4 道金蓝天雷 + 巨型「敕」印砸落引发五行核爆
   * - 化神：撕裂半屏紫金天门 + 44 道五行漫天洪流 + 巨型悬浮仙山托举遮天「敕」印轰落 + 6 道紫金天劫神雷 + 通天紫金神柱 + 全屏白金闪帧！
   */
  private drawSpell6_Wanfu(rt: number, u: number, t: number, hx: number, hy: number, ex: number, ey: number): void {
    const g = this.ctx;
    const f = clamp01(u / 0.22);
    const p = clamp01((u - 0.12) / 0.36);
    const q = clamp01((u - 0.44) / 0.50);
    const castX = hx + 80;
    const castY = hy - 138;
    const skyY = 104;

    // 1. 紫金天门横裂 + 五行五色万符宽幅扇面洪流 + 自天压下的「敕」字神印
    if (u < 0.60) {
      const fade = u > 0.46 ? 1 - clamp01((u - 0.46) / 0.14) : 1;
      const riftW = (130 + rt * 65) * clamp01(u * 2.8);
      if (riftW > 4) {
        g.save();
        g.globalAlpha = fade;
        this.glow(ex, skyY, riftW * 0.9, '#b84aff', 0.72);
        g.fillStyle = 'rgba(242, 158, 255, 0.75)';
        g.beginPath();
        g.moveTo(ex - riftW, skyY);
        g.lineTo(ex, skyY - (12 + rt * 3));
        g.lineTo(ex + riftW, skyY);
        g.lineTo(ex, skyY + (12 + rt * 3));
        g.closePath();
        g.fill();
        g.strokeStyle = '#ffffff';
        g.lineWidth = 4;
        g.beginPath();
        g.moveTo(ex - riftW * 0.85, skyY);
        g.lineTo(ex + riftW * 0.85, skyY);
        g.stroke();
        g.restore();
      }

      // 五行五色 + 紫金神符宽幅扇面洪流（筑基 22 / 元婴 32 / 化神 44 道！）
      const count = rt === 1 ? 22 : rt === 2 ? 32 : 44;
      for (let i = 0; i < count; i++) {
        const j = i - (count - 1) * 0.5;
        const k = p ** 1.48;
        const x = castX + 26 * f + (ex - castX) * k - abs(j) * 4.5 * (1 - k);
        const y = castY + (ey - castY) * k + j * (14 - rt * 1.4) * (1 - k * 0.72) * f + sin(p * 10 + i * 1.3) * 14 * (1 - k);
        const ang = atan2(ey - y, max(40, ex - x));
        const col = ELEM_COLS[i % 5];
        this.hdTalisman(
          x, y, ang, i % 3 === 0 ? 1.25 : 1.0,
          col, '#2b0818', i % 2 ? '#f7a3ff' : '#ffe074',
          80 * p + rt * 16, fade,
        );
      }

      // 自天门压下的朱金「敕」印
      const stampY = skyY + (p ** 1.85) * (ey + 12 - skyY);
      this.drawHDEdictSeal(ex, stampY, 28 + rt * 6, 40 + rt * 8, clamp01(p * 1.6) * fade);
    }

    // 2. 命中：全屏白金闪帧 + 紫金天门通天柱 + 多道双色天劫雷 + 五行五色地面大涟漪 + 最前景巨型「敕」印！
    if (u > 0.44) {
      const fade = 1 - q;
      if (q < 0.20) {
        g.fillStyle = `rgba(255, 240, 220, ${(0.28 + rt * 0.08) * (1 - q / 0.20)})`;
        g.fillRect(0, 0, HD_W, HD_H);
      }

      this.glow(ex, ey, 200 + rt * 65, '#f08cff', 0.85 * fade);

      // 紫金天门通天光柱
      const beamW = (56 + rt * 28) * fade;
      if (beamW > 2) {
        const gr = g.createLinearGradient(ex - beamW, 0, ex + beamW, 0);
        gr.addColorStop(0, 'rgba(240, 155, 255, 0)');
        gr.addColorStop(0.28, `rgba(242, 158, 255, ${0.56 * fade})`);
        gr.addColorStop(0.5, `rgba(255, 255, 246, ${0.88 * fade})`);
        gr.addColorStop(0.72, `rgba(255, 214, 96, ${0.56 * fade})`);
        gr.addColorStop(1, 'rgba(240, 155, 255, 0)');
        g.fillStyle = gr;
        g.fillRect(ex - beamW, rt === 3 ? 88 : 96, beamW * 2, 246);
      }

      // 2 / 4 / 6 道对称天雷劈落
      const bolts = rt * 2;
      for (let b = 0; b < bolts; b++) {
        const side = b % 2 === 0 ? -1 : 1;
        const ringIdx = floor(b / 2) + 1;
        const bx = ex + side * (75 + ringIdx * 54);
        this.hdLightning(
          bx, rt === 3 ? 0 : skyY,
          ex + side * (ringIdx * 36), 336,
          b % 3 === 0 ? '#ffe074' : b % 3 === 1 ? '#8cf7ff' : '#f29eff',
          floor(t * 30) + b * 5,
          3.4 + rt * 0.4,
          fade,
        );
      }

      // 五行五色地面大涟漪
      for (let i = 0; i < 5; i++) {
        const rr = 65 + q * (145 + rt * 44 + i * 32);
        this.ellipseRing(ex, 334, rr, rr * 0.16, ELEM_COLS[i], 3.4, fade);
      }

      // 飞散五行神符（16 / 24 / 32 张）
      const burstTals = 8 + rt * 8;
      for (let j = 0; j < burstTals; j++) {
        const a = j * 2.4;
        const d = (65 + (j % 5) * 44) * sqrt(q + 0.12) * (0.85 + rt * 0.2);
        this.hdTalisman(
          ex + d * cos(a), ey + d * sin(a) * 0.62, a, 0.85 + rt * 0.06,
          ELEM_COLS[j % 5], '#240814', '#ffe074', 0, fade,
        );
      }

      // 化神期悬浮仙山置顶托举于紫金天门之上，正下方压着巨型朱金「敕」印！
      if (rt === 3) {
        this.drawHuashenIslandAssist(u, hx, hy, ex, 102, 1.82, false);
      }
      // 最前景压轴：清晰醒目的巨型朱金「敕」字镇魔神印！
      this.drawHDEdictSeal(ex, ey + 18, (30 + rt * 6) + q * 14, (42 + rt * 8) + q * 18, min(1, fade * 1.45));
    } else if (rt === 3) {
      this.drawHuashenIslandAssist(u, hx, hy, ex, 102, 1.82, false);
    }
  }
}
