const TAU = Math.PI * 2;
const { cos, sin } = Math;

/** 元婴脚下金阵。先在地面上旋转阵纹再投影，保持光环贴地、线宽稳定。 */
export function drawYuanyingHalo(g: CanvasRenderingContext2D, x: number, y: number, scale: number, time: number) {
  const turn = time * TAU / 6;
  const radius = 134;
  const depth = 19;
  g.save();
  g.translate(Math.round(x), Math.round(y) - 4 * scale);
  g.scale(scale, scale);
  // 人物两帧先在透明底上混合，再由近到远补画脚阵，起手时金光不会透过靴子。
  g.globalCompositeOperation = 'destination-over';
  g.lineJoin = g.lineCap = 'round';

  function stroke(width: number, color: string) {
    g.lineWidth = width;
    g.strokeStyle = color;
    g.stroke();
  }

  // 两点长短不一的流光沿外圈行走，和阵纹错向旋转。
  for (let i = 0; i < 2; i++) {
    const a = turn + Math.PI * i;
    const extent = i ? 0.68 : 1.2;
    const px = radius * cos(a);
    const py = depth * sin(a);
    const size = (i ? 4.2 : 5.8) + sin(turn * 4) * 0.6;
    g.save();
    g.translate(px, py);
    g.scale(size * 1.65, size);
    g.beginPath();
    g.moveTo(-1, 0);
    g.quadraticCurveTo(-0.16, -0.16, 0, -1);
    g.quadraticCurveTo(0.16, -0.16, 1, 0);
    g.quadraticCurveTo(0.16, 0.16, 0, 1);
    g.quadraticCurveTo(-0.16, 0.16, -1, 0);
    g.fillStyle = '#fffad5';
    g.fill();
    const glow = g.createRadialGradient(0, 0, 0, 0, 0, 2.8);
    glow.addColorStop(0, '#fffbe6');
    glow.addColorStop(0.28, '#ffe484bc');
    glow.addColorStop(1, '#ffbb3900');
    g.fillStyle = glow;
    g.fillRect(-3, -3, 6, 6);
    g.restore();
    // 越靠近尾端越细、越淡。
    for (let j = 1; j <= 3; j++) {
      g.beginPath();
      g.ellipse(0, 0, radius, depth, 0, a - extent * j / 3, a);
      stroke(4 - j, '#fff3b97a');
      stroke(10 - j, '#ffca5526');
    }
  }

  // 六枚菱形符印随内圈缓转，尖端穿过外沿。
  const step = TAU / 6;
  g.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = step * i - turn * 0.5;
    const u = cos(a);
    const v = sin(a);
    g.moveTo(149 * u, 22 * v);
    g.lineTo(117 * u - 17 * v, 16 * v + 3 * u);
    g.lineTo(83 * u, 11 * v);
    g.lineTo(117 * u + 17 * v, 16 * v - 3 * u);
    g.closePath();
    g.moveTo(117 * cos(a + 0.14), 16 * sin(a + 0.14));
    g.ellipse(0, 0, 117, 16, 0, a + 0.14, a + step - 0.14);
  }
  stroke(1.8, '#ffe492d9');
  stroke(3.5, '#ffc04b24');
  stroke(6, '#ffb53318');
  stroke(10, '#ffb5330b');

  g.beginPath();
  g.ellipse(0, 0, radius, depth, 0, 0, TAU);
  stroke(2.5, '#ffe08bbd');
  stroke(5, '#ffca552c');
  stroke(8, '#ffbf491e');
  stroke(12, '#ffad3614');
  stroke(16, '#ffa8330c');
  stroke(22, '#ffa83306');

  // 中央留暗，保留靴底投影。暖光在阵沿聚拢，向地面散开。
  g.scale(1, depth / radius);
  const light = g.createRadialGradient(0, 0, 0, 0, 0, 162);
  light.addColorStop(0, '#ffc04b00');
  light.addColorStop(0.48, '#ffba3926');
  light.addColorStop(0.72, '#ffcb5666');
  light.addColorStop(0.82, '#ffe29096');
  light.addColorStop(1, '#ffa73700');
  g.fillStyle = light;
  g.fillRect(-162, -162, 324, 324);
  g.restore();
}
