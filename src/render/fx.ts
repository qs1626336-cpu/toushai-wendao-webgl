import { Container, Graphics, Text } from 'pixi.js';
import { makeText } from './theme';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  life: number;
  maxLife: number;
  color: number;
  gravity: number;
}

interface FloatingBanner {
  node: Text;
  vy: number;
  life: number;
  maxLife: number;
  startScale: number;
}

interface SlashEffect {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: number;
  width: number;
  life: number;
  maxLife: number;
}

/**
 * 纯 WebGL GPU 特效层（零 DOM 节点、零 CSS 滤镜）：
 * - 环境萤火/火星粒子
 * - 7 档剑阵斩击光刃与太虚止时星盘波纹
 * - 击中溅射火花、飘字伤害、气运命中与道心免疫播报
 */
export class FxLayer extends Container {
  private gfx = new Graphics();
  private textLayer = new Container();
  private particles: Particle[] = [];
  private banners: FloatingBanner[] = [];
  private slashes: SlashEffect[] = [];
  private freezeTimer = 0;
  private freezeColor = 0x5ae6ff;
  private freezeCx = 0;
  private freezeCy = 0;
  private ambientBounds = { x: 0, y: 0, w: 600, h: 250 };
  private ambientColor = 0xffc466;
  private ambientAcc = 0;

  constructor() {
    super();
    this.eventMode = 'none';
    this.addChild(this.gfx, this.textLayer);
  }

  setAmbientZone(x: number, y: number, w: number, h: number, sceneId: number): void {
    this.ambientBounds = { x, y, w, h };
    const sceneColors = [0xffcf70, 0x5effb3, 0x9de6ff, 0xffe4a0, 0xff5a5a, 0xa8f0ff, 0xffd066, 0xff4266];
    this.ambientColor = sceneColors[sceneId % sceneColors.length] ?? 0xffcf70;
  }

