import { Texture } from 'pixi.js';
import type { CharacterId, RealmTier } from '../core/types';

export const schoolMark = {
  xuanfu: 'talisman',
  lingguang: 'blade',
  tianji: 'yin',
  fenlu: 'pot',
  duohuo: 'fire',
} as const satisfies Record<CharacterId, string>;
type Mark = (typeof schoolMark)[CharacterId] | 'lock' | 'back' | 'scroll' | 'bell' | 'sound';
const cache = new Map<string, Texture>();
function cached(key: string, paint: () => HTMLCanvasElement) {
  let texture = cache.get(key);
  if (!texture) {
    texture = Texture.from(paint());
    texture.source.scaleMode = 'nearest';
    cache.set(key, texture);
  }
  return texture;
}
export function hallIcon(name: Mark) {
  return cached(name, () => paintMark(name));
}
function paintMark(name: Mark) {
  const c = document.createElement('canvas'),
    g = c.getContext('2d')!;
  c.width = c.height = 20;
  const k = '#190f19',
    a = '#6b3821',
    b = '#b76b2e',
    d = '#e9aa46',
    e = '#ffdf8e',
    f = '#fff5c0',
    r = '#ad2818',
    s = '#ff6835',
    m = '#557588',
    l = '#adcbcd',
    j = '#479982',
    u = '#92f1c8';
  function R(x: number, y: number, W: number, H: number, col: string) {
    g.fillStyle = col;
    g.fillRect(x, y, W, H);
  }
  function box(x: number, y: number, W: number, H: number, col: string) {
    R(x + 1, y, W - 2, H, col);
    R(x, y + 1, W, H - 2, col);
  }
  function pill(x: number, y: number, W: number, H: number) {
    box(x, y, W, H, k);
    box(x + 1, y + 1, W - 2, H - 2, a);
    box(x + 2, y + 2, W - 4, H - 4, d);
    R(x + 2, y + 2, W - 4, 1, e);
  }
  if (name === 'talisman') {
    R(8, 0, 4, 2, r);
    pill(4, 1, 12, 17);
    R(7, 4, 6, 11, e);
    R(7, 4, 6, 1, r);
    R(9, 5, 2, 6, r);
    R(7, 7, 6, 1, r);
    R(8, 10, 5, 1, r);
    R(11, 11, 1, 2, r);
    R(8, 12, 1, 2, r);
    R(6, 16, 2, 3, s);
    R(12, 16, 2, 3, s);
  } else if (name === 'blade') {
    for (let i = 0; i < 12; i++) {
      R(6 + i, 12 - i, 3, 3, m);
      R(6 + i, 12 - i, 2, 2, l);
      R(7 + i, 12 - i, 1, 1, f);
    }
    for (let i = 0; i < 6; i++) R(2 + i, 16 - i, 2, 2, a);
    for (let i = 0; i < 8; i++) R(3 + i, 9 + i, 2, 2, d);
    R(5, 12, 3, 2, e);
    R(1, 17, 3, 2, r);
  } else if (name === 'yin') {
    for (let i = 0; i < 8; i++) {
      g.save();
      g.translate(10, 10);
      g.rotate((Math.PI * i) / 4);
      R(-2, -9, 4, 1, d);
      R(-2, -7, 4, 1, b);
      g.restore();
    }
    box(5, 5, 10, 10, k);
    box(6, 6, 8, 8, e);
    R(10, 6, 3, 4, k);
    box(8, 10, 6, 4, k);
    R(8, 8, 1, 1, k);
    R(11, 11, 1, 1, e);
  } else if (name === 'pot') {
    for (let x of [2, 13]) {
      box(x, 5, 5, 6, b);
      R(x + 1, 6, 3, 3, k);
      R(x + 1, 15, 3, 3, d);
    }
    box(4, 7, 12, 10, a);
    box(5, 8, 10, 7, j);
    R(5, 8, 10, 1, u);
    R(4, 6, 12, 2, d);
    R(6, 4, 8, 2, b);
    R(9, 2, 2, 2, e);
    R(4, 14, 12, 1, d);
    R(8, 10, 4, 3, d);
    R(9, 10, 2, 2, r);
  } else if (name === 'fire') {
    const flames: [number, number, number, number, string][] = [
      [4, 8, 12, 10, r],
      [3, 6, 3, 8, r],
      [8, 4, 6, 9, r],
      [10, 1, 2, 4, s],
      [15, 5, 2, 9, s],
      [6, 9, 8, 8, s],
      [9, 6, 3, 7, s],
      [8, 12, 5, 5, d],
      [10, 10, 2, 6, e],
    ];
    for (const [x, y, W, H, col] of flames) box(x, y, W, H, col);
  } else if (name === 'lock') {
    box(5, 2, 10, 12, l);
    R(7, 5, 6, 5, k);
    pill(2, 8, 16, 11);
    R(9, 12, 2, 4, a);
  } else if (name === 'scroll') {
    pill(4, 2, 12, 16);
    for (let y of [2, 15]) {
      R(1, y, 18, 3, b);
      R(2, y, 16, 1, e);
    }
    R(7, 6, 6, 1, a);
    R(7, 8, 4, 1, a);
    R(10, 10, 3, 3, r);
  } else if (name === 'bell') {
    R(9, 1, 2, 4, e);
    R(8, 16, 4, 2, b);
    box(5, 4, 10, 10, b);
    R(6, 6, 7, 6, d);
    R(7, 6, 2, 4, e);
    R(3, 12, 14, 3, a);
    R(3, 12, 14, 1, e);
    R(9, 8, 2, 2, r);
  } else if (name === 'sound') {
    R(2, 7, 4, 6, b);
    R(2, 7, 4, 2, e);
    for (let i = 0; i < 5; i++) R(5 + i, 7 - i, 1, 6 + i * 2, i === 4 ? e : d);
    R(12, 7, 2, 6, d);
    R(15, 5, 1, 2, d);
    R(16, 7, 1, 6, e);
    R(15, 13, 1, 2, d);
  } else if (name === 'back') {
    for (let i = 0; i < 6; i++) {
      R(2 + i, 9 - i, 3, 2, d);
      R(2 + i, 9 + i, 3, 2, b);
    }
    R(3, 9, 15, 2, e);
    R(13, 8, 3, 4, d);
    R(17, 7, 1, 6, r);
  }
  return c;
}

