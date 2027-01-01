import { art, corners, stonePlate, type Art } from './stoneArt';
import { Container, Graphics, Rectangle, Sprite, Text, TextStyle, type Texture } from 'pixi.js';
import type { ElementType } from '../core/types';

/** 1:1 还原 v14.2 玄铁石刻 + 冷银铆钉 + 温润锻金配色体系 */
export const PALETTE = {
  bgDeep: 0x0d1317,
  ironBg: 0x161f26,
  ironPanel: 0x131c22,
  ironCard: 0x18222a,
  ironMid: 0x1c2730,
  ironEdge: 0x62757e,
  ironEdgeHi: 0x8da1ab,
  ironLine: 0x374852,
  silverRivet: 0x95a9b2,
  silverBright: 0xcadbe0,
  bronzeBorder: 0x74868e,
  goldBright: 0xffe6a1,
  goldMid: 0xe6ba52,
  goldDeep: 0x945d1f,
  textCream: 0xf2ebd8,
  textMuted: 0x9ab0b8,
  jade: 0x62efad,
  crimson: 0xff5a5a,
  cyan: 0x76e6ff,
  violet: 0xc9a3ff,
  amber: 0xffa64d,
};

export const ELEM_COLORS: Record<ElementType, { gem: number; deep: number; face: number; hex: string }> = {
  金: { gem: 0xffda56, deep: 0x966315, face: 0x4f3e15, hex: '#ffda56' },
  木: { gem: 0x62efad, deep: 0x197657, face: 0x14453a, hex: '#62efad' },
  水: { gem: 0x6ecbff, deep: 0x2667aa, face: 0x16395c, hex: '#6ecbff' },
  火: { gem: 0xff7766, deep: 0xae3933, face: 0x5d2126, hex: '#ff7766' },
  土: { gem: 0xd6a1ff, deep: 0x79529e, face: 0x412e59, hex: '#d6a1ff' },
};

export const FONT_FAMILY = '"Microsoft YaHei", "PingFang SC", SimHei, sans-serif';

export function makeText(
  content: string,
  size: number,
  color: number | string = PALETTE.textCream,
  opts?: { bold?: boolean; align?: 'left' | 'center' | 'right'; wordWrapWidth?: number; stroke?: number },
): Text {
  const style = new TextStyle({
    fontFamily: FONT_FAMILY,
    fontSize: size,
    fontWeight: opts?.bold ? '700' : '500',
    fill: color,
    align: opts?.align ?? 'left',
    wordWrap: Boolean(opts?.wordWrapWidth),
    wordWrapWidth: opts?.wordWrapWidth ?? 0,
    breakWords: true,
    stroke: opts?.stroke !== undefined ? { color: opts.stroke, width: Math.max(2, Math.round(size * 0.14)) } : undefined,
  });
  return new Text({ text: content, style, resolution: 2 });
}

/** 将精灵按原图纵横比等比缩放，使其严丝合缝地落入 maxW × maxH 展示框内 */
export function fitSprite(sp: Sprite, maxW: number, maxH: number): number {
  const tw = sp.texture.width || 1;
  const th = sp.texture.height || 1;
  const sc = Math.min(maxW / tw, maxH / th);
  sp.scale.set(sc);
  return sc;
}

