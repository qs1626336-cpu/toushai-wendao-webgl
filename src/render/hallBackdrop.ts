import { Texture } from 'pixi.js';

function surface(width: number, height: number) {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  return c.getContext('2d')!;
}
function linear(ctx: CanvasRenderingContext2D) {
  const t = Texture.from(ctx.canvas);
  t.source.scaleMode = 'linear';
  return t;
}

// 只在切换场景时生成一次半分辨率背景。人物单独渲染，保持原生轮廓。
export function hallBackdrop(img: HTMLImageElement) {
  const w = 628,
    h = 317;
  const ctx = surface(w, h);
  const dw = (h * 1.06 * img.naturalWidth) / img.naturalHeight;
  ctx.filter = 'blur(3.5px) brightness(57%)';
  ctx.drawImage(img, (w - dw) * 0.26, -h * 0.03, dw, h * 1.06);
  ctx.filter = 'none';
  const shade = ctx.createLinearGradient(0, 0, w, 0);
  shade.addColorStop(0, '#060e16f7');
  shade.addColorStop(0.2, '#06101994');
  shade.addColorStop(0.4, '#06101900');
  shade.addColorStop(0.57, '#050e17bd');
  shade.addColorStop(0.96, '#050d14de');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, w, h);
  const edge = ctx.createLinearGradient(0, 0, 0, h);
  edge.addColorStop(0, '#03080fbb');
  edge.addColorStop(0.24, '#03080f00');
  edge.addColorStop(0.75, '#060b1200');
  edge.addColorStop(1, '#060b12e0');
  ctx.fillStyle = edge;
  ctx.fillRect(0, 0, w, h);
  return linear(ctx);
}
export function heroMask() {
  const ctx = surface(400, 400);
  const gradient = ctx.createRadialGradient(200, 200, 0, 200, 200, 200);
  gradient.addColorStop(0.54, '#fff');
  gradient.addColorStop(0.71, '#eee');
  gradient.addColorStop(1, '#000');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 400, 400);
  return linear(ctx);
}
export function hallHighlight(tier: boolean) {
  const ctx = surface(228, 80);
  const gradient = ctx.createLinearGradient(0, 0, tier ? 0 : 228, tier ? 80 : 0);
  gradient.addColorStop(0, tier ? '#8d502200' : '#b6712442');
  gradient.addColorStop(1, tier ? '#8d502245' : '#b6712400');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 228, 80);
  const line = ctx.createLinearGradient(0, 0, 228, 0);
  line.addColorStop(0, tier ? '#ffd07900' : '#ac6c31');
  line.addColorStop(0.27, tier ? '#ffd079' : '#dfb669');
  if (tier) line.addColorStop(0.7, '#ffd079');
  line.addColorStop(1, '#ffd07900');
  ctx.fillStyle = line;
  if (!tier) ctx.fillRect(0, 3, 228, 2);
  ctx.fillRect(0, tier ? 77 : 75, 228, tier ? 3 : 2);
  return linear(ctx);
}
