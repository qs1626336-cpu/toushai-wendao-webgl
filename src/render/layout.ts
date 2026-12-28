import type { SafeAreaInsets } from '../platform';

/**
 * 约束黄金比例舞台（1620 × 818，约 1.98:1）：
 * - 比 v14.2（1489 × 818 = 1.82:1）略长 +131px，更贴合 iPhone 扣掉左右安全区后的横屏比例（~2.0:1）
 * - 在桌面宽屏/带鱼屏/iPad 上保持严格比例锁定与等比缩放，彻底杜绝界面拉伸失调与控件互撞
 * - 所有虚拟坐标恒定（0..1620, 0..818），100% 还原 v14.2 像素级精工排版
 */
export const STAGE_W = 1620;
export const STAGE_H = 818;

export interface StageViewport {
  screenW: number;
  screenH: number;
  safe: SafeAreaInsets;
  scale: number;
  offsetX: number;
  offsetY: number;
  stageW: number;
  stageH: number;
}

export function computeStageViewport(
  screenW: number,
  screenH: number,
  safe: SafeAreaInsets,
): StageViewport {
  const availW = Math.max(200, screenW - safe.left - safe.right);
  const availH = Math.max(160, screenH - safe.top - safe.bottom);
  const scale = Math.min(availW / STAGE_W, availH / STAGE_H);
  const drawnW = STAGE_W * scale;
  const drawnH = STAGE_H * scale;
  const offsetX = safe.left + (availW - drawnW) * 0.5;
  const offsetY = safe.top + (availH - drawnH) * 0.5;
  return {
    screenW,
    screenH,
    safe,
    scale,
    offsetX,
    offsetY,
    stageW: STAGE_W,
    stageH: STAGE_H,
  };
}

/** 固定 1620 × 818 舞台内的精确分区坐标（复刻并拓宽 v14.2 双大区界面） */
export const ZONES = {
  sidebar: { x: 0, y: 0, w: 282, h: 818 },
  arena: { x: 282, y: 0, w: 1338, h: 374 },
  table: { x: 282, y: 374, w: 1338, h: 444 },
  middle: { x: 282, y: 374, w: 878, h: 444 },
  tray: { x: 1160, y: 374, w: 460, h: 444 },
  trayCenter: { x: 1390, y: 586, r: 196 },
  castOrigin: { x: 318, y: 492, size: 112, gap: 18 },
  holdOrigin: { x: 468, y: 696, size: 98, gap: 24 },
  freshRingR: 130,
  freshSize: 82,
} as const;