/** 玄铁面板。封面阶段无图集，保留原有绘制方式。 */
export function drawStonePanel(
  g: Graphics,
  x: number,
  y: number,
  w: number,
  h: number,
  opts?: { fill?: number; border?: number; alpha?: number; rivets?: boolean; inset?: boolean; topHighlight?: boolean },
): Graphics {
  const fill = opts?.fill ?? PALETTE.ironCard;
  const border = opts?.border ?? PALETTE.ironEdge;
  const alpha = opts?.alpha ?? 0.98;

  if (art('row') && w >= 40 && h >= 28 && alpha >= 0.8) {
    const large = w >= 470 && h >= 230;
    const edge = large ? 21 : Math.min(13, Math.floor(h / 3));
    g.rect(x+2, y+3, w, h).fill({ color: 0x05090c, alpha: 0.6 });
    stonePlate(g, large ? 'sealed' : 'row', x, y, w, h, edge);
    g.rect(x+5, y+5, w-10, h-10).fill({ color: fill, alpha: large ? 0.42 : 0.33 });
    if (border !== PALETTE.ironEdge) {
      g.rect(x+2, y+2, w-4, h-4).stroke({ color: border, width: 1.6, alpha: 0.65 });
    }
    if (large && opts?.rivets !== false) corners(g, 'corner', x-1, y-1, w+2, h+2, 33);
    return g;
  }

  // 外阴影
  g.rect(x + 2, y + 3, w, h).fill({ color: 0x060a0d, alpha: 0.52 });
  // 主石板
  g.rect(x, y, w, h).fill({ color: fill, alpha });
  // 微弱顶部受光带
  if (opts?.topHighlight !== false && h > 16) {
    g.rect(x + 2, y + 2, w - 4, 2).fill({ color: PALETTE.ironEdgeHi, alpha: 0.22 });
    g.rect(x + 2, y + h - 4, w - 4, 2).fill({ color: 0x090f13, alpha: 0.65 });
  }
  // 外玄铁框 + 内暗槽线
  g.rect(x, y, w, h).stroke({ color: border, width: 2 });
  if (opts?.inset !== false && w > 14 && h > 14) {
    g.rect(x + 2, y + 2, w - 4, h - 4).stroke({ color: 0x0b1115, width: 2 });
  }
  // 四角 3×3 冷银像素铆钉
  if (opts?.rivets !== false && w >= 42 && h >= 28) {
    for (const [rx, ry] of [
      [x + 5, y + 5],
      [x + w - 8, y + 5],
      [x + 5, y + h - 8],
      [x + w - 8, y + h - 8],
    ]) {
      g.rect(rx, ry, 3, 3).fill({ color: PALETTE.silverRivet, alpha: 0.85 });
      g.rect(rx, ry, 1, 1).fill({ color: PALETTE.silverBright, alpha: 0.9 });
    }
  }
  return g;
}

