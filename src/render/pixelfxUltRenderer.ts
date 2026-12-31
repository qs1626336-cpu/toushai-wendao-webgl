import { HERO_SCALE } from './xuanfuMotion';
/**
 * PixelFX 双缓冲高精像素全 7 档 × 四境界进化技能渲染器（玄符道 0~6 档 × 炼气/筑基/元婴/化神）
 *
 * 四境界视觉拉开铁律：
 * - 0 阶 · 炼气期：清雅干脆、单点精准（单光柱 / 单炎柱 / 单主雷 / 单龙卷 / 双雷黑洞）作为清爽基准；
 * - 1 阶 · 筑基期：青玉御风双轨 + 连锁副爆 + 地面震波觉醒 + 规模显著拓宽；
 * - 2 阶 · 元婴期：旋转「金丹法相」直飞阵眼亲自射光/引雷 + 三联光柱/三联火海/三联龙卷/四道狂雷！
 * - 3 阶 · 化神期：巨型像素「千辐金轮」降临 + 「悬浮仙山」压顶 + 焚天蘑菇炎云 / 五道跨屏天劫神雷 / 全屏陨星雨 / 双波天尊核爆！
 */

import { Sprite, Texture } from 'pixi.js';
import type { GameTextures } from './assets';
import { ZONES } from './layout';
import {
  TAU,
  WHITE,
  bolt,
  clearFrame,
  composite,
  createFrame,
  createFx,
  fit,
  fract,
  hex,
  painterFor,
  rng,
  sparkle,
  type PixelFXFrame,
  type PixelFXInstance,
  type PixelFXModule,
  type PixelFXPainter,
} from './pixelfx/core/index.js';
import {
  bigExp as pfxBigExp,
  blackHole as pfxBlackHole,
  darkExp as pfxDarkExp,
  eclipse as pfxEclipse,
  fireRing as pfxFireRing,
  fireTornado as pfxFireTornado,
  flamePillar as pfxFlamePillar,
  groundSlam as pfxGroundSlam,
  holyPillar as pfxHolyPillar,
  implosion as pfxImplosion,
  lightning as pfxLightning,
  magicCircleCast as pfxMagicCircleCast,
  manaBurst as pfxManaBurst,
  plasmaExp as pfxPlasmaExp,
  portal as pfxPortal,
  runeCircle as pfxRuneCircle,
  smite as pfxSmite,
  starFall as pfxStarFall,
  sunburst as pfxSunburst,
  timeStop as pfxTimeStop,
} from './pixelfx/fx/index.js';

const { sin, cos, PI, floor, round, abs, max, min, atan2, sqrt } = Math;
const clamp01 = (v: number) => max(0, min(1, v));

const HD_W = ZONES.arena.w; // 1338
const HD_H = ZONES.arena.h; // 374
const PFX_W = 669; // 精确 2× 整数像素缩放至 1338×374
const PFX_H = 187;
const SX_PFX = PFX_W / 500;
const SY_PFX = PFX_H / 150;

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);

// 修仙专属高对比色温色板
const PAL_TAIXU = ['#040d1c', '#0b254a', '#145287', '#1f8fc4', '#4cdcf7', '#aaf8ff', '#fff3b0', '#ffffff'];
const PAL_TAIXU_GOLD = ['#1c1104', '#4a2c0a', '#8c5514', '#d48d24', '#ffc042', '#ffe680', '#fff7c4', '#ffffff'];
const PAL_JADE = ['#041510', '#0a382b', '#14694f', '#24ab7a', '#5cf0b4', '#afffe0', '#ffe98a', '#ffffff'];
const PAL_JADE_FLAME = ['#051f18', '#0c4736', '#157d5c', '#26bf88', '#5ef0b4', '#a8ffd8', '#ffe478', '#fff5bd', '#ffffff'];
const PAL_GOLD_FLAME = ['#2e1004', '#6e2808', '#ba4e0e', '#f0821c', '#ffba38', '#ffe066', '#fff2a8', '#fffbe0', '#ffffff'];
const PAL_LIHUO = ['#3b0d08', '#7d180e', '#c92a14', '#f25818', '#ff8e26', '#ffc63e', '#ffe478', '#fff5b8', '#ffffff'];
const PAL_WULEI = ['#0f0624', '#2b1263', '#5c26ad', '#9647f0', '#cb8aff', '#ecc9ff', '#ffe88a', '#ffffff'];
const PAL_VOID_GOLD = ['#090414', '#230d45', '#521d8c', '#8e38d6', '#cc70ff', '#f3b8ff', '#ffe68a', '#ffffff'];
const PAL_VOID_FIRE = ['#14051f', '#3d0f6e', '#7a22b8', '#b842f0', '#eb78ff', '#ffca66', '#fff2b0', '#ffffff'];
const PAL_ELEM = ['#ffda56', '#62efad', '#6ecbff', '#ff7766', '#d6a1ff'].map(hex);

export function pfxActionDuration(tier: number): number {
  return tier >= 6 ? 2.25 : tier >= 4 ? 1.95 : tier >= 2 ? 1.65 : 1.25;
}

interface TimedFxEntry {
  mod: PixelFXModule;
  opts: Record<string, unknown>;
  startAt: number;
  timeScale: number;
  preRoll?: number;
  endAt?: number;
  fadeOutAt?: number;
  inst: PixelFXInstance | null;
  lastFxT: number;
  stopped?: boolean;
}

export interface PixelFXUltParams {
  realmTier: number; // 0=炼气, 1=筑基, 2=元婴, 3=化神
  t: number;
  u: number;
  tier: number; // 0..6 全部 7 档
  actionActive: boolean;
  actionStart: number;
  still: { start: number; duration: number; tier: number } | null;
  effectiveNow: number;
  heroX500: number;
  heroY500: number;
  foeX500: number;
  shakeX500: number;
  shakeY500: number;
}

export class PixelFXUltRenderer {
  readonly sprite: Sprite;
  private outCanvas: HTMLCanvasElement;
  private outCtx: CanvasRenderingContext2D;
  private pfxCanvas: HTMLCanvasElement;
  private pfxCtx: CanvasRenderingContext2D;
  private imgData: ImageData;
  private frame: PixelFXFrame;
  private texture: Texture;
  private textures: GameTextures;

  private activeSeqKey = '';
  private entries: TimedFxEntry[] = [];

  constructor(textures: GameTextures) {
    this.textures = textures;

    this.outCanvas = document.createElement('canvas');
    this.outCanvas.width = HD_W;
    this.outCanvas.height = HD_H;
    this.outCtx = this.outCanvas.getContext('2d')!;
    this.outCtx.imageSmoothingEnabled = false;

    this.pfxCanvas = document.createElement('canvas');
    this.pfxCanvas.width = PFX_W;
    this.pfxCanvas.height = PFX_H;
    this.pfxCtx = this.pfxCanvas.getContext('2d')!;
    this.pfxCtx.imageSmoothingEnabled = false;
    this.imgData = this.pfxCtx.createImageData(PFX_W, PFX_H);
    this.frame = createFrame(PFX_W, PFX_H);

    this.texture = Texture.from(this.outCanvas);
    this.texture.source.scaleMode = 'nearest';
    this.sprite = new Sprite(this.texture);
    this.sprite.position.set(ZONES.arena.x, ZONES.arena.y);
    this.sprite.width = HD_W;
    this.sprite.height = HD_H;
    this.sprite.visible = false;
  }

  hide(): void {
    if (this.sprite.visible) {
      this.sprite.visible = false;
      this.outCtx.clearRect(0, 0, HD_W, HD_H);
      this.texture.source.update();
    }
    this.activeSeqKey = '';
    this.entries = [];
  }

  render(p: PixelFXUltParams): void {
    const isStill = Boolean(p.still && p.still.tier >= 4);
    const maxDur = pfxActionDuration(p.tier);
    const isAction = Boolean(p.actionActive && p.u >= 0 && p.u <= maxDur);
    if (!isStill && !isAction) {
      this.hide();
      return;
    }

    this.sprite.visible = true;
    clearFrame(this.frame);
    const painter = painterFor(this.frame);

    const rt = max(0, min(3, p.realmTier));
    const hx = round(p.heroX500 * SX_PFX);
    const hy = round(p.heroY500 * SY_PFX);
    const ex = round(p.foeX500 * SX_PFX);
    const ey = round(86 * SY_PFX);
    const floorY = 167;
    const cx = round(PFX_W * 0.5);
    const cy = round(PFX_H * 0.5);

    let drawOverlayFn: ((ctx: CanvasRenderingContext2D) => void) | null = null;

    if (isStill && p.still) {
      const tier = p.still.tier;
      const v = clamp01((p.effectiveNow - p.still.start) / max(1, p.still.duration));
      const seqKey = `still|${tier}|${rt}|${p.still.start}`;
      this.ensureSequence(seqKey, () => this.buildStillEntries(tier, rt, cx, cy, floorY));
      this.renderStillBackdrop(painter, tier, rt, v, cx, cy);
      this.stepAndDrawEntries(v, 'back');
      this.renderStillTaoistAura(painter, tier, rt, v, p.t, cx, cy);
      this.stepAndDrawEntries(v, 'front');
      this.renderStillFinishCue(painter, tier, rt, v, cx, cy);
      drawOverlayFn = (ctx) => this.drawStillArtOverlays(ctx, tier, rt, v, cx * 2, cy * 2);
    } else if (isAction) {
      const tier = max(0, min(6, p.tier));
      const u = p.u;
      const seqKey = `act|${tier}|${rt}|${p.actionStart}`;
      this.ensureSequence(seqKey, () => this.buildActionEntries(tier, rt, hx, hy, ex, ey, floorY));
      this.renderActionBackdrop(painter, tier, rt, u);
      this.stepAndDrawEntries(u, 'back');
      this.renderActionTaoistLayer(painter, tier, rt, u, p.t, hx, hy, ex, ey, floorY);
      this.stepAndDrawEntries(u, 'front');
      drawOverlayFn = (ctx) => this.drawActionArtOverlays(ctx, tier, rt, u, hx * 2, hy * 2, ex * 2, ey * 2);
    }

    composite(this.frame, this.imgData.data, null, isStill ? 0.96 : 1.12);
    this.pfxCtx.putImageData(this.imgData, 0, 0);

    const g = this.outCtx;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, HD_W, HD_H);
    g.save();
    if (abs(p.shakeX500) > 0.1 || abs(p.shakeY500) > 0.1) {
      g.translate(round(p.shakeX500 * SX_PFX) * 2, round(p.shakeY500 * SY_PFX) * 2);
    }
    g.imageSmoothingEnabled = false;
    g.drawImage(this.pfxCanvas, 0, 0, PFX_W, PFX_H, 0, 0, HD_W, HD_H);
    if (drawOverlayFn) drawOverlayFn(g);
    g.restore();