  burst(x: number, y: number, color: number, count = 18, speed = 130): void {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const sp = speed * (0.35 + Math.random() * 0.85);
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * sp,
        vy: Math.sin(ang) * sp - 25,
        size: 2 + Math.random() * 3.5,
        life: 0,
        maxLife: 0.35 + Math.random() * 0.35,
        color,
        gravity: 160,
      });
    }
  }

  /** 7 档道法剑阵特效（0 飞剑 .. 4 太虚止时 .. 6 万剑归墟） */
  playSpellEffect(
    power: number,
    srcX: number,
    srcY: number,
    dstX: number,
    dstY: number,
  ): void {
    const tierColors = [0xffdf78, 0x62efad, 0xff6e3a, 0xc28cff, 0x5ae6ff, 0x8effd2, 0xff4477];
    const col = tierColors[Math.min(tierColors.length - 1, power)] ?? 0xffdf78;
    const swordCount = [1, 3, 5, 7, 9, 12, 16][Math.min(6, power)];

    for (let i = 0; i < swordCount; i++) {
      const spreadY = (i - (swordCount - 1) / 2) * 16;
      this.slashes.push({
        x1: srcX + (Math.random() - 0.5) * 30,
        y1: srcY + spreadY * 0.6,
        x2: dstX + (Math.random() - 0.5) * 44,
        y2: dstY + spreadY * 0.45,
        color: i % 3 === 0 ? 0xffffff : col,
        width: 2.5 + power * 0.8,
        life: -i * 0.025,
        maxLife: 0.34 + power * 0.04,
      });
    }

    this.burst(dstX, dstY, col, 16 + power * 10, 140 + power * 36);
    if (power >= 4) {
      this.freezeTimer = 0.72 + (power - 4) * 0.22;
      this.freezeColor = col;
      this.freezeCx = dstX;
      this.freezeCy = dstY;
    }
  }

  floatText(
    x: number,
    y: number,
    text: string,
    color = 0xffe48c,
    size = 24,
    duration = 1.05,
  ): void {
    const node = makeText(text, size, color, { bold: true, align: 'center', stroke: 0x09131c });
    node.anchor.set(0.5);
    node.position.set(x, y);
    node.scale.set(1.32);
    this.textLayer.addChild(node);
    this.banners.push({
      node,
      vy: -38,
      life: 0,
      maxLife: duration,
      startScale: 1.32,
    });
  }

  update(dtSec: number): void {
    const dt = Math.min(0.05, dtSec);
    this.gfx.clear();

    // 1. 温和环境微粒
    this.ambientAcc += dt;
    if (this.ambientAcc >= 0.14 && this.particles.length < 90) {
      this.ambientAcc = 0;
      const b = this.ambientBounds;
      this.particles.push({
        x: b.x + Math.random() * b.w,
        y: b.y + b.h * (0.65 + Math.random() * 0.35),
        vx: (Math.random() - 0.5) * 14,
        vy: -(16 + Math.random() * 24),
        size: 1.5 + Math.random() * 2,
        life: 0,
        maxLife: 1.8 + Math.random() * 1.4,
        color: this.ambientColor,
        gravity: 0,
      });
    }

    // 2. 太虚止时 / 九天剑域 / 万剑归墟星盘波纹
    if (this.freezeTimer > 0) {
      this.freezeTimer = Math.max(0, this.freezeTimer - dt);
      const q = this.freezeTimer;
      const r1 = 36 + (1 - q) * 84;
      const r2 = 22 + (1 - q) * 124;
      this.gfx.circle(this.freezeCx, this.freezeCy, r1).stroke({
        color: this.freezeColor,
        width: 3,
        alpha: Math.min(0.85, q * 1.4),
      });
      this.gfx.circle(this.freezeCx, this.freezeCy, r2).stroke({
        color: 0xffffff,
        width: 1.5,
        alpha: Math.min(0.65, q),
      });
      for (let k = 0; k < 8; k++) {
        const ang = (k / 8) * Math.PI * 2 + q * 2.4;
        const sx = this.freezeCx + Math.cos(ang) * r1 * 0.72;
        const sy = this.freezeCy + Math.sin(ang) * r1 * 0.72;
        const ex = this.freezeCx + Math.cos(ang) * (r1 + 26);
        const ey = this.freezeCy + Math.sin(ang) * (r1 + 26);
        this.gfx.moveTo(sx, sy).lineTo(ex, ey).stroke({
          color: this.freezeColor,
          width: 2,
          alpha: Math.min(0.75, q * 1.3),
        });
      }
    }

    // 3. 剑光斩击
    for (let i = this.slashes.length - 1; i >= 0; i--) {
      const s = this.slashes[i];
      s.life += dt;
      if (s.life < 0) continue;
      if (s.life >= s.maxLife) {
        this.slashes.splice(i, 1);
        continue;
      }
      const p = s.life / s.maxLife;
      const head = Math.min(1, p * 2.2);
      const tail = Math.max(0, (p - 0.28) * 1.4);
      const xA = s.x1 + (s.x2 - s.x1) * tail;
      const yA = s.y1 + (s.y2 - s.y1) * tail;
      const xB = s.x1 + (s.x2 - s.x1) * head;
      const yB = s.y1 + (s.y2 - s.y1) * head;
      this.gfx.moveTo(xA, yA).lineTo(xB, yB).stroke({
        color: s.color,
        width: s.width * (1 - p * 0.55),
        alpha: 1 - p,
      });
    }

    // 4. 粒子更新与绘制
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.particles.splice(i, 1);
        continue;
      }
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const a = 1 - p.life / p.maxLife;
      this.gfx.rect(p.x - p.size * 0.5, p.y - p.size * 0.5, p.size, p.size).fill({
        color: p.color,
        alpha: a * 0.9,
      });
    }

    // 5. 飘字动画
    for (let i = this.banners.length - 1; i >= 0; i--) {
      const b = this.banners[i];
      b.life += dt;
      if (b.life >= b.maxLife) {
        b.node.destroy();
        this.banners.splice(i, 1);
        continue;
      }
      const p = b.life / b.maxLife;
      b.node.y += b.vy * dt * (1 - p * 0.6);
      const sc = p < 0.18 ? b.startScale - (b.startScale - 1) * (p / 0.18) : 1;
      b.node.scale.set(sc);
      b.node.alpha = p > 0.7 ? Math.max(0, 1 - (p - 0.7) / 0.3) : 1;
    }
  }
}