/** 1:1 还原 v14.2 按钮（玄铁铆钉 / 温润锻金两种风格，支持内置像素图标） */
export function createButton(opts: {
  w: number;
  h: number;
  label: string;
  skin?: Art;
  subLabel?: string;
  icon?: Texture;
  iconSize?: number;
  gold?: boolean;
  accent?: number;
  fontSize?: number;
  disabled?: boolean;
  rivets?: boolean;
  onClick: () => void;
}): Container {
  const c = new Container();
  const bg = new Graphics();
  c.addChild(bg);

  const fontSize = opts.fontSize ?? Math.max(13, Math.min(20, Math.round(opts.h * 0.42)));
  const skin = opts.disabled ? 'disabled' : opts.skin ?? (opts.gold ? 'gold' : opts.rivets ? 'rivet' : 'steel');
  const txtColor = opts.disabled
    ? 0xa4b2bc
    : opts.gold
      ? 0x45220c
      : PALETTE.textCream;

  const lbl = makeText(opts.label, fontSize, txtColor, { bold: true, align: 'center' });
  lbl.anchor.set(0.5);
  const baseY = opts.subLabel ? opts.h * 0.37 : opts.h / 2;

  let iconSp: Sprite | null = null;
  if (opts.icon) {
    iconSp = new Sprite(opts.icon);
    iconSp.anchor.set(0.5);
    const sz = opts.iconSize ?? Math.min(20, Math.round(opts.h * 0.44));
    const iw = Math.max(1, opts.icon.width);
    const ih = Math.max(1, opts.icon.height);
    iconSp.scale.set(sz / Math.max(iw, ih));
    const totalW = sz + 7 + lbl.width;
    iconSp.position.set(opts.w / 2 - totalW / 2 + sz / 2, baseY);
    lbl.position.set(opts.w / 2 - totalW / 2 + sz + 7 + lbl.width / 2, baseY);
    c.addChild(iconSp, lbl);
  } else {
    lbl.position.set(opts.w / 2, baseY);
    c.addChild(lbl);
  }

  let sub: Text | null = null;
  if (opts.subLabel) {
    sub = makeText(
      opts.subLabel,
      Math.max(11, Math.round(fontSize * 0.72)),
      opts.gold ? 0x523117 : PALETTE.textMuted,
      { bold: true, align: 'center' },
    );
    sub.anchor.set(0.5);
    sub.position.set(opts.w / 2, opts.h * 0.72);
    c.addChild(sub);
  }

  const available = opts.w - 14 - (iconSp ? iconSp.width + 7 : 0);
  if (lbl.width > available && available > 0) {
    lbl.scale.set(available / lbl.width);
    if (iconSp) {
      iconSp.x = 7 + iconSp.width / 2;
      lbl.x = opts.w - 7 - lbl.width / 2;
    }
  }
  const drawBg = (hover: boolean, down: boolean) => {
    bg.clear();
    const dy = down ? 2 : 0;
    if (art(skin)) {
      const height = opts.h - dy;
      stonePlate(bg, skin, 0, dy, opts.w, height, Math.min(17, Math.round(height * 0.32)),
        down ? 0xd7d7d7 : 0xffffff);
      if (opts.accent && skin === 'steel' && !opts.disabled) {
        bg.roundRect(3, dy+3, opts.w-6, height-6, 4).stroke({ color: opts.accent, alpha: 0.68, width: 1.6 });
      }
      if (hover && !down) bg.roundRect(3, 3, opts.w-6, height-7, 4).fill({ color: 0xfff4cd, alpha: 0.13 });
      lbl.y = baseY + dy * 0.5 - 1;
      if (iconSp) iconSp.y = lbl.y;
      if (sub) sub.y = opts.h * 0.72 + dy * 0.5;
      return;
    }
    const fill = opts.disabled
      ? 0x141d23
      : opts.gold
        ? (hover ? 0xfad26e : PALETTE.goldMid)
        : (hover ? 0x293943 : 0x1d2931);
    const border = opts.disabled
      ? 0x3b4c54
      : opts.accent ?? (opts.gold ? 0x6b4316 : PALETTE.ironEdge);

    bg.rect(0, dy, opts.w, opts.h - dy).fill({ color: fill });
    bg.rect(0, dy, opts.w, opts.h - dy).stroke({ color: border, width: 2 });
    if (!opts.disabled) {
      bg.rect(2, dy + 2, opts.w - 4, 2).fill({ color: opts.gold ? 0xffeba8 : PALETTE.ironEdgeHi, alpha: opts.gold ? 0.85 : 0.3 });
      bg.rect(2, opts.h - 4, opts.w - 4, 3).fill({ color: opts.gold ? 0x945d1f : 0x0b1115, alpha: 0.85 });
      if (opts.rivets !== false && opts.w >= 54 && opts.h >= 30 && !opts.gold) {
        for (const [rx, ry] of [[5, dy + 5], [opts.w - 8, dy + 5], [5, opts.h - 8], [opts.w - 8, opts.h - 8]]) {
          bg.rect(rx, ry, 3, 3).fill({ color: PALETTE.silverRivet, alpha: 0.75 });
        }
      }
    }
    lbl.y = baseY + dy * 0.5;
    if (iconSp) iconSp.y = baseY + dy * 0.5;
    if (sub) sub.y = opts.h * 0.72 + dy * 0.5;
  };
  drawBg(false, false);

  if (!opts.disabled) {
    // stonePlate 仅生成 texture 指令，PixiJS v8 的 GraphicsContext.containsPoint 会跳过 texture。
    // 必须显式设置容器 hitArea，保证首次点击按钮任意位置都能命中，而不是必须先点到文字。
    c.hitArea = new Rectangle(0, 0, opts.w, opts.h);
    c.eventMode = 'static';
    c.cursor = 'pointer';
    let pressed = false;
    c.on('pointerover', (e) => {
      if (e.pointerType !== 'touch') drawBg(true, pressed);
    });
    c.on('pointerout', () => {
      drawBg(false, false);
    });
    c.on('pointerdown', (e) => {
      pressed = true;
      drawBg(e.pointerType !== 'touch', true);
    });
    const cancel = () => {
      pressed = false;
      drawBg(false, false);
    };
    c.on('pointerupoutside', cancel);
    c.on('pointercancel', cancel);
    c.on('pointerup', (e) => {
      const wasPressed = pressed;
      pressed = false;
      drawBg(e.pointerType !== 'touch', false);
      if (wasPressed) opts.onClick();
    });
  } else {
    c.alpha = 0.76;
  }
  return c;
}

