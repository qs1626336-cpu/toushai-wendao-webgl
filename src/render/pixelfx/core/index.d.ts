export interface PixelFXFrame {
  w: number;
  h: number;
  ox: number;
  oy: number;
  color: Uint32Array;
  light: Uint32Array;
}

export interface PixelFXPainter {
  fade: number;
  lightK: number;
  layer: 'back' | 'front';
  reset(): PixelFXPainter;
  place(x: number, y: number, flip?: boolean, angle?: number): PixelFXPainter;
  px(x: number, y: number, c: number): void;
  dot(x: number, y: number, c: number, a?: number): void;
  light(x: number, y: number, c: number, k?: number): void;
  blend(x: number, y: number, c: number, a: number): void;
  disc(
    cx: number,
    cy: number,
    r: number,
    c: number | ((d: number, ang: number) => number),
    a: number | ((d: number, ang: number) => number),
  ): void;
  line(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    c: number | ((u: number) => number),
    a?: number | ((u: number) => number),
  ): void;
  beam(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    width: number,
    c: number | ((u: number, v: number) => number),
    a?: number | ((u: number, v: number) => number),
  ): void;
  circle(
    cx: number,
    cy: number,
    r: number,
    c: number | ((d: number, ang: number) => number),
    a?: number | ((d: number, ang: number) => number),
  ): void;
  ellipse(
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    c: number | ((d: number, ang: number) => number),
    a?: number | ((d: number, ang: number) => number),
  ): void;
  ring(
    cx: number,
    cy: number,
    r: number,
    w: number,
    c: number | ((v: number, ang: number) => number),
    a?: number | ((v: number, ang: number) => number),
  ): void;
  rect(x: number, y: number, w: number, h: number, c: number, a?: number): void;
  poly(pts: Array<[number, number]>, c: number | ((x: number, y: number) => number), a?: number): void;
  glow(x: number, y: number, r: number, c: number, k?: number): void;
  glowLine(x0: number, y0: number, x1: number, y1: number, r: number, c: number, k?: number): void;
  glowRing(x: number, y: number, R: number, r: number, c: number, k?: number): void;
  shade(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    fn: (x: number, y: number, out: { c: number; a: number; l: number; k: number }) => number | void,
  ): void;
}

export interface PixelFXModule {
  meta?: {
    name?: string;
    duration?: number;
    loop?: boolean;
    size?: [number, number];
    origin?: [number, number];
    options?: Record<string, unknown>;
  };
  create?: (opts: Record<string, unknown>) => {
    update?: (dt: number, opts: Record<string, unknown>) => void;
    drawBack?: (p: PixelFXPainter, t: number, opts: Record<string, unknown>) => void;
    draw: (p: PixelFXPainter, t: number, opts: Record<string, unknown>) => void;
  };
  drawBack?: (p: PixelFXPainter, t: number, opts: Record<string, unknown>) => void;
  draw?: (p: PixelFXPainter, t: number, opts: Record<string, unknown>) => void;
}

export interface PixelFXInstance {
  readonly t: number;
  meta: Record<string, unknown>;
  options: Record<string, unknown>;
  update(dt: number): void;
  draw(frame: PixelFXFrame, layer?: 'back' | 'front'): void;
  stop(): void;
  done(): boolean;
}

export const TAU: number;
export const WHITE: number;
export function hex(s: string | number): number;
export function fit(ramp: Array<string | number>, n: number): number[];
export function mix(a: number, b: number, t: number): number;
export function clamp(v: number, lo?: number, hi?: number): number;
export function smooth(a: number, b: number, x: number): number;
export function fract(x: number): number;
export function sparkle(
  p: PixelFXPainter,
  x: number,
  y: number,
  r: number,
  cCore: number,
  cHalo: number,
  lightK?: number,
): void;
export function bolt(
  r: unknown,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  opts?: { jag?: number; depth?: number },
): Array<[number, number]>;
export function rng(...seeds: number[]): {
  next(): number;
  range(a: number, b: number): number;
  chance(p: number): boolean;
};
export function createFrame(w: number, h: number, ox?: number, oy?: number): PixelFXFrame;
export function clearFrame(f: PixelFXFrame): PixelFXFrame;
export function painterFor(f: PixelFXFrame): PixelFXPainter;
export function createFx(mod: PixelFXModule, opts?: Record<string, unknown>): PixelFXInstance;
export function composite(
  f: PixelFXFrame,
  out: Uint8ClampedArray,
  bg?: number | Uint32Array | null,
  lightK?: number,
): Uint8ClampedArray;