    this.texture.source.update();
  }

  // ===================== 确定性时间轴驱动 =====================

  private ensureSequence(key: string, builder: () => TimedFxEntry[]): void {
    if (this.activeSeqKey === key) return;
    this.activeSeqKey = key;
    this.entries = builder();
  }

  private advanceEntryTo(entry: TimedFxEntry, targetTimeline: number): boolean {
    if (targetTimeline < entry.startAt) return false;
    if (entry.endAt !== undefined && targetTimeline > entry.endAt) return false;
    const targetFxT = (entry.preRoll ?? 0) + (targetTimeline - entry.startAt) * entry.timeScale;
    if (targetFxT < 0) return false;

    if (!entry.inst || targetFxT < entry.lastFxT - 0.001) {
      entry.inst = createFx(entry.mod, entry.opts);
      entry.lastFxT = 0;
      entry.stopped = false;
    }

    if (entry.fadeOutAt !== undefined && targetTimeline >= entry.fadeOutAt && !entry.stopped) {
      entry.inst.stop();
      entry.stopped = true;
    }

    let delta = targetFxT - entry.lastFxT;
    if (delta > 0.0001) {
      const step = 1 / 60;
      let guard = 0;
      while (delta > 0.0001 && guard < 360) {
        const dt = min(step, delta);
        entry.inst.update(dt);
        delta -= dt;
        guard++;
      }
      entry.lastFxT = targetFxT;
    }
    return !entry.inst.done();
  }

  private stepAndDrawEntries(timelineVal: number, layer: 'back' | 'front'): void {
    for (const e of this.entries) {
      if (layer === 'back') {
        if (!this.advanceEntryTo(e, timelineVal)) continue;
      } else {
        if (!e.inst || timelineVal < e.startAt || (e.endAt !== undefined && timelineVal > e.endAt) || e.inst.done()) continue;
      }
      e.inst!.draw(this.frame, layer);
    }
  }

  // ===================== 1. 4/5/6 档时停序列（随四境界逐阶升华！） =====================

  private buildStillEntries(tier: number, rt: number, cx: number, cy: number, floorY: number): TimedFxEntry[] {
    const list: TimedFxEntry[] = [];
    if (tier === 4) {
      // 炼气：仅像素时钟；筑基+：补底部青金符文阵；化神：额外加苍金耀斑
      if (rt >= 1) {
        list.push({
          mod: pfxRuneCircle,
          opts: { x: cx, y: floorY - 8, palette: rt >= 3 ? PAL_TAIXU_GOLD : PAL_TAIXU, light: 0.85, seed: 41 + rt },
          startAt: 0,
          timeScale: 2.2,
          inst: null,
          lastFxT: 0,
        });
      }
      list.push({
        mod: pfxTimeStop,
        opts: { x: cx, y: cy + 42, palette: rt >= 3 ? PAL_TAIXU_GOLD : PAL_TAIXU, light: 0.88, seed: 14 + rt },
        startAt: 0,
        timeScale: 2.65,
        inst: null,
        lastFxT: 0,
      });
      if (rt >= 3) {
        list.push({
          mod: pfxSunburst,
          opts: { x: cx, y: cy, palette: PAL_TAIXU_GOLD, rays: 10, light: 0.55, seed: 49 },
          startAt: 0.08,
          timeScale: 1.8,
          inst: null,
          lastFxT: 0,
        });
      }
      return list;
    }

    if (tier === 5) {
      list.push({
        mod: pfxRuneCircle,
        opts: { x: cx, y: floorY - 10, palette: rt >= 3 ? PAL_TAIXU_GOLD : PAL_JADE, light: 0.9, seed: 51 + rt },
        startAt: 0,
        timeScale: 2.3,
        inst: null,
        lastFxT: 0,
      });
      // 筑基+ 才启天降金色圣光扇束，化神拉满 13 道天尊圣光
      if (rt >= 1) {
        list.push({
          mod: pfxHolyPillar,
          opts: {
            x: cx,
            y: floorY - 8,
            palette: rt >= 2 ? PAL_TAIXU_GOLD : PAL_JADE,
            shafts: 5 + rt * 2,
            light: rt >= 3 ? 0.82 : 0.62,
            seed: 52 + rt,
          },
          startAt: 0,
          preRoll: 0.32,
          timeScale: 1.25,
          inst: null,
          lastFxT: 0,
        });
      }
      return list;
    }

    // 6 档时停：炼气(黑日日冕) → 筑基(+底部紫金符阵) → 元婴(+虚空裂隙) → 化神(+黑日紫金耀斑+全屏千辐金轮)
    if (rt >= 1) {
      list.push({
        mod: pfxRuneCircle,
        opts: { x: cx, y: floorY - 8, palette: PAL_VOID_GOLD, light: 0.9, seed: 61 + rt },
        startAt: 0,
        timeScale: 2.4,
        inst: null,
        lastFxT: 0,
      });
    }
    list.push({
      mod: pfxEclipse,
      opts: {
        x: cx,
        y: cy - 4,
        palette: PAL_VOID_GOLD,
        pearl: rt >= 3 ? ['#8c45cc', '#ffd266', '#fff5cc', '#ffffff'] : ['#6a45b0', '#cc9eff', '#fff0b8', '#ffffff'],
        light: 0.88,
        seed: 62 + rt,
      },
      startAt: 0,
      timeScale: 2.3,
      inst: null,
      lastFxT: 0,
    });
    if (rt >= 2) {
      list.push({
        mod: pfxPortal,
        opts: { x: cx, y: cy + 30, palette: PAL_VOID_GOLD, width: 18 + rt * 2, height: 28 + rt * 2, light: 0.78, seed: 63 + rt },
        startAt: 0.04,
        timeScale: 2.0,
        inst: null,
        lastFxT: 0,
      });
    }
    return list;
  }

  // ===================== 2. 0~6 全 7 档 × 四境界阶梯跃升序列 =====================

  private buildActionEntries(
    tier: number,
    rt: number,
    hx: number,
    _hy: number,
    ex: number,
    ey: number,
    floorY: number,
  ): TimedFxEntry[] {
    // ── 0 档 · 灵符破煞 ────────────────────────────────────────
    // 炼气(0)：单次青蓝 ManaBurst 符文爆破
    // 筑基(1)：+ 翡翠脚下 RuneCircle + 青翠双段 ManaBurst 连锁爆破
    // 元婴(2)：+ 金丹飞阵直轰光束 + 双重鎏金 ManaBurst + 太阳耀斑 Sunburst
    // 化神(3)：+ 鎏金 PlasmaExplosion 核爆 + 天降 Smite 圣光重锤劈地 + 千辐金轮！
    if (tier === 0) {
      const pal = rt === 0 ? PAL_TAIXU : rt === 1 ? PAL_JADE : PAL_TAIXU_GOLD;
      const list: TimedFxEntry[] = [
        {
          mod: pfxManaBurst,
          opts: { x: ex, y: floorY - 22, palette: pal, seed: 101 + rt },
          startAt: 0.30,
          timeScale: 1.48,
          inst: null,
          lastFxT: 0,
        },
      ];
      if (rt >= 1) {
        list.push(
          {
            mod: pfxRuneCircle,
            opts: { x: ex, y: floorY - 2, palette: pal, light: 0.78, seed: 104 + rt },
            startAt: 0.22,
            fadeOutAt: 0.88,
            endAt: 1.22,
            timeScale: 2.2,
            inst: null,
            lastFxT: 0,
          },
          {
            mod: pfxManaBurst,
            opts: { x: ex - 24, y: floorY - 28, palette: PAL_TAIXU_GOLD, seed: 105 + rt },
            startAt: 0.42,
            timeScale: 1.6,
            inst: null,
            lastFxT: 0,
          },
        );
      }
      if (rt >= 2) {
        list.push({
          mod: pfxSunburst,
          opts: { x: ex, y: ey, palette: PAL_TAIXU_GOLD, rays: 6 + rt * 2, light: 0.85, seed: 102 + rt },
          startAt: 0.43,
          fadeOutAt: 0.88,
          endAt: 1.20,
          timeScale: 1.9,
          inst: null,
          lastFxT: 0,
        });
      }
      if (rt >= 3) {
        list.push(
          {
            mod: pfxPlasmaExp,
            opts: {
              x: ex,
              y: ey,
              palette: PAL_TAIXU_GOLD.slice(0, 7),
              accent: ['#3d1006', '#9e2e0e', '#f26a1c', '#ffc44d', '#ffffff'],
              seed: 108,
            },
            startAt: 0.44,
            timeScale: 1.6,
            inst: null,
            lastFxT: 0,
          },
          {
            mod: pfxSmite,
            opts: { x: ex, y: floorY, palette: PAL_TAIXU_GOLD, stone: '#4c3e2e', seed: 109 },
            startAt: 0.16,
            preRoll: 0.07,
            timeScale: 1.6,
            inst: null,
            lastFxT: 0,
          },
        );
      }
      return list;
    }

    // ── 1 档 · 三清符阵 ────────────────────────────────────────
    // 炼气(0)：身前单阵 + 敌方单道三清光柱
    // 筑基(1)：+ 连锁双 ManaBurst + 青玉 GroundSlam 震波
    // 元婴(2)：+ 左右中 3 道 MagicCircleCast 三清并列齐射光柱 + 金丹镇眼！
    // 化神(3)：+ 鎏金三柱 + 13 道 HolyPillar 仙光扇束 + Sunburst 耀斑 + 金色震波！
    if (tier === 1) {
      const pal = rt >= 3 ? PAL_TAIXU_GOLD : PAL_JADE;
      const list: TimedFxEntry[] = [
        {
          mod: pfxRuneCircle,
          opts: { x: hx + 46, y: floorY - 4, palette: pal, light: 0.85, seed: 111 + rt },
          startAt: 0.02,
          fadeOutAt: 0.56,
          endAt: 0.88,
          timeScale: 1.9,
          inst: null,
          lastFxT: 0,
        },
        {
          mod: pfxMagicCircleCast,
          opts: { x: ex, y: floorY, palette: pal, seed: 112 + rt },
          startAt: 0.14,
          preRoll: 1.02,
          timeScale: 1.62,
          inst: null,
          lastFxT: 0,
        },
        {
          mod: pfxManaBurst,
          opts: { x: ex, y: floorY - 22, palette: pal, seed: 113 + rt },
          startAt: 0.30,
          timeScale: 1.48,
          inst: null,
          lastFxT: 0,
        },
      ];
      if (rt >= 1) {
        list.push({
          mod: pfxGroundSlam,
          opts: { x: ex, y: floorY, palette: pal.slice(0, 7), stone: '#364d4e', reach: 72 + rt * 16, seed: 116 + rt },
          startAt: 0.45,
          timeScale: 1.5,
          inst: null,
          lastFxT: 0,
        });
      }
      if (rt >= 2) {
        // 元婴/化神：真正「三清三柱并立齐射」！
        list.push(
          {
            mod: pfxMagicCircleCast,
            opts: { x: ex - 48, y: floorY, palette: rt >= 3 ? PAL_TAIXU_GOLD : PAL_TAIXU, seed: 114 + rt },
            startAt: 0.18,
            preRoll: 1.02,
            timeScale: 1.68,
            inst: null,
            lastFxT: 0,
          },
          {
            mod: pfxMagicCircleCast,
            opts: { x: ex + 48, y: floorY, palette: PAL_TAIXU_GOLD, seed: 115 + rt },
            startAt: 0.21,
            preRoll: 1.02,
            timeScale: 1.68,
            inst: null,
            lastFxT: 0,
          },
        );
      }
      if (rt >= 3) {
        list.push(
          {
            mod: pfxHolyPillar,
            opts: { x: ex, y: floorY, palette: PAL_TAIXU_GOLD, shafts: 13, seed: 118 },
            startAt: 0.36,
            preRoll: 0.56,
            timeScale: 1.65,
            inst: null,
            lastFxT: 0,
          },
          {
            mod: pfxSunburst,
            opts: { x: ex, y: ey - 8, palette: PAL_TAIXU_GOLD, rays: 10, seed: 119 },
            startAt: 0.44,
            fadeOutAt: 0.92,
            endAt: 1.24,
            timeScale: 1.9,
            inst: null,
            lastFxT: 0,
          },
        );
      }
      return list;
    }

    // ── 2 档 · 离火焚符 ────────────────────────────────────────
    // 炼气(0)：单道白热赤金 FlamePillar 炎柱
    // 筑基(1)：+ 地面横扫 FireRing 火海 + 炎柱加高
    // 元婴(2)：+ 左右中 3 道三昧丹火 FlamePillar 火海 + 丹火 GroundSlam 裂地飞石 + 金丹悬空助燃！
    // 化神(3)：+ 炽金焚天 FireTornado 炎龙卷 + 焚天 BigExplosion 蘑菇炎云 + 悬浮仙山压顶！
    if (tier === 2) {
      const list: TimedFxEntry[] = [
        {
          mod: pfxFlamePillar,
          opts: { x: ex, y: floorY, palette: PAL_LIHUO, stone: '#4c342f', height: 96 + rt * 16, seed: 201 + rt },
          startAt: 0.14,
          preRoll: 0.11,
          timeScale: 1.42,
          inst: null,
          lastFxT: 0,
        },
      ];
      if (rt >= 1) {
        list.push({
          mod: pfxFireRing,
          opts: { x: ex, y: floorY, palette: PAL_LIHUO, reach: 78 + rt * 16, seed: 202 + rt },
          startAt: 0.24,
          timeScale: 1.52,
          inst: null,
          lastFxT: 0,
        });
      }
      if (rt >= 2) {
        list.push(
          {
            mod: pfxFlamePillar,
            opts: { x: ex - 56, y: floorY, palette: PAL_LIHUO, stone: '#4c342f', height: 84 + rt * 12, seed: 203 + rt },
            startAt: 0.21,
            preRoll: 0.10,
            timeScale: 1.48,
            inst: null,
            lastFxT: 0,
          },
          {
            mod: pfxFlamePillar,
            opts: { x: ex + 56, y: floorY, palette: PAL_LIHUO, stone: '#4c342f', height: 84 + rt * 12, seed: 204 + rt },
            startAt: 0.24,
            preRoll: 0.10,
            timeScale: 1.48,
            inst: null,
            lastFxT: 0,
          },
          {
            mod: pfxGroundSlam,
            opts: { x: ex, y: floorY, palette: PAL_LIHUO.slice(0, 7), stone: '#4e3028', reach: 96 + rt * 12, seed: 205 + rt },
            startAt: 0.45,
            timeScale: 1.45,
            inst: null,
            lastFxT: 0,
          },
        );
      }
      if (rt >= 3) {
        // 化神：炽金焚天炎龙卷 + 焚天蘑菇炎云大爆！
        list.push(
          {
            mod: pfxFireTornado,
            opts: { x: ex, y: floorY - 2, palette: PAL_GOLD_FLAME, height: 120, seed: 207 },
            startAt: 0.42,
            fadeOutAt: 1.28,
            endAt: 1.62,
            timeScale: 1.55,
            inst: null,
            lastFxT: 0,
          },
          {
            mod: pfxBigExp,
            opts: { x: ex, y: floorY, palette: PAL_LIHUO.slice(0, 8), stone: '#4e3028', seed: 208 },
            startAt: 0.46,
            timeScale: 1.55,
            inst: null,
            lastFxT: 0,
          },
        );
      }
      return list;
    }

    // ── 3 档 · 五雷天心符 ────────────────────────────────────────
    // 炼气(0)：1 主雷 + 1 副雷 + 小雷爆
    // 筑基(1)：3 道紫青天雷齐劈 + 雷爆 PlasmaExplosion + GroundSlam 裂石震波
    // 元婴(2)：4 道紫/青/金狂雷 + 金丹雷眼 + 双波 PlasmaExplosion！
    // 化神(3)：5 道跨半屏天劫神雷齐劈 + 双波 PlasmaExplosion + Smite 紫金重锤 + 千辐雷轮劫云！
    if (tier === 3) {
      const list: TimedFxEntry[] = [
        {
          mod: pfxLightning,
          opts: { x: ex, y: floorY, palette: PAL_WULEI, sparks: PAL_TAIXU_GOLD, seed: 301 + rt },
          startAt: 0.14,
          preRoll: 0.22,
          timeScale: 1.72,
          inst: null,
          lastFxT: 0,
        },
        {
          mod: pfxLightning,
          opts: { x: ex - 42, y: floorY, palette: PAL_TAIXU, sparks: PAL_WULEI, seed: 302 + rt },
          startAt: 0.19,
          preRoll: 0.22,
          timeScale: 1.72,
          inst: null,
          lastFxT: 0,
        },
        {
          mod: pfxPlasmaExp,
          opts: {
            x: ex,
            y: ey + 6,
            palette: PAL_WULEI.slice(0, 7),
            accent: ['#1c1104', '#5c380c', '#c88022', '#ffcf52', '#fff7cc'],
            seed: 304 + rt,
          },
          startAt: 0.44,
          timeScale: 1.38,
          inst: null,
          lastFxT: 0,
        },
      ];
      if (rt >= 1) {
        list.push(
          {
            mod: pfxLightning,
            opts: { x: ex + 44, y: floorY, palette: PAL_TAIXU_GOLD, sparks: PAL_WULEI, seed: 303 + rt },
            startAt: 0.22,
            preRoll: 0.22,
            timeScale: 1.72,
            inst: null,
            lastFxT: 0,
          },
          {
            mod: pfxGroundSlam,
            opts: { x: ex, y: floorY, palette: PAL_WULEI.slice(0, 7), stone: '#3c3259', reach: 90 + rt * 14, seed: 307 + rt },
            startAt: 0.45,
            timeScale: 1.4,
            inst: null,
            lastFxT: 0,
          },
        );
      }
      if (rt >= 2) {
        list.push(
          {
            mod: pfxLightning,
            opts: { x: ex - 82, y: floorY, palette: PAL_WULEI, sparks: PAL_TAIXU, seed: 305 + rt },
            startAt: 0.25,
            preRoll: 0.22,
            timeScale: 1.75,
            inst: null,
            lastFxT: 0,
          },
          {
            mod: pfxPlasmaExp,
            opts: {
              x: ex - 22,
              y: ey - 10,
              palette: PAL_TAIXU_GOLD.slice(0, 7),
              accent: ['#1c0a30', '#5a1ea8', '#a052ff', '#e4b8ff', '#ffffff'],
              seed: 308 + rt,
            },
            startAt: 0.54,
            timeScale: 1.45,
            inst: null,
            lastFxT: 0,
          },
        );
      }
      if (rt >= 3) {
        list.push(
          {
            mod: pfxLightning,
            opts: { x: ex + 82, y: floorY, palette: PAL_TAIXU_GOLD, sparks: PAL_WULEI, seed: 306 },
            startAt: 0.27,
            preRoll: 0.22,
            timeScale: 1.75,
            inst: null,
            lastFxT: 0,
          },
          {
            mod: pfxSmite,
            opts: { x: ex, y: floorY, palette: PAL_WULEI, stone: '#3d305c', seed: 309 },
            startAt: 0.14,
            preRoll: 0.07,
            timeScale: 1.55,
            inst: null,
            lastFxT: 0,
          },
        );
      }
      return list;
    }

    // ── 4 档 · 太虚镇符（必杀）──────────────────────────────────
    // 炼气(0)：坍缩 Implosion + 单波苍蓝 PlasmaExplosion + 青金星光束
    // 筑基(1)：+ 青金星陨流星雨 StarFall + GroundSlam 地面震波
    // 元婴(2)：+ 金丹飞阵 + 第二波鎏金 PlasmaExplosion + 双区 StarFall 密集星陨雨！
    // 化神(3)：+ 全屏贯穿白金主炮 + 3 区覆屏 StarFall + Sunburst 耀斑 + 紫金 Smite 重锤 + 千辐金轮！
    if (tier === 4) {
      const list: TimedFxEntry[] = [
        {
          mod: pfxImplosion,
          opts: { x: ex, y: ey, palette: PAL_TAIXU.slice(0, 7), seed: 401 + rt },
          startAt: 0.08,
          preRoll: 0.14,
          timeScale: 2.38,
          inst: null,
          lastFxT: 0,
        },
        {
          mod: pfxPlasmaExp,
          opts: {
            x: ex,
            y: ey,
            palette: PAL_TAIXU.slice(0, 7),
            accent: ['#2e1d08', '#7d4d12', '#d48d24', '#ffd866', '#fff8cc'],
            seed: 402 + rt,
          },
          startAt: 0.43,
          timeScale: 1.25,
          inst: null,
          lastFxT: 0,
        },
      ];
      if (rt >= 1) {
        list.push(
          {
            mod: pfxStarFall,
            opts: { x: ex - 18, y: floorY - 2, palette: PAL_TAIXU, seed: 411 + rt },
            startAt: 0.06,
            timeScale: 1.48,
            inst: null,
            lastFxT: 0,
          },
          {
            mod: pfxGroundSlam,
            opts: {
              x: ex,
              y: floorY,
              palette: PAL_TAIXU.slice(0, 7),
              stone: '#304a62',
              reach: 96 + rt * 16,
              seed: 409 + rt,
            },
            startAt: 0.44,
            timeScale: 1.35,
            inst: null,
            lastFxT: 0,
          },
        );
      }
      if (rt >= 2) {
        list.push(
          {
            mod: pfxPlasmaExp,
            opts: {
              x: ex + 28,
              y: ey - 16,
              palette: PAL_TAIXU_GOLD.slice(0, 7),
              accent: ['#082442', '#125a96', '#2cb0e8', '#8cf2ff', '#ffffff'],
              seed: 408 + rt,
            },
            startAt: 0.54,
            timeScale: 1.35,
            inst: null,
            lastFxT: 0,
          },
          {
            mod: pfxStarFall,
            opts: { x: ex - 96, y: floorY - 2, palette: PAL_TAIXU_GOLD, seed: 412 + rt },
            startAt: 0.14,
            timeScale: 1.55,
            inst: null,
            lastFxT: 0,
          },
        );
      }
      if (rt >= 3) {
        list.push(
          {
            mod: pfxStarFall,
            opts: { x: ex + 52, y: floorY - 2, palette: PAL_TAIXU, seed: 413 },
            startAt: 0.22,
            timeScale: 1.55,
            inst: null,
            lastFxT: 0,
          },
          {
            mod: pfxSunburst,
            opts: { x: ex, y: ey, palette: PAL_TAIXU_GOLD, rays: 12, seed: 414 },
            startAt: 0.44,
            fadeOutAt: 1.35,
            endAt: 1.75,
            timeScale: 1.7,
            inst: null,
            lastFxT: 0,
          },
          {
            mod: pfxSmite,
            opts: { x: ex, y: floorY, palette: PAL_TAIXU, stone: '#304a62', seed: 415 },
            startAt: 0.16,
            preRoll: 0.07,
            timeScale: 1.52,
            inst: null,
            lastFxT: 0,
          },
        );
      }
      return list;
    }

    // ── 5 档 · 九宫封魔阵（必杀 · 0 直条！）───────────────────────
    // 炼气(0)：底部 RuneCircle + 居中单道翡翠灵焰龙卷 FireTornado + Smite 砸地裂纹
    // 筑基(1)：+ 9 道金色 HolyPillar 圣光扇束 + GroundSlam 双月牙震波与碎石
    // 元婴(2)：+ 左右中 **3 道翡翠鎏金灵焰龙卷大阵** + Sunburst 耀斑 + 金丹镇压阵眼！
    // 化神(3)：+ 15 道鎏金仙光扇 + 翡翠鎏金 BigExplosion 丹爆蘑菇烟柱 + 千辐金轮 + 悬浮仙山压顶！
    if (tier === 5) {
      const list: TimedFxEntry[] = [
        {
          mod: pfxRuneCircle,
          opts: { x: ex, y: floorY - 2, palette: PAL_JADE, seed: 501 + rt },
          startAt: 0.02,
          fadeOutAt: 1.55,
          endAt: 1.95,
          timeScale: 2.0,
          inst: null,
          lastFxT: 0,
        },
        {
          mod: pfxSmite,
          opts: { x: ex, y: floorY, palette: PAL_JADE, stone: '#3b4e54', seed: 502 + rt },
          startAt: 0.14,
          preRoll: 0.07,
          timeScale: 1.52,
          inst: null,
          lastFxT: 0,
        },
        {
          mod: pfxFireTornado,
          opts: {
            x: ex,
            y: floorY - 2,
            palette: rt >= 3 ? PAL_GOLD_FLAME : PAL_JADE_FLAME,
            height: 92 + rt * 14,
            seed: 511 + rt,
          },
          startAt: 0.42,
          fadeOutAt: 1.52,
          endAt: 1.92,
          timeScale: 1.55,
          inst: null,
          lastFxT: 0,
        },
      ];
      if (rt >= 1) {
        list.push(
          {
            mod: pfxHolyPillar,
            opts: { x: ex, y: floorY, palette: PAL_TAIXU_GOLD, shafts: 7 + rt * 3, seed: 503 + rt },
            startAt: 0.36,
            preRoll: 0.52,
            timeScale: 1.48,
            inst: null,
            lastFxT: 0,
          },
          {
            mod: pfxGroundSlam,
            opts: {
              x: ex,
              y: floorY,
              palette: PAL_JADE.slice(0, 7),
              stone: '#384c52',
              reach: 102 + rt * 16,
              seed: 504 + rt,
            },
            startAt: 0.44,
            timeScale: 1.35,
            inst: null,
            lastFxT: 0,
          },
        );
      }
      if (rt >= 2) {
        // 元婴/化神：三龙卷合围封魔大阵！
        list.push(
          {
            mod: pfxFireTornado,
            opts: { x: ex - 60, y: floorY - 2, palette: PAL_JADE_FLAME, height: 78 + rt * 10, seed: 513 + rt },
            startAt: 0.46,
            fadeOutAt: 1.48,
            endAt: 1.88,
            timeScale: 1.6,
            inst: null,
            lastFxT: 0,
          },
          {
            mod: pfxFireTornado,
            opts: { x: ex + 60, y: floorY - 2, palette: PAL_JADE_FLAME, height: 78 + rt * 10, seed: 514 + rt },
            startAt: 0.48,
            fadeOutAt: 1.48,
            endAt: 1.88,
            timeScale: 1.6,
            inst: null,
            lastFxT: 0,
          },
          {
            mod: pfxSunburst,
            opts: { x: ex, y: ey - 6, palette: rt >= 3 ? PAL_TAIXU_GOLD : PAL_JADE, rays: 8 + rt * 2, seed: 512 + rt },
            startAt: 0.44,
            fadeOutAt: 1.32,
            endAt: 1.72,
            timeScale: 1.7,
            inst: null,
            lastFxT: 0,
          },
        );
      }
      if (rt >= 3) {
        // 化神：叠加炽金三段连爆蘑菇烟柱 + 阵眼天雷！
        list.push(
          {
            mod: pfxBigExp,
            opts: { x: ex, y: floorY, palette: PAL_JADE_FLAME.slice(0, 8), stone: '#364d4e', seed: 518 },
            startAt: 0.46,
            timeScale: 1.5,
            inst: null,
            lastFxT: 0,
          },
          {
            mod: pfxLightning,
            opts: { x: ex - 60, y: floorY, palette: PAL_TAIXU_GOLD, sparks: PAL_JADE, seed: 519 },
            startAt: 0.18,
            preRoll: 0.22,
            timeScale: 1.72,
            inst: null,
            lastFxT: 0,
          },
        );
      }
      return list;
    }

    // ── 6 档 · 万符归墟（超必杀）─────────────────────────────────
    // 炼气(0)：高空黑洞天门 + 暗炎黑星 DarkExplosion + 左右 2 道天劫神雷 + 描金敕令
    // 筑基(1)：+ 虚空裂隙 Portal + GroundSlam 双月牙横扫 + 第 3 道中央鎏金神雷
    // 元婴(2)：+ 紫金三段连爆蘑菇云 BigExplosion + 第 4 道外侧神雷 + 金丹天门共鸣！
    // 化神(3)：+ 左右双 Portal 撕裂苍穹 + 5 道跨屏五色天劫神雷 + 双波核爆（紫金 + 炽金 BigExplosion）+ Sunburst 天尊耀斑 + 千辐金轮 + 悬浮仙山托举敕令！
    const list: TimedFxEntry[] = [
      {
        mod: pfxBlackHole,
        opts: { x: ex, y: 132, palette: PAL_VOID_GOLD, seed: 601 + rt },
        startAt: 0.04,
        fadeOutAt: 1.78,
        endAt: 2.20,
        timeScale: 1.65,
        inst: null,
        lastFxT: 0,
      },
      {
        mod: pfxDarkExp,
        opts: { x: ex, y: floorY, palette: PAL_VOID_GOLD, seed: 602 + rt },
        startAt: 0.18,
        preRoll: 0.10,
        timeScale: 1.55,
        inst: null,
        lastFxT: 0,
      },
      {
        mod: pfxLightning,
        opts: { x: ex - 54, y: floorY, palette: PAL_VOID_GOLD, sparks: PAL_TAIXU_GOLD, seed: 603 + rt },
        startAt: 0.14,
        preRoll: 0.22,
        timeScale: 1.72,
        inst: null,
        lastFxT: 0,
      },
      {
        mod: pfxLightning,
        opts: { x: ex + 54, y: floorY, palette: PAL_TAIXU, sparks: PAL_TAIXU_GOLD, seed: 604 + rt },
        startAt: 0.16,
        preRoll: 0.22,
        timeScale: 1.72,
        inst: null,
        lastFxT: 0,
      },
    ];
    if (rt >= 1) {
      list.push(
        {
          mod: pfxPortal,
          opts: { x: ex, y: floorY - 6, palette: PAL_VOID_GOLD, width: 20 + rt * 2, height: 32 + rt * 2, seed: 611 + rt },
          startAt: 0.06,
          fadeOutAt: 0.56,
          endAt: 0.88,
          timeScale: 1.8,
          inst: null,
          lastFxT: 0,
        },
        {
          mod: pfxLightning,
          opts: { x: ex, y: floorY, palette: PAL_TAIXU_GOLD, sparks: PAL_VOID_GOLD, seed: 606 + rt },
          startAt: 0.20,
          preRoll: 0.22,
          timeScale: 1.72,
          inst: null,
          lastFxT: 0,
        },
        {
          mod: pfxGroundSlam,
          opts: {
            x: ex,
            y: floorY,
            palette: PAL_VOID_GOLD.slice(0, 7),
            stone: '#483862',
            reach: 110 + rt * 16,
            seed: 605 + rt,
          },
          startAt: 0.45,
          timeScale: 1.35,
          inst: null,
          lastFxT: 0,
        },
      );
    }
    if (rt >= 2) {
      list.push(
        {
          mod: pfxBigExp,
          opts: { x: ex, y: floorY, palette: PAL_VOID_FIRE, stone: '#4b3868', seed: 612 + rt },
          startAt: 0.45,
          timeScale: 1.45,
          inst: null,
          lastFxT: 0,
        },
        {
          mod: pfxLightning,
          opts: { x: ex - 102, y: floorY, palette: PAL_WULEI, sparks: PAL_TAIXU_GOLD, seed: 614 + rt },
          startAt: 0.24,
          preRoll: 0.22,
          timeScale: 1.75,
          inst: null,
          lastFxT: 0,
        },
      );
    }
    if (rt >= 3) {
      // 化神终极天尊态：双侧空间裂隙 + 第 5 道雷 + 炽金天尊二段蘑菇核爆 + 太阳耀斑！
      list.push(
        {
          mod: pfxPortal,
          opts: { x: ex - 88, y: floorY - 12, palette: PAL_TAIXU, width: 16, height: 28, seed: 615 },
          startAt: 0.08,
          fadeOutAt: 1.2,
          endAt: 1.55,
          timeScale: 2.0,
          inst: null,
          lastFxT: 0,
        },
        {
          mod: pfxPortal,
          opts: { x: ex + 88, y: floorY - 12, palette: PAL_TAIXU_GOLD, width: 16, height: 28, seed: 616 },
          startAt: 0.08,
          fadeOutAt: 1.2,
          endAt: 1.55,
          timeScale: 2.0,
          inst: null,
          lastFxT: 0,
        },
        {
          mod: pfxLightning,
          opts: { x: ex + 102, y: floorY, palette: PAL_TAIXU_GOLD, sparks: PAL_VOID_GOLD, seed: 617 },
          startAt: 0.26,
          preRoll: 0.22,
          timeScale: 1.75,
          inst: null,
          lastFxT: 0,
        },
        {
          mod: pfxBigExp,
          opts: { x: ex - 32, y: floorY, palette: PAL_GOLD_FLAME.slice(0, 8), stone: '#524034', seed: 618 },
          startAt: 0.62,
          timeScale: 1.55,
          inst: null,
          lastFxT: 0,
        },
        {
          mod: pfxSunburst,
          opts: { x: ex, y: ey - 8, palette: PAL_TAIXU_GOLD, rays: 12, seed: 619 },
          startAt: 0.45,
          fadeOutAt: 1.55,
          endAt: 1.95,
          timeScale: 1.6,
          inst: null,
          lastFxT: 0,
        },
      );
    }
    return list;
  }

  // ===================== 3. 像素原生道门与境界法相基元 =====================

  private fillDimVeil(p: PixelFXPainter, colHex: string, alpha: number): void {
    const c = hex(colHex);
    const a = clamp01(alpha);
    if (a <= 0.01) return;
    const r = c & 255;
    const g = (c >>> 8) & 255;
    const b = (c >>> 16) & 255;
    const packed = ((round(a * 255) & 255) << 24) | (b << 16) | (g << 8) | r;
    const buf = this.frame.color;
    for (let i = 0; i < buf.length; i++) buf[i] = packed;
    p.reset();
  }

  /** 像素原生道家 {8/3} 八芒星八卦阵 */
  private drawPixelBagua(
    p: PixelFXPainter,
    cx: number,
    cy: number,
    r: number,
    rot: number,
    pal: number[],
    alpha = 1,
  ): void {
    if (r < 4 || alpha <= 0.02) return;
    p.place(cx, cy, false, 0);
    p.fade = clamp01(alpha);
    p.ring(0, 0, r, 1.2, pal[5], 0.85);
    p.ring(0, 0, r * 0.84, 1, pal[4], 0.72);
    p.glowRing(0, 0, r, 5, pal[4], 0.28);

    const pt = (i: number, k: number): [number, number] => [
      cos(rot + (i * TAU) / 8) * r * k,
      sin(rot + (i * TAU) / 8) * r * k,
    ];
    for (let i = 0; i < 8; i++) {
      const [x1, y1] = pt(i, 0.98);
      const [x2, y2] = pt(i + 1, 0.98);
      const [q1x, q1y] = pt(i, 0.83);
      const [q2x, q2y] = pt(i + 3, 0.83);
      p.line(x1, y1, x2, y2, pal[5], 0.82);
      p.line(q1x, q1y, q2x, q2y, pal[4], 0.62);
      const [s1x, s1y] = pt(i, 1.04);
      const [s2x, s2y] = pt(i, 0.86);
      p.line(s1x, s1y, s2x, s2y, WHITE, 0.88);
      p.glow(s1x, s1y, 5, pal[6], 0.34);
    }
    p.reset();
  }

  /** 化神专属法相：像素千辐金轮（直接画进双缓冲，16 道放射金辐 + 鎏金双轮 + 璀璨星点，辨识度瞬间拉满！） */
  private drawPixelDharmaWheel(
    p: PixelFXPainter,
    cx: number,
    cy: number,
    r: number,
    rot: number,
    alpha = 1,
  ): void {
    if (r < 8 || alpha <= 0.02) return;
    const palG = fit(PAL_TAIXU_GOLD, 8);
    p.place(cx, cy, false, 0);
    p.fade = clamp01(alpha);
    p.glow(0, 0, r * 1.15, palG[4], 0.34);
    p.ring(0, 0, r, 1.6, palG[5], 0.92);
    p.ring(0, 0, r * 0.85, 1.0, WHITE, 0.8);
    p.ring(0, 0, r * 0.56, 1.2, palG[4], 0.82);
    p.glowRing(0, 0, r, 6, palG[4], 0.38);

    for (let i = 0; i < 16; i++) {
      const a = rot + (i * TAU) / 16;
      const major = i % 2 === 0;
      const rIn = r * 0.56;
      const rOut = r * (major ? 1.18 : 1.06);
      p.line(cos(a) * rIn, sin(a) * rIn, cos(a) * rOut, sin(a) * rOut, major ? WHITE : palG[5], major ? 0.95 : 0.72);
      if (major) {
        const px = cos(a) * r * 0.93;
        const py = sin(a) * r * 0.93;
        p.circle(px, py, 1.6, WHITE);
        p.glow(px, py, 5, palG[5], 0.45);
      }
    }
    p.reset();
  }

  private drawPixelTalisman(
    p: PixelFXPainter,
    x: number,
    y: number,
    angle: number,
    scale: number,
    paperC: number,
    runeC: number,
    glowC: number,
    trailLen: number,
    t: number,
    alpha = 1,
  ): void {
    if (alpha <= 0.02) return;
    p.place(x, y, false, angle);
    p.fade = clamp01(alpha);
    const L = max(5, round(9 * scale));
    const W = max(3, round(4.5 * scale));
    const ink = hex('#120a10');

    if (trailLen > 2) {
      for (let d = 1; d <= trailLen; d += 1) {
        const u = 1 - d / trailLen;
        const hw = max(0.6, W * 0.48 * u);
        for (let yy = -hw; yy <= hw; yy += 1) {
          p.dot(-L * 0.5 - d, yy, u > 0.65 ? WHITE : glowC, u * 0.88);
        }
      }
      p.glowLine(-L * 0.5 - trailLen * 0.75, 0, L * 0.2, 0, 5, glowC, 0.32);
    }

    const flameL = 3 + abs(sin(t * 26 + x * 0.2)) * 4.5 * scale;
    p.line(-L * 0.5, 0, -L * 0.5 - flameL, sin(t * 31 + y) * 1.4, (u) => (u < 0.45 ? WHITE : glowC), (u) => 1 - u * 0.6);

    p.rect(-L * 0.5 - 1, -W * 0.5 - 1, L + 2, W + 2, ink);
    p.rect(-L * 0.5, -W * 0.5, L, W, paperC);
    p.line(-L * 0.5, -W * 0.5, L * 0.5 - 1, -W * 0.5, WHITE, 0.8);
    p.line(L * 0.26, -W * 0.28, L * 0.26, W * 0.28, runeC);
    p.line(0, -W * 0.22, -L * 0.24, W * 0.22, runeC);
    p.glow(0, 0, 8 * scale, glowC, 0.45);
    p.reset();
  }

  private drawPixelArcaneBeam(
    p: PixelFXPainter,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    width: number,
    t: number,
    pal: number[],
    alpha = 1,
  ): void {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const L = Math.hypot(dx, dy);
    if (L < 4 || alpha <= 0.02) return;
    const ang = atan2(dy, dx);
    const C = fit(pal, 8);
    const LV = [WHITE, C[6], C[5], C[4], C[3], C[2]];
    const ph = fract(t * 0.95);

    p.place(x0, y0, false, ang);
    p.fade = clamp01(alpha);

    for (let d = 0; d <= L; d += 1) {
      const w = width * (1 + 0.14 * sin(d * 0.22 - ph * TAU * 8)) * min(1, (d + 4) / 10);
      const pulse = fract(d * 0.018 - ph * 5) < 0.09 ? 1 : 0;
      const hw = Math.ceil(w * 1.35);
      for (let q0 = -hw; q0 <= hw; q0 += 1) {
        const q = abs(q0) / max(0.5, w);
        if (q > 1.32) continue;
        let lv = q < 0.22 ? 0 : q < 0.44 ? 1 : q < 0.68 ? 2 : q < 0.88 ? 3 : q < 1.04 ? 4 : 5;
        lv = max(0, lv - pulse);
        if (lv === 5 && BAYER[((round(q0 + 16) & 3) << 2) | (round(d) & 3)] > (1.32 - q) / 0.28) continue;
        p.px(d, q0, LV[lv]);
      }
      for (let s = 0; s < 3; s++) {
        const a = d * 0.13 - ph * TAU * 6 + (s * TAU) / 3;
        const off = sin(a) * w * 1.18;
        if (cos(a) > -0.15) p.dot(d, off, cos(a) > 0.55 ? WHITE : C[6]);
      }
      if ((d & 15) === 0) p.glow(d, 0, w * 2.8 + 7, C[4], 0.28);
    }

    const fr = 4.8 + sin(t * 36) * 0.8;
    p.circle(0, 0, fr + 1.5, C[4]);
    p.circle(0, 0, fr, C[6]);
    p.circle(0, 0, fr * 0.55, WHITE);
    p.glow(0, 0, 28, C[5], 0.78);
    sparkle(p, 0, 0, 10 + sin(t * 28) * 2, WHITE, C[5], 0.6);

    const ir = 6.0 + sin(t * 42) * 0.9;
    p.circle(L, 0, ir + 1.5, C[4]);
    p.circle(L, 0, ir, C[6]);
    p.circle(L, 0, ir * 0.55, WHITE);
    p.glow(L, 0, 38, C[5], 0.9);
    p.glow(L, 0, 16, WHITE, 0.6);
    const r = rng(404, floor(t * 30));
    for (let i = 0; i < 28; i++) {
      const a = PI + r.range(-1.2, 1.2);
      const dist = r.range(4, 32);
      const px = L + cos(a) * dist;
      const py = sin(a) * dist;
      p.line(px, py, px - cos(a) * 4, py - sin(a) * 4, i % 3 === 0 ? WHITE : C[6], 0.92);
    }
    p.reset();
  }

  private drawPixelCrossSlash(
    p: PixelFXPainter,
    cx: number,
    cy: number,
    spanX: number,
    spanY: number,
    palA: number[],
    palB: number[],
    alpha = 1,
  ): void {
    if (alpha <= 0.02) return;
    p.place(cx, cy, false, 0);
    p.fade = clamp01(alpha);
    for (let x = -spanX; x <= spanX; x += 1) {
      const u = 1 - abs(x) / max(1, spanX);
      const hh = max(0.5, 6.2 * u * u);
      for (let y = -hh; y <= hh; y += 1) {
        const v = abs(y) / max(0.5, hh);
        p.dot(x, y, v < 0.35 ? WHITE : v < 0.72 ? palA[5] : palA[4], min(1, u * 1.45));
      }
    }
    for (let y = -spanY; y <= spanY; y += 1) {
      const u = 1 - abs(y) / max(1, spanY);
      const hw = max(0.5, 5.2 * u * u);
      for (let x = -hw; x <= hw; x += 1) {
        const v = abs(x) / max(0.5, hw);
        p.dot(x, y, v < 0.35 ? WHITE : v < 0.72 ? palB[5] : palB[4], min(1, u * 1.45));
      }
    }
    p.glowLine(-spanX * 0.9, 0, spanX * 0.9, 0, 9, palA[4], 0.48);
    p.glowLine(0, -spanY * 0.9, 0, spanY * 0.9, 9, palB[4], 0.48);
    p.reset();
  }

  private drawPixelArcBolt(
    p: PixelFXPainter,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    colMain: number,
    colGlow: number,
    seed: number,
    alpha = 1,
  ): void {
    const r = rng(seed, 19);
    const pts = bolt(r, x0, y0, x1, y1, { jag: 0.24, depth: 4 });
    p.place(0, 0);
    p.fade = clamp01(alpha);
    for (let i = 1; i < pts.length; i++) {
      const [ax, ay] = pts[i - 1];
      const [bx, by] = pts[i];
      p.glowLine(ax, ay, bx, by, 5, colGlow, 0.32);
      p.line(ax + 1, ay, bx + 1, by, colMain, 0.78);
      p.line(ax, ay, bx, by, WHITE, 0.95);
    }
    p.reset();
  }

  // ===================== 4. 四境界递进时停氛围层 =====================

  private renderStillBackdrop(p: PixelFXPainter, tier: number, rt: number, v: number, cx: number, cy: number): void {
    const q = clamp01(v * 3.4);
    if (tier === 4) {
      this.fillDimVeil(p, '#040c19', (0.68 + rt * 0.04) * q);
      p.glow(cx, cy, (88 + rt * 16) * q, hex(rt >= 3 ? '#f0b840' : '#1a98df'), 0.28 + rt * 0.06);
    } else if (tier === 5) {
      this.fillDimVeil(p, '#03130e', (0.70 + rt * 0.04) * q);
      p.glow(cx, cy + 16, (94 + rt * 16) * q, hex(rt >= 3 ? '#f0c048' : '#22b882'), 0.28 + rt * 0.06);
    } else {
      this.fillDimVeil(p, '#0a0317', (0.74 + rt * 0.04) * q);
      p.glow(cx, cy, (104 + rt * 18) * q, hex('#9230e0'), 0.34 + rt * 0.06);
    }
  }

  private renderStillTaoistAura(
    p: PixelFXPainter,
    tier: number,
    rt: number,
    v: number,
    t: number,
    cx: number,
    cy: number,
  ): void {
    const q = min(1, sqrt(clamp01(v * 2.6)));
    // 化神专属：所有 4/5/6 时停背后展开巨型旋转像素千辐金轮！
    if (rt >= 3) {
      this.drawPixelDharmaWheel(p, cx, cy, 86 * q, t * 0.9, 0.72 * q);
    }

    if (tier === 4) {
      const palC = fit(PAL_TAIXU, 8);
      const palG = fit(PAL_TAIXU_GOLD, 8);
      const r = (54 + rt * 7) * q;
      this.drawPixelBagua(p, cx, cy, r, -v * PI * 0.55, rt >= 3 ? palG : palC, 0.84);
      if (rt >= 2) {
        this.drawPixelBagua(p, cx, cy, r * 0.68, v * PI * 0.9, palG, 0.76);
      }
      for (let i = 0; i < 8 + rt * 4; i++) {
        const a = (TAU * i) / (8 + rt * 4) + v * 0.3;
        sparkle(p, cx + cos(a) * (r + 8), cy + sin(a) * (r + 8), i % 3 === 0 ? 4.5 : 2.5, WHITE, palG[4], 0.45);
      }
      // 筑基+ 才召唤左右远翼燃焰镇符（炼气 0 / 筑基 6 / 元婴 8 / 化神 12 枚）
      if (rt >= 1) {
        const perSide = rt === 1 ? 3 : rt === 2 ? 4 : 6;
        for (let side = -1; side <= 1; side += 2) {
          for (let j = 0; j < perSide; j++) {
            const mid = (perSide - 1) * 0.5;
            const dy = (j - mid) * (104 / max(3, perSide));
            const dx = side * (174 + abs(j - mid) * 16 + (1 - q) * 80);
            this.drawPixelTalisman(
              p,
              cx + dx,
              cy + dy,
              atan2(-dy, -dx),
              1.02,
              j % 2 ? hex('#b8fbff') : hex('#ffe68c'),
              j % 2 ? hex('#12688c') : hex('#c42e22'),
              rt >= 3 ? palG[4] : palC[4],
              14 * (1 - q),
              t,
              0.94,
            );
          }
        }
      }
    } else if (tier === 5) {
      const palJ = fit(PAL_JADE, 8);
      const palG = fit(PAL_TAIXU_GOLD, 8);
      const r = (56 + rt * 7) * q;
      this.drawPixelBagua(p, cx, cy - 4, r, v * PI * 0.65, palG, 0.84);
      if (rt >= 1) {
        this.drawPixelBagua(p, cx, cy - 4, r * 0.72, -v * PI * 1.05, palJ, 0.78);
      }
      if (rt >= 1) {
        const total = rt === 1 ? 6 : rt === 2 ? 9 : 14;
        for (let i = 0; i < total; i++) {
          const a = (TAU * i) / total - PI * 0.5 + v * 0.45;
          this.drawPixelTalisman(
            p,
            cx + cos(a) * (196 + (1 - q) * 65),
            cy + sin(a) * 64,
            PI * 0.5,
            1.08,
            i % 2 ? hex('#ffe480') : hex('#a8ffe0'),
            i % 2 ? hex('#c42e22') : hex('#146850'),
            i % 2 ? palG[4] : palJ[4],
            0,
            t,
            0.95,
          );
        }
      }
    } else {
      const palV = fit(PAL_VOID_GOLD, 8);
      const palG = fit(PAL_TAIXU_GOLD, 8);
      const palC = fit(PAL_TAIXU, 8);
      const r = (58 + rt * 7) * q;
      this.drawPixelBagua(p, cx, cy - 2, r, v * PI * 0.85, palV, 0.88);
      if (rt >= 1) {
        this.drawPixelBagua(p, cx, cy - 2, r * 0.74, -v * PI * 1.2, palG, 0.8);
      }
      // 元婴 2 道 / 化神 4 道蓄势天劫电弧！
      if (rt >= 2 && v > 0.16) {
        const f = floor(v * 24);
        this.drawPixelArcBolt(p, cx - r * 0.9, cy - 10, cx - 235 * q, cy - 42 * q, palV[5], palV[4], 701 + f, 0.78);
        this.drawPixelArcBolt(p, cx + r * 0.9, cy - 10, cx + 235 * q, cy - 42 * q, palC[5], palC[4], 711 + f, 0.78);
        if (rt >= 3) {
          this.drawPixelArcBolt(p, cx - r * 0.85, cy + 16, cx - 250 * q, cy + 38 * q, palG[5], palG[4], 721 + f, 0.78);
          this.drawPixelArcBolt(p, cx + r * 0.85, cy + 16, cx + 250 * q, cy + 38 * q, palG[5], palG[4], 731 + f, 0.78);
        }
      }
      const total = rt === 0 ? 5 : rt === 1 ? 10 : rt === 2 ? 15 : 20;
      for (let i = 0; i < total; i++) {
        const isElem = i % 3 === 0;
        const a = (TAU * i) / total + (isElem ? v * 0.95 : -v * 0.55);
        const rx = isElem ? 186 : 242;
        const ry = isElem ? 58 : 72;
        const sx = cx + cos(a) * (rx + (1 - q) * 65);
        const sy = cy + sin(a) * ry;
        this.drawPixelTalisman(
          p,
          sx,
          sy,
          atan2(cy - sy, cx - sx),
          isElem ? 1.15 : 0.95,
          isElem ? PAL_ELEM[floor(i / 3) % 5] : hex('#ffe68f'),
          hex('#2b0818'),
          isElem ? PAL_ELEM[floor(i / 3) % 5] : palV[4],
          16 * (1 - q),
          t,
          0.95,
        );
      }
    }
  }

  private renderStillFinishCue(p: PixelFXPainter, tier: number, rt: number, v: number, cx: number, cy: number): void {
    if (v <= 0.84) return;
    const n = (v - 0.84) / 0.16;
    const pal = fit(tier === 4 ? PAL_TAIXU : tier === 5 ? PAL_JADE : PAL_VOID_GOLD, 8);
    p.place(0, 0);
    p.beam(cx - 330 * n, cy, cx + 330 * n, cy, (tier === 6 ? 10 : 5) * n + 2 + rt, (_u, rad) => (rad < 0.38 ? WHITE : pal[5]), 1);
    p.glowLine(cx - 330 * n, cy, cx + 330 * n, cy, 14 + rt * 2, pal[4], 0.78 * n);
    p.reset();
  }

  // ===================== 5. 0~6 全 7 档 × 四境界攻击道门层 =====================

  private renderActionBackdrop(p: PixelFXPainter, tier: number, rt: number, u: number): void {
    // 炼气 0/1 档不压暗；化神全档位自带微压暗凸显炽金天威！
    if (tier < 2 && rt < 3) return;
    const maxDur = pfxActionDuration(tier);
    const fadeIn = clamp01(u / 0.18);
    const fadeOut = u > maxDur - 0.35 ? 1 - clamp01((u - (maxDur - 0.35)) / 0.35) : 1;
    const base = tier === 0 ? 0.10 : tier === 1 ? 0.14 : tier === 2 ? 0.12 : tier === 3 ? 0.16 : tier === 6 ? 0.34 : 0.24;
    const alpha = (base + rt * 0.05) * fadeIn * fadeOut;
    const tint =
      tier === 2
        ? '#1a0704'
        : tier === 3
          ? '#0f0620'
          : tier === 4
            ? '#030c1a'
            : tier === 5
              ? '#03130e'
              : tier === 6
                ? '#0b031a'
                : '#140f04';
    this.fillDimVeil(p, tint, alpha);
  }

  private renderActionTaoistLayer(
    p: PixelFXPainter,
    tier: number,
    rt: number,
    u: number,
    t: number,
    hx: number,
    hy: number,
    ex: number,
    ey: number,
    floorY: number,
  ): void {
    // 逐帧量取攻击第 21 帧指尖 / 金丹中心，换算到半分辨率特效层。
    const castX = hx + round([85, 78, 73, 41][rt] * HERO_SCALE / 2);
    const castY = hy - round([205, 204, 207, 211][rt] * HERO_SCALE / 2);
    const prog = clamp01((u - 0.08) / 0.38);
    const postDur = max(0.7, pfxActionDuration(tier) - 0.44);
    const q = clamp01((u - 0.44) / postDur);

    // 化神天尊专属标志：所有档位命中瞬间在敌方背后绽放巨型旋转像素千辐金轮！
    if (rt >= 3 && u > 0.38) {
      const wFade = u < 0.48 ? clamp01((u - 0.38) / 0.10) : 1 - q * 0.92;
      const wheelR = (tier >= 4 ? 76 : 54) * (0.75 + 0.35 * min(1, q * 2.5));
      this.drawPixelDharmaWheel(p, ex, ey - 8, wheelR, t * 1.4, wFade * 0.85);
    }

    if (tier === 0) {
      const pal = fit(rt === 0 ? PAL_TAIXU : rt === 1 ? PAL_JADE : PAL_TAIXU_GOLD, 8);
      // 元婴/化神 0 档出手额外由掌前金丹射出一道贯空金蓝激光束！
      if (rt >= 2 && u > 0.12 && u < 0.48) {
        const taper = u > 0.41 ? 1 - clamp01((u - 0.41) / 0.07) : clamp01((u - 0.12) / 0.08);
        const extend = clamp01((u - 0.12) / 0.16);
        this.drawPixelArcaneBeam(
          p,
          castX + 6,
          castY - 4,
          castX + extend * (ex - castX),
          castY + extend * (ey - castY),
          (rt === 3 ? 5.2 : 3.4) * (0.4 + 0.6 * taper),
          t,
          pal,
          min(1, taper * 1.3),
        );
      }
      if (u > 0.08 && u < 0.54) {
        const fade = u > 0.44 ? 1 - clamp01((u - 0.44) / 0.10) : 1;
        const count = rt === 0 ? 5 : rt === 1 ? 9 : rt === 2 ? 13 : 18;
        for (let i = 0; i < count; i++) {
          const lp = clamp01((prog - (i / count) * 0.28) / 0.72);
          if (lp <= 0.02 || lp >= 1) continue;
          const lane = ((i % 5) - 2) * (10 + rt * 5);
          const x = castX + lp * (ex - castX + 6);
          const y = castY + (ey - castY) * lp + sin(lp * PI) * lane + sin(lp * 12 + i * 2) * 4;
          const isCyan = rt === 1 && i % 2 === 1;
          this.drawPixelTalisman(
            p,
            x,
            y,
            sin(lp * 12 + i) * 0.25,
            0.88 + rt * 0.09,
            isCyan ? hex('#b4ffe8') : hex('#ffe47c'),
            isCyan ? hex('#0e6b58') : hex('#cc2920'),
            pal[4],
            20 * lp + rt * 4,
            t,
            fade,
          );
        }
      }
      if (u > 0.44) {
        this.drawPixelBagua(p, ex, ey, 18 + q * (32 + rt * 14), t * 3.5, pal, (1 - q) * 0.9);
      }
      return;
    }

    if (tier === 1) {
      const pal = fit(rt >= 3 ? PAL_TAIXU_GOLD : PAL_JADE, 8);
      if (u < 0.54) {
        const fade = u > 0.44 ? 1 - clamp01((u - 0.44) / 0.10) : clamp01(u / 0.16);
        this.drawPixelBagua(p, castX + 6, castY, (28 + rt * 10) * clamp01(u / 0.18), t * 4.2, pal, 0.9 * fade);

        const count = rt === 0 ? 7 : rt === 1 ? 12 : rt === 2 ? 17 : 24;
        const rows = max(1, rt);
        for (let i = 0; i < count; i++) {
          const row = i % rows;
          const idxInRow = floor(i / rows);
          const rowCnt = Math.ceil(count / rows);
          const j = idxInRow - (rowCnt - 1) * 0.5;
          const lp = clamp01((prog - row * 0.10) / (1 - row * 0.10));
          if (lp <= 0.02 || lp >= 1) continue;
          const k = lp ** 1.45;
          const x = castX + (ex - castX) * k;
          const spread = j * ((14 + rt * 2.5) * (1 - k * 0.82) * clamp01(lp / 0.34) + sin(k * PI) * 7);
          const y = castY + (ey - castY) * k + 68 * Math.tanh(spread / 68);
          const ang = atan2(ey - y, max(18, ex - x));
          const isGold = rt >= 3 || (rt >= 2 && row === 0);
          this.drawPixelTalisman(
            p,
            x,
            y,
            ang,
            0.94 + rt * 0.07,
            isGold ? hex('#ffe588') : hex('#a8ffe0'),
            isGold ? hex('#b82520') : hex('#12705a'),
            pal[4],
            24 * k + rt * 4,
            t,
            fade,
          );
        }
      }
      if (u > 0.44) {
        this.drawPixelBagua(p, ex, ey, 24 + q * (44 + rt * 14), -t * 3.4, pal, (1 - q) * 0.88);
        // 元婴/化神在三清三柱间拉出金青电链！
        if (rt >= 2 && q < 0.75) {
          const f = floor(t * 24);
          this.drawPixelArcBolt(p, ex - 48, ey - 10, ex, ey - 26, pal[5], pal[4], 150 + f, (1 - q) * 0.85);
          this.drawPixelArcBolt(p, ex, ey - 26, ex + 48, ey - 10, pal[5], pal[4], 160 + f, (1 - q) * 0.85);
        }
      }
      return;
    }

    if (tier === 2) {
      const palF = fit(PAL_LIHUO, 8);
      if (u < 0.54) {
        const fade = u > 0.44 ? 1 - clamp01((u - 0.44) / 0.10) : 1;
        const count = rt === 0 ? 8 : rt === 1 ? 13 : rt === 2 ? 19 : 26;
        for (let i = 0; i < count; i++) {
          const lp = clamp01((prog - (i / count) * 0.28) / 0.72);
          if (lp <= 0.02 || lp >= 1) continue;
          const x = castX + lp * (ex - castX + 10);
          const y = castY + (ey - castY) * lp + clamp01(lp / 0.24) * (sin(lp * 14 + i * 1.6) * (16 * (1 - lp * 0.45)) - ((i % 3) - 1) * (5 + rt * 4));
          this.drawPixelTalisman(
            p,
            x,
            y,
            sin(lp * 10 + i) * 0.24,
            0.98 + rt * 0.07,
            hex('#ffd45c'),
            hex('#c41c14'),
            palF[4],
            26 * lp + rt * 4,
            t,
            fade,
          );
        }
        const r = rng(209, floor(t * 30));
        p.place(0, 0);
        p.fade = fade;
        for (let i = 0; i < 18 + rt * 14; i++) {
          const frac = (i * 0.37 + u * 2.4) % 1;
          const px = castX + prog * (ex - castX) - frac * (100 + rt * 30);
          if (px < castX) continue;
          const py = castY + prog * (ey - castY) + sin(frac * 15 + i * 2) * frac * (28 + rt * 10) + r.range(-2, 2);
          p.dot(px, py, i % 3 === 0 ? WHITE : i % 2 ? palF[5] : palF[3], 0.95);
        }
        p.reset();
      }
      return;
    }

    if (tier === 3) {
      const palW = fit(PAL_WULEI, 8);
      const palG = fit(PAL_TAIXU_GOLD, 8);
      const skyX = ex;
      const skyY = 52;
      if (u < 1.15) {
        const appear = clamp01(u / 0.18);
        const fade = u > 0.85 ? 1 - clamp01((u - 0.85) / 0.30) : 1;
        const a = appear * fade;
        const cloudR = 40 + rt * 18;
        p.place(skyX, skyY);
        p.fade = a;
        p.glow(0, 0, cloudR * 1.4, palW[3], 0.55);
        p.ellipse(0, 0, cloudR, cloudR * 0.3, (d) => (d > 0.85 ? palW[5] : palW[3]), 0.45);
        p.reset();

        const sats = 4 + rt * 3;
        for (let i = 0; i < sats; i++) {
          const ang = t * 5.2 + (i * TAU) / sats;
          this.drawPixelTalisman(
            p,
            skyX + cos(ang) * cloudR * 0.96,
            skyY + sin(ang) * cloudR * 0.28,
            PI * 0.5,
            0.88 + rt * 0.05,
            i % 2 ? hex('#ffe896') : hex('#e6c4ff'),
            hex('#6c1eb5'),
            palW[4],
            0,
            t,
            a,
          );
        }

        if (u < 0.48) {
          const rx = castX + prog * (skyX - castX);
          const ry = castY + prog * (skyY - castY);
          this.drawPixelTalisman(p, rx, ry, atan2(skyY - castY, skyX - castX), 1.12, hex('#ffe896'), hex('#6b1eb5'), palW[4], 30 * prog, t, a);
          this.drawPixelArcBolt(p, castX, castY, skyX, skyY, rt >= 2 ? palG[5] : palW[5], palW[4], 320 + floor(t * 24), a * 0.9);
        }
      }
      return;
    }

    if (tier === 4) {
      const palC = fit(PAL_TAIXU, 8);
      const palG = fit(PAL_TAIXU_GOLD, 8);

      if (u > 0.10 && u < 0.49) {
        const taper = u > 0.42 ? 1 - clamp01((u - 0.42) / 0.07) : clamp01((u - 0.10) / 0.08);
        const extend = clamp01((u - 0.10) / 0.17);
        // 化神太虚星河主炮贯穿至画面最右缘，气势震撼全场！
        const targetEndX = rt >= 3 ? PFX_W - 4 : ex;
        const bx = castX + extend * (targetEndX - castX);
        const by = castY + extend * (ey - castY);
        const beamW = (4.6 + rt * 2.1) * (0.35 + 0.65 * taper);
        this.drawPixelArcaneBeam(p, castX, castY, bx, by, beamW, t, rt >= 3 ? palG : palC, min(1, taper * 1.35));

        const count = 8 + rt * 6;
        const arcH = 38 + rt * 9;
        for (let i = 0; i < count; i++) {
          const upper = i % 2 === 0;
          const lane = floor(i / 2);
          const lp = clamp01((prog - (lane / (count * 0.5)) * 0.25) / 0.75);
          if (lp <= 0 || lp >= 1) continue;
          const x = castX + lp * (ex - castX + 8);
          const y = castY + (ey - castY) * lp + sin(lp * PI) * (upper ? -arcH : arcH);
          const ang = atan2(cos(lp * PI) * (upper ? -arcH : arcH) * PI, ex - castX);
          this.drawPixelTalisman(
            p,
            x,
            y,
            ang,
            1.02 + rt * 0.06,
            upper ? hex('#b8fbff') : hex('#ffe68c'),
            upper ? hex('#12688c') : hex('#c42e22'),
            upper ? palC[4] : palG[4],
            26 * lp,
            t,
            min(1, taper * 1.35),
          );
        }
      }

      if (u > 0.44) {
        const fade = 1 - q;
        const spanX = round(76 + rt * 44 + q * 64);
        const spanY = round(44 + rt * 20 + q * 34);
        this.drawPixelCrossSlash(p, ex, ey, spanX, spanY, rt >= 3 ? palG : palC, palG, fade);

        const ringCnt = 10 + rt * 7;
        for (let j = 0; j < ringCnt; j++) {
          const a = j * 2.399;
          const d = (24 + (j % 5) * 18) * sqrt(q + 0.08) * (0.85 + rt * 0.16);
          this.drawPixelTalisman(
            p,
            ex + cos(a) * d,
            ey + sin(a) * d * 0.66,
            a,
            0.88,
            j % 2 ? hex('#ffe68a') : hex('#b8fbff'),
            hex('#14708a'),
            palC[4],
            0,
            t,
            fade,
          );
        }
      }
      return;
    }

    if (tier === 5) {
      const palJ = fit(PAL_JADE, 8);
      const palG = fit(PAL_TAIXU_GOLD, 8);

      if (u < 0.48) {
        const fade = u > 0.42 ? 1 - clamp01((u - 0.42) / 0.06) : 1;
        const count = 9 + rt * 4;
        for (let i = 0; i < count; i++) {
          const wave = (i % 5) / 5;
          const lp = clamp01((prog - wave * 0.24) / 0.76);
          if (lp <= 0.02 || lp >= 1) continue;
          const angleOrbit = (TAU * i) / count + prog * 3.2;
          const tx = ex + cos(angleOrbit) * (38 + rt * 10);
          const ty = ey + sin(angleOrbit) * 26 - 10;
          const x = castX + (tx - castX) * (lp ** 1.18);
          const y = castY + (ty - castY) * lp - sin(lp * PI) * (24 + (i % 3) * 14);
          const ang = atan2(ty - y, max(16, tx - x));
          this.drawPixelTalisman(
            p,
            x,
            y,
            ang,
            1.05 + rt * 0.05,
            i % 2 ? hex('#ffe480') : hex('#a8ffe0'),
            hex('#146850'),
            i % 2 ? palG[4] : palJ[4],
            26 * lp + 6,
            t,
            fade,
          );
        }
      }

      if (u > 0.42) {
        const fade = 1 - q * 0.92;
        const count = 9 + rt * 5;
        for (let i = 0; i < count; i++) {
          const level = (i / count + q * 0.85) % 1;
          const a = (i * TAU) / count + t * 9.5 + level * 5.2;
          const rad = (24 + level * (32 + rt * 12)) * (0.7 + q * 0.72);
          const sx = ex + cos(a) * rad;
          const sy = floorY - 10 - level * (104 + rt * 14) + sin(a) * rad * 0.24;
          const tangent = atan2(-18, -sin(a) * rad);
          this.drawPixelTalisman(
            p,
            sx,
            sy,
            tangent,
            0.95 + (1 - level) * 0.22,
            i % 2 ? hex('#ffe688') : hex('#a6ffe0'),
            i % 2 ? hex('#b82820') : hex('#126850'),
            i % 2 ? palG[4] : palJ[4],
            14 * (1 - q * 0.5),
            t,
            fade * (0.65 + 0.35 * sin(a)),
          );
        }
        // 元婴/化神在三座龙卷之间连起翡翠鎏金闪电链！
        if (rt >= 2 && q < 0.8) {
          const f = floor(t * 22);
          this.drawPixelArcBolt(p, ex - 60, ey - 12, ex, ey - 32, palG[5], palJ[4], 550 + f, fade * 0.85);
          this.drawPixelArcBolt(p, ex, ey - 32, ex + 60, ey - 12, palG[5], palJ[4], 560 + f, fade * 0.85);
        }
      }
      return;
    }

    // 6 档 · 万符归墟
    const palV = fit(PAL_VOID_GOLD, 8);
    const palG = fit(PAL_TAIXU_GOLD, 8);

    if (u < 0.52) {
      const fade = u > 0.44 ? 1 - clamp01((u - 0.44) / 0.08) : 1;
      const count = 16 + rt * 9;
      for (let i = 0; i < count; i++) {
        const wave = (i % 6) / 6;
        const lp = clamp01((prog - wave * 0.28) / 0.72);
        if (lp <= 0.02 || lp >= 1) continue;
        const lane = ((i * 7) % count) - (count - 1) * 0.5;
        const k = lp ** 1.22;
        const x = castX + (ex - castX) * k;
        const arcY = lane * (5.2 - rt * 0.3) * (1 - k * 0.75) * clamp01(lp / 0.38) + sin(lp * PI) * ((i % 2 ? -1 : 1) * (15 + (i % 4) * 5));
        const y = castY + (ey - castY) * k + 70 * Math.tanh(arcY / 70);
        const ang = atan2(ey - y, max(24, ex - x));
        const col = PAL_ELEM[i % 5];
        this.drawPixelTalisman(
          p,
          x,
          y,
          ang,
          i % 3 === 0 ? 1.15 : 0.92,
          col,
          hex('#2b0818'),
          i % 2 ? palV[4] : hex('#ffe074'),
          28 * lp + 8,
          t,
          fade,
        );
      }
    }

    if (u > 0.44) {
      const fade = 1 - q;
      if (q < 0.42) {
        const sn = 1 - q / 0.42;
        this.drawPixelCrossSlash(p, ex, ey, round(105 + rt * 42), round(54 + rt * 18), palV, palG, sn * 0.92);
      }
      const burstCnt = 14 + rt * 8;
      for (let j = 0; j < burstCnt; j++) {
        const a = j * 2.4;
        const d = (30 + (j % 5) * 22) * sqrt(q + 0.1) * (0.9 + rt * 0.18);
        this.drawPixelTalisman(
          p,
          ex + cos(a) * d,
          ey + sin(a) * d * 0.62,
          a,
          0.92,
          PAL_ELEM[j % 5],
          hex('#240814'),
          hex('#ffe074'),
          0,
          t,
          fade,
        );
      }
    }
  }

  // ===================== 6. 境界法相原画叠加（元婴旋转金丹 + 化神悬浮仙山 + 古法敕令） =====================

  private drawEdictOverlay(g: CanvasRenderingContext2D, cx: number, cy: number, targetH: number, alpha: number): void {
    const edict = this.textures.rawImages.xuanfuRealms.edict;
    if (!edict?.naturalWidth || alpha <= 0.02) return;
    const aspect = edict.naturalWidth / max(1, edict.naturalHeight);
    const w = targetH * aspect;
    g.save();
    g.imageSmoothingEnabled = false;
    g.globalAlpha = clamp01(alpha);
    g.drawImage(edict, round(cx - w * 0.5), round(cy - targetH * 0.5), round(w), round(targetH));
    g.restore();
  }

  private drawOrbOverlay(g: CanvasRenderingContext2D, cx: number, cy: number, scale: number, alpha: number): void {
    const orb = this.textures.rawImages.xuanfuRealms.orb;
    if (!orb?.naturalWidth || alpha <= 0.02) return;
    const w = orb.width * scale;
    const h = orb.height * scale;
    g.save();
    g.imageSmoothingEnabled = true;
    g.globalAlpha = clamp01(alpha);
    g.drawImage(orb, cx - w * 0.5, cy - h * 0.5, w, h);
    g.restore();
  }

  private drawIslandOverlay(g: CanvasRenderingContext2D, cx: number, cy: number, scale: number, alpha: number): void {
    const island = this.textures.rawImages.xuanfuRealms.island;
    if (!island?.naturalWidth || alpha <= 0.02) return;
    const w = island.width * scale;
    const h = island.height * scale;
    g.save();
    g.imageSmoothingEnabled = true;
    g.globalAlpha = clamp01(alpha);
    g.drawImage(island, cx - w * 0.5, cy - h * 0.5, w, h);
    g.restore();
  }

  private drawStillArtOverlays(
    g: CanvasRenderingContext2D,
    _tier: number,
    rt: number,
    v: number,
    cx: number,
    cy: number,
  ): void {
    const q = min(1, sqrt(clamp01(v * 2.5)));
    // 元婴期时停：旋转金丹浮于阵眼上方共鸣！
    if (rt === 2) {
      this.drawOrbOverlay(g, cx, cy - 104 * q, 1.3 * q, 0.9 * q);
    }
    // 化神期时停：悬浮仙山高悬天穹上方压阵！
    if (rt === 3) {
      this.drawIslandOverlay(g, cx, cy - 110 * q, 1.55 * q, 0.88 * q);
    }
  }

  private drawActionArtOverlays(
    g: CanvasRenderingContext2D,
    tier: number,
    rt: number,
    u: number,
    hx: number,
    hy: number,
    ex: number,
    ey: number,
  ): void {
    const p = clamp01((u - 0.10) / 0.36);
    const maxDur = pfxActionDuration(tier);
    const q = clamp01((u - 0.44) / max(0.7, maxDur - 0.44));

    // 【元婴专属标志法相】：全 7 档出招时，旋转「金丹」直接飞临敌方上空阵眼助战炮轰/引雷！
    if (rt === 2) {
      const flyP = clamp01((u - 0.08) / 0.32);
      const easeOut = 1 - (1 - flyP) ** 3;
      const orbX = hx + 73 * HERO_SCALE + (ex - (hx + 73 * HERO_SCALE)) * easeOut;
      const orbY = hy - 207 * HERO_SCALE + (108 - (hy - 207 * HERO_SCALE)) * easeOut - sin(flyP * PI) * 42;
      const fade = u > maxDur - 0.35 ? 1 - clamp01((u - (maxDur - 0.35)) / 0.35) : clamp01(u / 0.12);
      const pulse = 1 + (u > 0.44 && u < 0.72 ? 0.32 * sin(((u - 0.44) / 0.28) * PI) : 0);
      this.drawOrbOverlay(g, orbX, orbY, (tier >= 4 ? 1.55 : 1.32) * pulse, fade * 0.96);
    }

    // 【化神专属标志法相】：全 7 档出招时，「悬浮仙山」高悬于敌方天穹压阵！
    if (rt === 3) {
      const appear = clamp01(u / 0.20);
      const fade = u > maxDur - 0.38 ? 1 - clamp01((u - (maxDur - 0.38)) / 0.36) : 1;
      const sc = (tier >= 4 ? 1.72 : 1.45) * appear;
      this.drawIslandOverlay(g, ex, 100, sc, appear * fade * 0.95);
    }

    // 3 档五雷天心符：高空天心阵眼悬停实绘描金「敕令」
    if (tier === 3 && u < 1.2) {
      const appear = clamp01(u / 0.18);
      const fade = u > 0.88 ? 1 - clamp01((u - 0.88) / 0.32) : 1;
      this.drawEdictOverlay(g, ex, rt >= 3 ? 132 : 104, 66 + rt * 10, appear * fade * 0.95);
    }

    // 6 档万符归墟：压轴实绘描金古法「敕令」自天门镇压轰落
    if (tier === 6) {
      if (u < 0.46) {
        const stampY = 112 + (p ** 1.85) * (ey + 8 - 112);
        this.drawEdictOverlay(g, ex, stampY, 104 + rt * 12, clamp01(p * 1.8));
      } else {
        const fade = 1 - q;
        this.drawEdictOverlay(g, ex, ey + 14, (116 + rt * 14) + min(1, q * 2.2) * 24, min(1, fade * 1.6));
      }
    }
  }
}