/** 绘制支持半格精度（0.5 格）的 v14.2 玉色分段血条 */
export function drawHalfHpBars(
  g: Graphics,
  x: number,
  y: number,
  totalW: number,
  h: number,
  hpHalf: number,
  maxHpHalf: number,
  fillHex = 0x42ca9b,
): void {
  const slots = Math.max(1, Math.ceil(maxHpHalf / 2));
  const gap = 6;
  const sw = (totalW - gap * (slots - 1)) / slots;
  for (let i = 0; i < slots; i++) {
    const sx = x + i * (sw + gap);
    g.rect(sx, y, sw, h).fill({ color: 0x1c272f });
    g.rect(sx, y, sw, h).stroke({ color: 0x050a0e, width: 2 });
    const slotHalf = Math.max(0, Math.min(2, hpHalf - i * 2));
    if (slotHalf === 2) {
      g.rect(sx + 1, y + 1, sw - 2, h - 2).fill({ color: fillHex });
      g.rect(sx + 1, y + 1, sw - 2, 3).fill({ color: 0xb8ffdf, alpha: 0.65 });
      g.rect(sx + 1, y + h - 4, sw - 2, 3).fill({ color: 0x165e4b, alpha: 0.7 });
    } else if (slotHalf === 1) {
      const halfW = (sw - 2) * 0.5;
      g.rect(sx + 1, y + 1, halfW, h - 2).fill({ color: fillHex });
      g.rect(sx + 1, y + 1, halfW, 3).fill({ color: 0xb8ffdf, alpha: 0.65 });
      g.rect(sx + 1 + halfW, y + 1, 2, h - 2).fill({ color: 0xffe49e });
    }
  }
}

interface SheenEntry {
  sp: Sprite;
  glowWrap: Container;
  glowOuter: Sprite;
  glowInner: Sprite;
  sheenWrap: Container;
  maskSp: Sprite;
  sheenBar: Graphics;
  spark1: Graphics;
  spark2: Graphics;
  phase: number;
  baseW: number;
  baseH: number;
  intensity: number;
}

const SHEEN_ENTRIES: SheenEntry[] = [];
let sheenLoopStarted = false;

