import { Texture } from 'pixi.js';

// 舞台和角色分层。台面中心对应大厅脚底 (476, 475)，右侧暗部承托境界说明。
export function hallBackdrop(courtyard: HTMLImageElement) {
  const canvas = document.createElement('canvas');
  canvas.width = 2512;
  canvas.height = 1268;
  const g = canvas.getContext('2d')!;
  g.scale(2, 2);
  g.fillStyle = '#121c27';
  g.fillRect(0, 0, 1256, 634);
  g.drawImage(courtyard, 161, 43, 630, 596);
  const shade = g.createLinearGradient(520, 0, 790, 0);
  shade.addColorStop(0, '#121c2700');
  shade.addColorStop(0.44, '#121c2744');
  shade.addColorStop(0.82, '#121c27f2');
  shade.addColorStop(1, '#121c27');
  g.fillStyle = shade;
  g.fillRect(520, 0, 736, 634);
  const veil = g.createLinearGradient(0, 0, 0, 634);
  veil.addColorStop(0, '#101b26ac');
  veil.addColorStop(0.49, '#101b2600');
  veil.addColorStop(0.76, '#101b2600');
  veil.addColorStop(1, '#0d1622ba');
  g.fillStyle = veil;
  g.fillRect(0, 0, 1256, 634);
  const texture = Texture.from(canvas);
  texture.source.scaleMode = 'linear';
  return texture;
}
