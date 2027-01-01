import { Graphics, Rectangle, Texture } from 'pixi.js';
import { frames } from './stoneFrames';

export type Art = keyof typeof frames;
const regions = new Map<Art, Texture>();
const slices = new Map<Art, Texture[]>();

export function installStoneArt(image: HTMLImageElement) {
  if (regions.size) return;
  const source = Texture.from(image).source;
  source.scaleMode = 'linear';
  for (const key of Object.keys(frames) as Art[]) {
    const [x, y, w, h] = frames[key];
    if (key === 'rivet') {
      // 仅修复 rivet 图块中央自带的两条横向暗痕，保留四角铆钉、外框与斜角高光不变。
      const cv = document.createElement('canvas');
      cv.width = w;
      cv.height = h;
      const g = cv.getContext('2d')!;
      g.drawImage(image, x, y, w, h, 0, 0, w, h);
      const grad = g.createLinearGradient(0, 19, 0, 72);
      grad.addColorStop(0, '#485464');
      grad.addColorStop(0.5, '#404f61');
      grad.addColorStop(1, '#465464');
      g.fillStyle = grad;
      g.fillRect(30, 19, 159, 53);
      const rivetTex = Texture.from(cv);
      rivetTex.source.scaleMode = 'linear';
      regions.set(key, rivetTex);
      continue;
    }
    regions.set(key, new Texture({ source, frame: new Rectangle(x, y, w, h) }));
  }
}

export function art(key: Art) {
  return regions.get(key)!;
}

// 九宫格保留石刻转角和铆钉的比例，四边和中心适配不同宽高。
export function stonePlate(g: Graphics, key: Art, x: number, y: number, w: number, h: number,
                           corner: number, tint = 0xffffff) {
  const texture = art(key);
  const f = texture.frame;
  let parts = slices.get(key);
  if (!parts) {
    const cut = Math.min(32, Math.floor(Math.min(f.width, f.height) * 0.32));
    const xs = [0, cut, f.width - cut, f.width];
    const ys = [0, cut, f.height - cut, f.height];
    parts = [];
    for (let j = 0; j < 3; j++) {
      for (let i = 0; i < 3; i++) {
        const frame = new Rectangle(f.x + xs[i], f.y + ys[j], xs[i+1] - xs[i], ys[j+1] - ys[j]);
        parts.push(new Texture({ source: texture.source, frame }));
      }
    }
    slices.set(key, parts);
  }
  const c = Math.min(corner, Math.floor(w / 2), Math.floor(h / 2));
  const xs = [x, x+c, x+w-c, x+w];
  const ys = [y, y+c, y+h-c, y+h];
  g.setFillStyle(0xffffff);
  for (let j = 0; j < 3; j++) {
    for (let i = 0; i < 3; i++) {
      const dw = xs[i+1] - xs[i], dh = ys[j+1] - ys[j];
      if (dw > 0 && dh > 0) g.texture(parts[j*3+i], tint, xs[i], ys[j], dw, dh);
    }
  }
  return g;
}

export function corners(g: Graphics, key: 'corner' | 'bracket', x: number, y: number, w: number, h: number, size: number) {
  g.setFillStyle(0xffffff);
  for (const dx of [0, 1]) {
    for (const dy of [0, 1]) {
      g.context.save().setTransform(dx ? -1 : 1, 0, 0, dy ? -1 : 1, x + dx * w, y + dy * h);
      g.texture(art(key), 0xffffff, 0, 0, size, size);
      g.restore();
    }
  }
}

export function stoneHeader(g: Graphics, x: number, y: number, w: number, h: number, boss = false) {
  g.setFillStyle(0xffffff);
  g.texture(art('lintel'), boss ? 0xffb6af : 0xc9d5df, x + 2, y + 2, w - 4, h);
  corners(g, 'corner', x, y, w, h + 4, 19);
}

// 光晕使用预烘焙的透明九宫格，不需要每帧模糊或全屏滤镜。
export function plateGlow(x: number, y: number, w: number, h: number, tint = 0xffb54a) {
  const glow = stonePlate(new Graphics(), 'glow', x - 15, y - 15, w + 30, h + 30, 30, tint);
  glow.alpha = 0.46;
  glow.eventMode = 'none';
  return glow;
}