function ensureSheenLoop(): void {
  if (sheenLoopStarted || typeof requestAnimationFrame === 'undefined') return;
  sheenLoopStarted = true;
  const tick = (now: number) => {
    for (let i = SHEEN_ENTRIES.length - 1; i >= 0; i--) {
      const e = SHEEN_ENTRIES[i];
      if (e.sp.destroyed || e.glowWrap.destroyed || e.sheenWrap.destroyed || !e.sp.parent) {
        SHEEN_ENTRIES.splice(i, 1);
        continue;
      }
      const active = e.sp.visible && e.sp.alpha > 0.55;
      e.glowWrap.visible = active;
      e.sheenWrap.visible = active;
      if (!active) continue;

      // 实时跟随主精灵位移（兼容 hover 微抬动画）
      e.glowWrap.position.set(e.sp.x, e.sp.y);
      e.sheenWrap.position.set(e.sp.x, e.sp.y);
      const sx = e.sp.scale.x;
      const sy = e.sp.scale.y;
      e.glowOuter.scale.set(sx * 1.12, sy * 1.09);
      e.glowInner.scale.set(sx * 1.05, sy * 1.04);
      e.maskSp.scale.set(sx, sy);

      const t = now * 0.001 + e.phase;
      const pulse = 0.5 + 0.5 * Math.sin(t * 2.2);
      e.glowOuter.alpha = (0.14 + pulse * 0.14) * e.intensity;
      e.glowInner.alpha = (0.20 + pulse * 0.16) * e.intensity;

      // 每 3.1s 丝滑斜向扫过卡面一次（前 0.92s 掠过，其余时间安静蓄势）
      const period = 3.1;
      const local = ((t % period) + period) % period;
      if (local < 0.92) {
        const u = local / 0.92;
        const ease = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
        const span = e.baseW + e.baseH * 0.65 + 48;
        e.sheenBar.x = -span * 0.5 + ease * span;
        e.sheenBar.alpha = Math.sin(u * Math.PI) * 0.92 * e.intensity;
      } else {
        e.sheenBar.alpha = 0;
      }

      // 两颗极细卡面像素星芒交替微闪
      const s1 = Math.max(0, Math.sin(t * 3.1));
      const s2 = Math.max(0, Math.sin(t * 2.5 + 2.1));
      e.spark1.alpha = Math.pow(s1, 4) * 0.9 * e.intensity;
      e.spark1.scale.set(0.6 + s1 * 0.55);
      e.spark2.alpha = Math.pow(s2, 4) * 0.85 * e.intensity;
      e.spark2.scale.set(0.55 + s2 * 0.5);
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

/**
 * 为仙品（及伪神红）符箓/法器挂载统一的高级卡面光泽（斜向流光扫过）与贴轮廓呼吸外发光。
 * 必须在 `sp` 已经 `addChild` 到 `parent` 且设置好 `anchor(0.5)` / `scale` / `position` 后调用。
 */
export function attachImmortalSheen(
  parent: Container,
  sp: Sprite,
  opts?: { pseudoGod?: boolean; intensity?: number; phaseOffset?: number },
): void {
  const idx = parent.children.indexOf(sp);
  if (idx < 0) return;

  const pseudoGod = Boolean(opts?.pseudoGod);
  const intensity = opts?.intensity ?? 1;
  const baseW = Math.max(24, sp.width);
  const baseH = Math.max(24, sp.height);

  // 1. 底层贴轮廓双层呼吸外发光（完全贴合像素轮廓，零方框溢色）
  const glowWrap = new Container();
  glowWrap.position.set(sp.x, sp.y);
  glowWrap.eventMode = 'none';

  const glowOuter = new Sprite(sp.texture);
  glowOuter.anchor.set(0.5);
  glowOuter.scale.set(sp.scale.x * 1.12, sp.scale.y * 1.09);
  glowOuter.tint = pseudoGod ? 0xff4c5e : 0xffc645;
  glowOuter.blendMode = 'add';
  glowOuter.alpha = 0.22 * intensity;

  const glowInner = new Sprite(sp.texture);
  glowInner.anchor.set(0.5);
  glowInner.scale.set(sp.scale.x * 1.05, sp.scale.y * 1.04);
  glowInner.tint = pseudoGod ? 0xffb36b : 0xfff0a8;
  glowInner.blendMode = 'add';
  glowInner.alpha = 0.28 * intensity;

  glowWrap.addChild(glowOuter, glowInner);
  parent.addChildAt(glowWrap, idx);

  // 2. 顶层卡面斜向光泽（使用精灵自身 Alpha Mask 严丝合缝裁剪在卡面像素内）
  const sheenWrap = new Container();
  sheenWrap.position.set(sp.x, sp.y);
  sheenWrap.eventMode = 'none';

  const maskSp = new Sprite(sp.texture);
  maskSp.anchor.set(0.5);
  maskSp.scale.set(sp.scale.x, sp.scale.y);
  sheenWrap.addChild(maskSp);

  const sheenBar = new Graphics();
  const barH = Math.max(baseW, baseH) * 1.85;
  const mainW = Math.max(10, Math.min(28, baseW * 0.26));
  const thinW = Math.max(3, mainW * 0.28);
  const tintMain = pseudoGod ? 0xffe2be : 0xfff7d6;
  sheenBar.rect(-mainW * 0.9, -barH * 0.5, mainW * 1.8, barH).fill({ color: tintMain, alpha: 0.22 });
  sheenBar.rect(-mainW * 0.42, -barH * 0.5, mainW * 0.84, barH).fill({ color: 0xffffff, alpha: 0.44 });
  sheenBar.rect(mainW * 0.72, -barH * 0.5, thinW, barH).fill({ color: tintMain, alpha: 0.28 });
  sheenBar.rotation = 0.46; // 约 26° 经典卡片斜扫角
  sheenBar.blendMode = 'add';
  sheenBar.mask = maskSp;
  sheenBar.alpha = 0;
  sheenWrap.addChild(sheenBar);

  // 3. 卡面两颗极细像素十字星芒
  const makeSpark = (r: number, col: number) => {
    const g = new Graphics();
    g.rect(-r, -0.8, r * 2, 1.6).fill({ color: col });
    g.rect(-0.8, -r, 1.6, r * 2).fill({ color: col });
    g.rect(-1.4, -1.4, 2.8, 2.8).fill({ color: 0xffffff });
    g.blendMode = 'add';
    g.alpha = 0;
    return g;
  };
  const spR = Math.max(4, Math.min(8, baseW * 0.085));
  const sparkCol = pseudoGod ? 0xffc88a : 0xfff4b8;
  const spark1 = makeSpark(spR, sparkCol);
  spark1.position.set(baseW * 0.28, -baseH * 0.30);
  const spark2 = makeSpark(spR * 0.8, sparkCol);
  spark2.position.set(-baseW * 0.26, baseH * 0.22);
  sheenWrap.addChild(spark1, spark2);

  const curIdx = parent.children.indexOf(sp);
  parent.addChildAt(sheenWrap, curIdx + 1);

  const phase = opts?.phaseOffset ?? ((sp.x * 0.017 + sp.y * 0.013) % 3.1);
  SHEEN_ENTRIES.push({
    sp,
    glowWrap,
    glowOuter,
    glowInner,
    sheenWrap,
    maskSp,
    sheenBar,
    spark1,
    spark2,
    phase,
    baseW,
    baseH,
    intensity,
  });
  ensureSheenLoop();
}