// 五脉各用本脉的器物和配色。技能符独立绘制，避免把黑市道具当作角色能力。
const palettes: Record<CharacterId, [string, string, string]> = {
  xuanfu: ['#08463e', '#48cda1', '#fff0ac'],
  lingguang: ['#183961', '#83eaeb', '#edfffc'],
  tianji: ['#382366', '#bc88ff', '#ffedff'],
  fenlu: ['#742312', '#ef7636', '#ffdf82'],
  duohuo: ['#330e24', '#cc2742', '#ff9872'],
};
export function skillIcon(id: CharacterId, tier: RealmTier) {
  return cached(id + '-' + tier, () => {
    const canvas = document.createElement('canvas');
    canvas.width = 24;
    canvas.height = 32;
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    const [ink, accent, paper] = palettes[id];
    const gold = '#e8a246',
      deep = '#7a3e20',
      white = '#fffada';
    function px(x: number, y: number, w: number, h: number, color: string) {
      ctx.fillStyle = color;
      ctx.fillRect(x, y, w, h);
    }
    function step(x: number, y: number, w: number, h: number, col: string) {
      px(x + 1, y, w - 2, h, col);
      px(x, y + 1, w, h - 2, col);
    }
    function glint(x: number, y: number) {
      px(x - 1, y, 3, 1, accent);
      px(x, y - 2, 1, 5, accent);
      px(x, y, 1, 1, white);
    }
    // 双线符边、篆头和符脚随境界添笔。
    step(4, 2, 16, 27, '#201425');
    step(5, 2, 14, 26, deep);
    step(6, 3, 12, 24, paper);
    px(7, 4, 10, 22, ink);
    px(8, 5, 8, 20, paper);
    for (const x of [4, 17]) {
      step(x, 1, 3, 5, gold);
      px(x + 1, 1, 1, 3, white);
      px(x + 1, 24, 1, 6, gold);
    }
    px(8, 2, 8, 1, gold);
    px(11, 4, 2, 5, ink);
    px(9, 6, 6, 1, ink);
    px(11, 20, 2, 5, ink);
    px(9, 22, 6, 1, ink);
    if (id === 'xuanfu') {
      // 聚灵纳财、紫府道心、太清灵符、万法归道
      if (tier === 0) {
        step(5, 9, 14, 12, deep);
        step(6, 10, 12, 10, gold);
        step(7, 11, 10, 8, paper);
        px(9, 12, 6, 6, deep);
        px(10, 13, 4, 4, ink);
        px(10, 13, 3, 3, accent);
        glint(17, 10);
      } else if (tier === 1) {
        for (let y = 0; y < 13; y++) {
          const half = Math.min(7, 13 - y);
          px(12 - half, 9 + y, half * 2, 1, ink);
          if (y > 0 && half > 1) px(13 - half, 9 + y, 2 * half - 2, 1, accent);
        }
        step(9, 12, 6, 5, ink);
        px(11, 11, 2, 7, paper);
        px(9, 13, 6, 2, paper);
      } else if (tier === 2) {
        step(5, 9, 14, 12, ink);
        step(6, 10, 12, 10, accent);
        for (let i = 0; i < 3; i++) {
          px(7 + i * 3, 11, 3, 6 + i, paper);
          px(8 + i * 3, 12, 1, 4, deep);
        }
        glint(16, 18);
      } else {
        step(5, 8, 14, 14, deep);
        step(6, 9, 12, 12, gold);
        step(7, 10, 10, 10, ink);
        for (let i = 0; i < 4; i++) {
          ctx.save();
          ctx.translate(12, 15);
          ctx.rotate((i * Math.PI) / 2);
          px(-1, -8, 2, 6, gold);
          px(-1, -5, 2, 5, paper);
          ctx.restore();
        }
        step(10, 13, 4, 4, white);
      }
    } else {
      step(3, 7, 18, 16, ink);
      step(4, 8, 16, 14, accent);
      step(5, 9, 14, 12, ink);
      const mark = paintMark(schoolMark[id]);
      ctx.drawImage(mark, 4, 7, 16, 16);
      // 同一脉保留主形，境界变化用技能意象表达。
      if (id === 'lingguang') {
        if (tier === 1) {
          for (let i = 0; i < 3; i++) px(2 + i, 10 + 2 * i, 7 - i, 1, accent);
        } else if (tier === 2) {
          px(12, 16, 8, 1, paper);
          px(17, 13, 1, 7, accent);
          glint(16, 16);
        } else if (tier === 3) {
          ctx.save();
          ctx.translate(24, 0);
          ctx.scale(-1, 1);
          ctx.drawImage(mark, 4, 7, 16, 16);
          ctx.restore();
        }
      } else if (id === 'tianji') {
        if (tier === 1) {
          glint(12, 8);
          glint(12, 22);
        }
        if (tier === 2) {
          ctx.drawImage(mark, 1, 5, 12, 12);
          ctx.drawImage(mark, 11, 13, 12, 12);
        }
        if (tier === 3) {
          for (const x of [6, 18]) {
            glint(x, 9);
            glint(x, 21);
          }
          glint(12, 15);
        }
      } else if (id === 'fenlu') {
        if (tier === 1) {
          ctx.drawImage(paintMark('fire'), 6, 1, 12, 10);
        }
        if (tier === 2) {
          for (const x of [7, 11, 15]) step(x, 8, 3, 3, gold);
        }
        if (tier === 3) {
          step(8, 4, 8, 8, deep);
          step(9, 5, 6, 6, gold);
          px(10, 6, 2, 2, white);
        }
      } else {
        if (tier === 1) {
          for (const x of [4, 17]) {
            px(x, 9, 1, 6, accent);
            step(x - 1, 14, 3, 4, accent);
          }
        }
        if (tier === 2) {
          ctx.drawImage(mark, 0, 8, 10, 14);
          ctx.drawImage(mark, 14, 8, 10, 14);
        }
        if (tier === 3) {
          for (let i = 0; i < 6; i++) {
            px(4 + i, 7 + i, 2, 3, gold);
            px(18 - i, 7 + i, 2, 3, gold);
          }
          step(9, 13, 6, 6, ink);
          px(10, 15, 4, 1, paper);
        }
      }
    }
    for (let i = 0; i <= tier; i++) px(11 - 2 * tier + i * 4, 26, 2, 2, accent);
    if (tier >= 1) glint(3, 8);
    if (tier >= 2) glint(20, 22);
    if (tier >= 3) {
      glint(21, 6);
      glint(2, 24);
      px(11, 28, 2, 4, gold);
    }
    return canvas;
  });
}
