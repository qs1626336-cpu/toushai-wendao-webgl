import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { XUANFU_SHEETS } from '../src/render/xuanfuSheets';
import { ATTACK_MS, BattleMotion, FX_START_MS, HIT_MS, prepareBattleMotion, RELEASE_MS, sourceCell } from '../src/render/xuanfuMotion';

test('four realms have complete transparent WebP grids and valid resume points', () => {
  assert.equal(XUANFU_SHEETS.length, 4);
  for (const meta of XUANFU_SHEETS) {
    assert.equal(meta.resume, (meta.entry + 14) % meta.count);
    for (const grid of [meta.idle, meta.attack]) {
      const file = readFileSync('public/assets/hero/motion/' + grid.file);
      assert.equal(file.toString('ascii', 8, 16), 'WEBPVP8X');
      assert.ok(file[20] & 16);
      const frames = grid === meta.attack ? 60 : meta.count;
      assert.equal(file.readUIntLE(24, 3) + 1, grid.cols * grid.w);
      assert.equal(file.readUIntLE(27, 3) + 1, Math.ceil(frames / grid.cols) * grid.h);
      const mobile = readFileSync('public/assets/hero/motion/mobile/' + grid.file);
      const cell = sourceCell(grid, true);
      assert.ok(mobile[20] & 16);
      assert.equal(mobile.readUIntLE(24, 3) + 1, grid.cols * cell.w);
      assert.equal(mobile.readUIntLE(27, 3) + 1, Math.ceil(frames / grid.cols) * cell.h);
      assert.ok(Math.max(grid.cols * cell.w, Math.ceil(frames / grid.cols) * cell.h) <= 2048);
    }
  }
});

test('attack releases at 700ms, keeps the foot pivot and rejoins idle after 2s', async () => {
  assert.deepEqual([FX_START_MS, RELEASE_MS, HIT_MS, ATTACK_MS], [620, 700, 1080, 2000]);
  const original = globalThis.Image;
  try {
    globalThis.Image = class {
      onload?: () => void;
      src = '';
      constructor() { queueMicrotask(() => this.onload?.()); }
      async decode() { throw new Error('decode unavailable'); }
    } as unknown as typeof Image;
    for (const [realm, meta] of XUANFU_SHEETS.entries()) {
      await prepareBattleMotion(realm);
      const motion = new BattleMotion();
      let frame = -1;
      let clip = '';
      const g = {
        save() {}, restore() {},
        drawImage(img: HTMLImageElement, sx: number, sy: number, w: number, h: number, x: number, y: number, dw: number, dh: number) {
          const grid = img.src.endsWith('_attack.webp') ? meta.attack : meta.idle;
          clip = grid.file;
          frame = sx / w + sy / h * grid.cols;
          assert.ok(Math.abs(x + grid.ax * dw / w - 249) < 1e-6);
          assert.ok(Math.abs(y + grid.ay * dh / h - 334) < 1e-6);
        },
      } as unknown as CanvasRenderingContext2D;
      for (const [ms, expected] of [[0,0],[200,6],[700,21],[1080,32],[1999,59],[2001,meta.resume]]) {
        motion.render(g, [], realm, 10 + ms / 1000, ms, false, 249, 334, 0);
        assert.equal(clip, (ms < ATTACK_MS ? meta.attack : meta.idle).file);
        assert.equal(frame, expected);
      }
    }
  } finally {
    if (original) globalThis.Image = original;
    else Reflect.deleteProperty(globalThis, 'Image');
  }
});
