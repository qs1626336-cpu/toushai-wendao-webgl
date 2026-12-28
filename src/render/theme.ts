import { Container, Graphics, Sprite, Text, TextStyle, type Texture } from 'pixi.js';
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
  return new Text({ text: content, style });
}

/** 1:1 还原 v14.2 玄铁石刻 + 冷银四铆钉 + 内凹暗槽面板 */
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
  const txtColor = opts.disabled
    ? 0x768890
    : opts.gold
      ? 0x291607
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

  const drawBg = (hover: boolean, down: boolean) => {
    bg.clear();
    const dy = down ? 2 : 0;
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
    c.eventMode = 'static';
    c.cursor = 'pointer';
    c.on('pointerover', () => drawBg(true, false));
    c.on('pointerout', () => drawBg(false, false));
    c.on('pointerdown', () => drawBg(true, true));
    c.on('pointerup', () => {
      drawBg(true, false);
      opts.onClick();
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
