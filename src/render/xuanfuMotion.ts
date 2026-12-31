import { XUANFU_SHEETS } from './xuanfuSheets';

export const ATTACK_FPS = 30;
export const ATTACK_MS = 2000;
export const RELEASE_FRAME = 21;
export const RELEASE_MS = RELEASE_FRAME * 1000 / ATTACK_FPS;
// PixelFX has an 80 ms lead-in before its traveling effects leave the hand.
export const FX_START_MS = RELEASE_MS - 80;
export const HIT_MS = FX_START_MS + 460;
export const COUNTER_HIT_MS = FX_START_MS + 1160;
export const HERO_SCALE = 0.73;
export const motionPath = './assets/hero/motion/';
type Grid = typeof XUANFU_SHEETS[number]['idle' | 'attack'];
type Clip = 'idle' | 'attack';

interface Slot {
  image?: HTMLImageElement;
  pending?: Promise<void>;
  retryAt?: number;
}

// Keep only the active realm's decoded sheets. Never upload a whole atlas to Pixi.
let current = { realm: -1, idle: {} as Slot, attack: {} as Slot };
function request(realm: number, clip: Clip): Slot {
  if (current.realm !== realm) current = { realm, idle: {}, attack: {} };
  const slot = current[clip];
  if (slot.image || slot.pending || performance.now() < (slot.retryAt ?? 0)) return slot;
  const image = new Image();
  image.decoding = 'async';
  image.src = motionPath + XUANFU_SHEETS[realm][clip].file;
  slot.pending = image.decode().then(() => { slot.image = image; }).catch(() => {
    slot.retryAt = performance.now() + 5000;
    console.warn('人物动画暂不可用，保留当前境界立绘', image.src);
  }).finally(() => { slot.pending = undefined; });
  return slot;
}

export async function prepareBattleMotion(realm: number) {
  await Promise.all([request(realm, 'idle').pending, request(realm, 'attack').pending]);
}

function draw(g: CanvasRenderingContext2D, source: HTMLImageElement, grid: Grid,
              index: number, x: number, y: number, scale: number) {
  const { w, h, cols, ax, ay } = grid;
  g.drawImage(source, index % cols * w, Math.floor(index / cols) * h, w, h,
    Math.round(x) - ax * scale, Math.round(y) - ay * scale, w * scale, h * scale);
}

export function drawIdle(g: CanvasRenderingContext2D, posters: HTMLImageElement[], realm: number,
                         time: number, x: number, y: number, scale: number) {
  const meta = XUANFU_SHEETS[realm];
  const sheet = request(realm, 'idle').image;
  const frame = Math.floor(time * 24 + 1e-7) % meta.count;
  draw(g, sheet ?? posters[realm], meta.idle, sheet ? (frame + meta.count) % meta.count : 0, x, y, scale);
}

export class BattleMotion {
  private idleOffset = 0;
  private realm = -1;
  private actionStart = -Infinity;
  private priorOffset = 0;

  render(g: CanvasRenderingContext2D, posters: HTMLImageElement[], realm: number, time: number,
         ageMs: number, forceCast: boolean, x: number, y: number, hurt: number) {
    if (realm !== this.realm) {
      this.realm = realm;
      this.idleOffset = 0;
      this.actionStart = -Infinity;
    }
    const meta = XUANFU_SHEETS[realm];
    const attack = request(realm, 'attack').image;
    if (ageMs >= 0) {
      const start = time * 1000 - ageMs;
      if (Math.abs(start - this.actionStart) > 0.01) {
        this.actionStart = start;
        this.priorOffset = this.idleOffset;
        this.idleOffset = meta.resume / 24 - (start + ATTACK_MS) / 1000;
      }
    }
    g.save();
    if (hurt > 0) {
      g.filter = 'brightness(' + (1 + hurt * 0.9) + ')';
    }
    if (attack && (forceCast || (ageMs >= 0 && ageMs < ATTACK_MS))) {
      const f = forceCast ? RELEASE_FRAME : Math.floor(ageMs * ATTACK_FPS / 1000);
      // The HD hero surface is transparent here. Premultiplied blending keeps
      // the face opaque when a roll interrupts an arbitrary idle phase.
      if (!forceCast && ageMs < 150) {
        const p = ageMs / 150;
        const weight = p * p * (3 - 2 * p);
        g.globalAlpha = 1 - weight;
        drawIdle(g, posters, realm, time + this.priorOffset, x, y, HERO_SCALE);
        g.globalCompositeOperation = 'lighter';
        g.globalAlpha = weight;
      }
      draw(g, attack, meta.attack, f, x, y, HERO_SCALE);
    } else {
      drawIdle(g, posters, realm, time + this.idleOffset, x, y, HERO_SCALE);
    }
    g.restore();
  }
}
