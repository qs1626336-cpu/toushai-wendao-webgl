import { ColorMatrixFilter, Container, Graphics, Sprite } from 'pixi.js';
import type { GameEngine } from '../core/engine';
import type { AscendRitualSpec, Die, ElementType } from '../core/types';
import {
  CHARMS,
  GRADES,
  PSEUDO_GRADES,
  charmDisplayDesc,
} from '../core/rules';
import { STAGE_H, STAGE_W } from './layout';
import { dieKey, type GameTextures } from './assets';
import { ELEM_COLORS, PALETTE, attachImmortalSheen, createButton, drawStonePanel, fitSprite, makeText } from './theme';
import { charmVisualTheme } from './modals';
import { soundEngine } from '../audio/sound';

const delay = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const easeOutQuad = (t: number) => 1 - (1 - t) * (1 - t);
const easeInQuad = (t: number) => t * t;
const easeInOutQuad = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

/** 未命中空槽使用的低饱和柔和五行底色（无框无点数，只留素色底 + 五行单字） */
const MUTED_ELEM_BG: Record<ElementType, { fill: number; txt: number }> = {
  金: { fill: 0x3b3626, txt: 0xcab98a },
  木: { fill: 0x24362d, txt: 0x8dbda3 },
  水: { fill: 0x22323f, txt: 0x8bb6d4 },
  火: { fill: 0x3d2626, txt: 0xd49690 },
  土: { fill: 0x382f25, txt: 0xc7ad8e },
};

function animateMs(ms: number, fn: (q: number) => void): Promise<void> {
  return new Promise((resolve) => {
    let start: number | undefined;
    const step = (now: number) => {
      if (start === undefined) start = now;
      const q = ms <= 0 ? 1 : Math.min(1, (now - start) / ms);
      fn(q);
      if (q >= 1) resolve();
      else requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}

function scatterPositions(count: number, radius = 128): Array<{ x: number; y: number }> {
  const pts: Array<{ x: number; y: number }> = [];
  const minDist = count >= 6 ? 88 : 96;
  for (let attempt = 0; attempt < 28; attempt++) {
    pts.length = 0;
    for (let i = 0; i < 200 && pts.length < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * radius;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      if (pts.every((p) => Math.hypot(p.x - x, p.y - y) > minDist)) pts.push({ x, y });
    }
    if (pts.length === count) return pts;
  }
  const turn = Math.random() * Math.PI * 2;
  return Array.from({ length: count }, (_, i) => {
    const a = turn + (i * Math.PI * 2) / Math.max(1, count);
    return { x: Math.cos(a) * (radius * 0.78), y: Math.sin(a) * (radius * 0.72) };
  });
}

interface RitualTumbleDie {
  die: Die;
  matched: boolean;
  node: Container;
  resin: Sprite;
  shine: Sprite;
  luckHalo: Graphics;
  badge: Container;
  p: { x: number; y: number };
  scatterX: number;
  scatterY: number;
  angle: number;
  spin: number;
  start: number;
  phase: number;
  curFrame: number;
  bounces: number;
}

interface RitualSpark {
  gfx: Graphics;
  vx: number;
  vy: number;
  g: number;
  age: number;
  life: number;
}

export interface CharmAscendRitualCallbacks {
  onComplete: (result: { ok: boolean; msg: string; ascendedHit: boolean }) => void;
}

/**
 * 全屏半透明黑幕「摇骰炼符 · 符箓升阶仪式」独立演出层（极简去冗余外框版）：
 * 1. 半透明黑幕 + 顶部极简标题与「!」规则折叠按钮 + 3 格纯素色五行锁槽（无点数干扰）
 * 2. 居中静止像素骰盅（不呼吸）+ 底部微亮摇骰按钮与旁侧剩余次数标注
 * 3. 1:1 复刻对战区摇盅(clatter) / 揭盅 / 6 帧 3 弹跳落骰(dieLandSfx) / 金边弹跳高亮结算(payLuck)
 * 4. 终局纯符箓本体变色蜕变动画（无多余外框/圆圈）：
 *    - 成功：符箓本体自底至顶染满伪阶新色 + 星芒爆闪 + 旁侧「升阶成功！」+ 金钟和弦音效
 *    - 失败：符箓本体染色至 58% 骤停裂纹 + 整张符箓褪色变灰震颤 + 灰烟飘散 + 旁侧「升阶失败」+ 熄火碎裂音效
 */
export class CharmAscendRitualOverlay extends Container {
  private engine: GameEngine;
  private textures: GameTextures;
  private sparks: RitualSpark[] = [];
  private sparkLayer = new Container();
  private contentLayer = new Container();
  private active = false;
  private alive = false;
  private idleRaf = 0;

  constructor(engine: GameEngine, textures: GameTextures) {
    super();
    this.engine = engine;
    this.textures = textures;
    this.visible = false;
    this.eventMode = 'static';
    this.addChild(this.contentLayer, this.sparkLayer);
  }

  get isActive(): boolean {
    return this.active;
  }

  update(dt: number): void {
    if (!this.visible || this.sparks.length === 0) return;
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.age += dt;
      if (s.age >= s.life) {
        s.gfx.destroy();
        this.sparks.splice(i, 1);
        continue;
      }
      s.vy += s.g * dt;
      s.gfx.x += s.vx * dt;
      s.gfx.y += s.vy * dt;
      s.gfx.alpha = 1 - s.age / s.life;
    }
  }

  cancel(): void {
    this.alive = false;
    this.active = false;
    if (this.idleRaf) {
      cancelAnimationFrame(this.idleRaf);
      this.idleRaf = 0;
    }
    this.clearAll();
    this.visible = false;
  }

  private clearAll(): void {
    this.contentLayer.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.sparks.forEach((s) => s.gfx.destroy());
    this.sparks = [];
    this.sparkLayer.removeChildren().forEach((c) => c.destroy({ children: true }));
  }

  private spawnParticles(x: number, y: number, color: number, count: number, ashMode = false): void {
    for (let i = 0; i < count; i++) {
      const g = new Graphics();
      const sz = 3 + Math.random() * 4;
      g.rect(-sz * 0.5, -sz * 0.5, sz, sz).fill({ color });
      g.position.set(
        x + (Math.random() - 0.5) * (ashMode ? 110 : 18),
        y + (Math.random() - 0.5) * (ashMode ? 150 : 18),
      );
      this.sparkLayer.addChild(g);
      if (ashMode) {
        this.sparks.push({
          gfx: g,
          vx: (Math.random() - 0.5) * 68,
          vy: -45 - Math.random() * 90,
          g: -16,
          age: 0,
          life: 0.72 + Math.random() * 0.6,
        });
      } else {
        const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.35;
        const spd = 110 + Math.random() * 235;
        this.sparks.push({
          gfx: g,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 50,
          g: 280,
          age: 0,
          life: 0.45 + Math.random() * 0.35,
        });
      }
    }
  }

  /** 构建顶部极简标题 + 折叠感叹号规则浮层（无大框、无重复废话） */
  private buildMinimalHeader(
    parent: Container,
    charmId: number,
    spec: AscendRitualSpec,
  ): { helpPopup: Container } {
    const cx = STAGE_W * 0.5;
    const def = CHARMS[charmId];
    const targetVis = charmVisualTheme(def.tier, true);

    const title = makeText(
      `「${def.name}」  ${GRADES[def.tier]} → ${PSEUDO_GRADES[def.tier]}`,
      26,
      targetVis.title,
      { bold: true, stroke: 0x090f15 },
    );
    title.anchor.set(0.5);
    title.position.set(cx - 16, 74);
    parent.addChild(title);

    // 紧贴标题右侧的精巧「!」感叹号按钮（点击展开/收起完整规则）
    const infoBtn = new Container();
    infoBtn.position.set(cx - 16 + title.width * 0.5 + 28, 74);
    infoBtn.eventMode = 'static';
    infoBtn.cursor = 'pointer';
    const ibBg = new Graphics();
    ibBg.circle(0, 0, 14).fill({ color: 0x1b2731, alpha: 0.92 });
    ibBg.circle(0, 0, 14).stroke({ color: 0x7e99a8, width: 1.5 });
    const ibTxt = makeText('!', 16, 0xffe494, { bold: true });
    ibTxt.anchor.set(0.5);
    infoBtn.addChild(ibBg, ibTxt);
    parent.addChild(infoBtn);

    // 可折叠规则浮层（默认收起，仅点感叹号时展开）
    const helpPopup = new Container();
    helpPopup.visible = false;
    const pw = 520;
    const ph = 132;
    const px = cx - pw * 0.5;
    const py = 104;
    const pg = new Graphics();
    drawStonePanel(pg, px, py, pw, ph, { fill: 0x101922, border: 0x5c7585, rivets: false, alpha: 0.96 });
    const luckInfo = spec.luckBonusRolls > 0
      ? `摇骰机会：基础 ${spec.baseRolls} 次 + 气运加赠 1 次 = 共 ${spec.totalRolls} 次`
      : `摇骰机会：共 ${spec.baseRolls} 次（气运 ≥ 1 额外加赠 1 次）`;
    const pTxt = makeText(
      `• 投入 ${spec.diceCount} 颗纯净五行灵骰，凑齐 3 颗【${spec.targetEl}】即升阶成功。\n` +
      `• 仅判定五行属性，不计点数；已出【${spec.targetEl}】自动锁定，其余重摇。\n` +
      `• ${luckInfo}（失败不退点）。`,
      14.5,
      PALETTE.textCream,
      { wordWrapWidth: pw - 34 },
    );
    pTxt.position.set(px + 17, py + 18);
    helpPopup.addChild(pg, pTxt);
    helpPopup.eventMode = 'static';
    helpPopup.cursor = 'pointer';
    helpPopup.on('pointerup', () => {
      helpPopup.visible = false;
    });

    infoBtn.on('pointerup', () => {
      soundEngine.tick(1);
      helpPopup.visible = !helpPopup.visible;
    });

    return { helpPopup };
  }

  /** 构建 3 格纯素色五行锁槽（空槽仅灰润五行色块 + 单字，绝无点数骰） */
  private buildElementSlots(
    parent: Container,
    targetEl: ElementType,
    y: number,
  ): { centers: Array<{ x: number; y: number }>; containers: Container[] } {
    const cx = STAGE_W * 0.5;
    const muted = MUTED_ELEM_BG[targetEl];
    const gap = 98;
    const centers: Array<{ x: number; y: number }> = [];
    const containers: Container[] = [];

    for (let i = 0; i < 3; i++) {
      const sx = cx + (i - 1) * gap;
      centers.push({ x: sx, y });
      const sc = new Container();
      sc.position.set(sx, y);

      // 无生硬外框，仅柔和圆角灰润五行色块 + 单字
      const bg = new Graphics();
      bg.roundRect(-36, -36, 72, 72, 8).fill({ color: muted.fill, alpha: 0.86 });
      sc.addChild(bg);

      const ch = makeText(targetEl, 28, muted.txt, { bold: true });
      ch.anchor.set(0.5);
      sc.addChild(ch);

      parent.addChild(sc);
      containers.push(sc);
    }
    return { centers, containers };
  }

  /** 锁定槽填充一颗命中的目标五行骰 */
  private fillLockedSlot(sc: Container, die: Die): void {
    const wrap = new Container();
    const halo = new Graphics();
    halo.roundRect(-38, -38, 76, 76, 8).stroke({ color: 0xffd766, width: 2.5, alpha: 0.92 });
    const sp = new Sprite(this.textures.dice[dieKey(die.el, die.n)]);
    sp.anchor.set(0.5);
    sp.scale.set(2.65);
    sp.position.set(0, -4);
    const badge = this.makeElemBadge(die.el, 70);
    wrap.addChild(halo, sp, badge);
    sc.addChild(wrap);
  }

  /** 启动正式互动摇骰升阶仪式 */
  async run(
    offerIdx: number,
    charmId: number,
    spec: AscendRitualSpec,
    cb: CharmAscendRitualCallbacks,
  ): Promise<void> {
    if (this.active) return;
    this.active = true;
    this.alive = true;
    this.visible = true;
    this.clearAll();

    const cx = STAGE_W * 0.5;
    const elCol = ELEM_COLORS[spec.targetEl];

    // 1. 全屏透明半黑底幕（透出后方黑市，阻断误触）
    const dim = new Graphics();
    dim.rect(0, 0, STAGE_W, STAGE_H).fill({ color: 0x050911, alpha: 0.80 });
    dim.eventMode = 'static';
    this.contentLayer.addChild(dim);

    const diceStage = new Container();
    this.contentLayer.addChild(diceStage);

    // 顶部极简标题 + 折叠感叹号
    const { helpPopup } = this.buildMinimalHeader(diceStage, charmId, spec);

    // 3 格纯素色五行锁定槽（无框、无点数）
    const slotY = 162;
    const { centers: slotCenters, containers: slotContainers } = this.buildElementSlots(diceStage, spec.targetEl, slotY);

    // 气运加赠专属浮动金字（无方框，仅在进入气运额外那一次摇骰时浮现）
    const luckBanner = makeText('✦ 气运加赠 · 额外天命重摇一次 ✦', 20, 0xffe478, { bold: true, stroke: 0x3b1f05 });
    luckBanner.anchor.set(0.5);
    luckBanner.position.set(cx, 236);
    luckBanner.visible = false;
    diceStage.addChild(luckBanner);

    // 摇骰落点层 + 居中静止骰盅（无外圈光环、不呼吸）
    const altarCy = 446;
    const rollLayer = new Container();
    diceStage.addChild(rollLayer);

    const cupRestX = cx;
    const cupRestY = altarCy + 34;
    const cup = new Sprite(this.textures.cup);
    cup.anchor.set(0.5, 0.65);
    const baseSx = 344 / (this.textures.cup.width || 344);
    const baseSy = 338 / (this.textures.cup.height || 338);
    cup.scale.set(baseSx, baseSy);
    cup.position.set(cupRestX, cupRestY);
    cup.eventMode = 'static';
    cup.cursor = 'pointer';
    diceStage.addChild(cup);

    // 中央结算文字层（无冗余大框，简洁通透）
    const plaqueLayer = new Container();
    diceStage.addChild(plaqueLayer);

    // 底部按钮 + 旁侧次数容器
    const actionArea = new Container();
    actionArea.position.set(cx, 668);
    diceStage.addChild(actionArea);

    // 规则浮层置顶，不被骰盅或锁槽挡住
    diceStage.addChild(helpPopup);

    let lockedCount = 0;
    let succeeded = false;

    const waitCupClick = (rollIdx: number, isLuckRoll: boolean): Promise<void> =>
      new Promise((resolve) => {
        if (!this.alive) { resolve(); return; }
        actionArea.removeChildren().forEach((c) => c.destroy({ children: true }));
        const remDice = Math.max(1, spec.diceCount - lockedCount);
        const rollsRemaining = spec.totalRolls - rollIdx + 1;
        const btnLabel = isLuckRoll
          ? `气运重摇（${remDice} 颗）`
          : rollIdx === 1
            ? `摇骰（${remDice} 颗）`
            : `继续重摇（${remDice} 颗）`;

        const btnW = 240;
        const btnH = 52;
        const btn = createButton({
          w: btnW,
          h: btnH,
          label: btnLabel,
          gold: true,
          fontSize: 18.5,
          onClick: () => trigger(),
        });
        btn.position.set(-btnW * 0.5, -btnH * 0.5);
        actionArea.addChild(btn);

        // 按钮自身柔和微亮流光层（只让按钮微微发亮，骰盅完全静止）
        const btnGlow = new Graphics();
        btnGlow.roundRect(-btnW * 0.5, -btnH * 0.5, btnW, btnH, 4).fill({ color: 0xfff8cc, alpha: 0.22 });
        btnGlow.eventMode = 'none';
        actionArea.addChild(btnGlow);

        // 按钮右侧清晰标注剩余次数（含气运加赠说明）
        const countStr = isLuckRoll
          ? '气运加赠 · 剩余 1 次'
          : spec.luckBonusRolls > 0 && rollsRemaining > 1
            ? `剩余 ${rollsRemaining} 次（含气运+1）`
            : `剩余 ${rollsRemaining} 次`;
        const countTxt = makeText(countStr, 17, isLuckRoll ? 0xffe478 : 0xdbe6ec, {
          bold: true,
          stroke: 0x090f15,
        });
        countTxt.anchor.set(0, 0.5);
        countTxt.position.set(btnW * 0.5 + 18, 0);
        actionArea.addChild(countTxt);

        let done = false;
        let glowT = 0;
        const glowStep = () => {
          if (done || !this.alive) return;
          glowT += 0.045;
          btnGlow.alpha = 0.08 + (Math.sin(glowT) * 0.5 + 0.5) * 0.26;
          this.idleRaf = requestAnimationFrame(glowStep);
        };
        this.idleRaf = requestAnimationFrame(glowStep);

        const trigger = () => {
          if (done) return;
          done = true;
          helpPopup.visible = false;
          if (this.idleRaf) {
            cancelAnimationFrame(this.idleRaf);
            this.idleRaf = 0;
          }
          cup.off('pointerup', trigger);
          cup.eventMode = 'none';
          actionArea.removeChildren().forEach((c) => c.destroy({ children: true }));
          resolve();
        };
        cup.eventMode = 'static';
        cup.cursor = 'pointer';
        cup.on('pointerup', trigger);
      });

    // ===================== 主摇骰循环（自动留目标骰重摇） =====================
    for (let rollIdx = 1; rollIdx <= spec.totalRolls; rollIdx++) {
      if (!this.alive) return;
      const isLuckRoll = rollIdx > spec.baseRolls;

      cup.visible = true;
      cup.alpha = 1;
      cup.rotation = 0;
      cup.scale.set(baseSx, baseSy);
      await animateMs(rollIdx === 1 ? 240 : 280, (q) => {
        const pe = easeOutQuad(q);
        cup.position.set(cupRestX + 64 * (1 - pe), cupRestY - 200 * (1 - pe));
        cup.rotation = ((13 * (1 - pe)) * Math.PI) / 180;
        cup.alpha = Math.min(1, q / 0.35);
      });
      cup.position.set(cupRestX, cupRestY);
      cup.rotation = 0;

      if (isLuckRoll) {
        luckBanner.visible = true;
        soundEngine.tick(4, true);
        this.spawnParticles(cx, 236, 0xffe066, 16);
        await animateMs(240, (q) => {
          const sc = q < 0.45 ? lerp(0.75, 1.1, q / 0.45) : lerp(1.1, 1.0, (q - 0.45) / 0.55);
          luckBanner.scale.set(sc);
        });
      }

      await waitCupClick(rollIdx, isLuckRoll);
      if (!this.alive) return;

      // 1. 剧烈摇盅（1:1 对战区 8 次摆动 + clatter 空腔哗啦声）
      const swings = 8;
      soundEngine.clatter();
      await animateMs(580, (q) => {
        const pos = q * (swings + 1);
        const seg = Math.min(swings, Math.floor(pos));
        const frac = easeInOutQuad(pos - seg);
        const kf = (idx: number) => {
          if (idx <= 0 || idx > swings) return { x: 0, y: 0, rot: 0, sc: 1 };
          const i = idx - 1;
          const sgn = i % 2 ? -1 : 1;
          const k = Math.sin(((i + 1) / (swings + 1)) * Math.PI) * 0.52 + 0.48;
          return { x: sgn * 28 * k, y: -6 + Math.sin(i * 2.12) * 11 * k, rot: sgn * k * 9.5, sc: 1.02 };
        };
        const a = kf(seg);
        const b = kf(seg + 1);
        cup.position.set(cupRestX + lerp(a.x, b.x, frac), cupRestY + lerp(a.y, b.y, frac));
        cup.rotation = (lerp(a.rot, b.rot, frac) * Math.PI) / 180;
        const sc = lerp(a.sc, b.sc, frac);
        cup.scale.set(baseSx * sc, baseSy * sc);
      });

      // 2. 投掷本轮剩余杂骰
      const prevLocked = lockedCount;
      const step = this.engine.rollCharmAscendDice(spec, lockedCount, rollIdx);
      const pts = scatterPositions(step.dice.length, 134);
      const dieSize = 88;
      rollLayer.removeChildren().forEach((c) => c.destroy({ children: true }));

      const bodies: RitualTumbleDie[] = step.dice.map((d, idx) => {
        const matched = step.matchedIndices.includes(idx);
        const p = pts[idx];
        const scatterX = cx + p.x;
        const scatterY = altarCy + p.y;
        const node = new Container();

        const luckHalo = new Graphics();
        luckHalo.rect(-dieSize * 0.48, -dieSize * 0.48, dieSize * 0.96, dieSize * 0.96).stroke({ color: 0xfff8c4, width: 3 });
        luckHalo.rect(-dieSize * 0.53, -dieSize * 0.53, dieSize * 1.06, dieSize * 1.06).stroke({ color: 0xffbe3b, width: 4 });
        luckHalo.visible = false;
        node.addChild(luckHalo);

        const sh = new Graphics();
        sh.rect(-dieSize * 0.4, -dieSize * 0.35, dieSize * 0.8, dieSize * 0.8).fill({ color: 0x061018, alpha: 0.55 });
        node.addChild(sh);

        const resin = new Sprite(this.textures.dice[dieKey(d.el, d.n)]);
        resin.anchor.set(0.5);
        const sc = (dieSize * 0.88) / Math.max(resin.texture.width || 15, resin.texture.height || 16);
        resin.scale.set(sc);
        resin.position.set(0, -dieSize * 0.04);
        node.addChild(resin);

        const shine = new Sprite(this.textures.lights[d.n]);
        shine.anchor.set(0.5);
        shine.scale.set(sc);
        shine.position.set(0, -dieSize * 0.04);
        shine.alpha = 0;
        node.addChild(shine);

        const badge = this.makeElemBadge(d.el, dieSize);
        badge.visible = false;
        node.addChild(badge);

        node.position.set(scatterX, scatterY);
        node.scale.set(0.8);
        rollLayer.addChild(node);

        return {
          die: d,
          matched,
          node,
          resin,
          shine,
          luckHalo,
          badge,
          p,
          scatterX,
          scatterY,
          angle: Math.random() * 88 - 44,
          spin: (Math.random() > 0.5 ? 1 : -1) * (38 + Math.random() * 90),
          start: Math.random() * 0.14,
          phase: Math.random() * Math.PI * 2,
          curFrame: -1,
          bounces: 0,
        };
      });

      // 3. 揭盅飞离 + 骰子 6 帧滚动 3 次物理弹跳 + 3 级青石落骰声
      soundEngine.sound(300, 0.11, 0.036, 0.3);
      const liftPromise = animateMs(400, (q) => {
        const e = easeInQuad(q);
        if (q <= 0.22) {
          const p = q / 0.22;
          cup.position.set(cupRestX - 5 * p, cupRestY - 24 * p);
          cup.rotation = ((-5 * p) * Math.PI) / 180;
          cup.scale.set(baseSx * lerp(1, 1.04, p), baseSy * lerp(1, 1.04, p));
        } else if (q <= 0.68) {
          const p = (q - 0.22) / 0.46;
          cup.position.set(cupRestX + lerp(-5, 48, p), cupRestY + lerp(-24, -225, p));
          cup.rotation = (lerp(-5, 14, p) * Math.PI) / 180;
          cup.scale.set(baseSx * lerp(1.04, 1.13, p), baseSy * lerp(1.04, 1.13, p));
        } else {
          const p = (q - 0.68) / 0.32;
          cup.position.set(cupRestX + lerp(48, 128, e), cupRestY + lerp(-225, -410, e));
          cup.rotation = (lerp(14, 24, p) * Math.PI) / 180;
          cup.alpha = 1 - p;
        }
      });

      const tumblePromise = animateMs(740, (t) => {
        for (const a of bodies) {
          const u = clamp01((t - 0.14 - a.start) / 0.68);
          const q = 1 - u;
          const h = Math.abs(Math.sin(u * Math.PI * 2.95)) * q * q * 45;
          const X = a.scatterX - a.p.x * 0.48 * q * q + Math.sin(a.phase) * 16 * q;
          const Y = a.scatterY - a.p.y * 0.48 * q * q + Math.cos(a.phase) * 16 * q - h;
          const f = Math.round(6 * q * q);
          if (a.curFrame !== f) {
            const frames = this.textures.diceSpin[dieKey(a.die.el, a.die.n)];
            if (frames?.[f]) a.resin.texture = frames[f];
            a.curFrame = f;
          }
          a.node.position.set(X, Y);
          a.node.rotation = ((a.angle + a.spin * q * q) * Math.PI) / 180;
          a.node.scale.set(0.84 + h * 0.003 + (f ? 0.30 : 0));

          if (a.bounces === 0 && u >= 0.33) { a.bounces = 1; soundEngine.dieLandSfx(0); }
          else if (a.bounces === 1 && u >= 0.67) { a.bounces = 2; soundEngine.dieLandSfx(1); }
          else if (a.bounces === 2 && u >= 0.97) { a.bounces = 3; soundEngine.dieLandSfx(2); }
        }
      });

      await Promise.all([liftPromise, tumblePromise]);
      cup.visible = false;
      for (const a of bodies) {
        a.resin.texture = this.textures.dice[dieKey(a.die.el, a.die.n)];
        a.node.rotation = 0;
        a.node.scale.set(0.92);
        a.badge.visible = true;
      }

      // 4. 结算演出（1:1 复刻对战区 payLuck：命中骰逐颗亮金边弹跳 + 金星 + 递增脆音，杂骰压暗）
      const hits = bodies.filter((b) => b.matched);
      const misses = bodies.filter((b) => !b.matched);
      misses.forEach((b) => { b.node.alpha = 0.38; });

      lockedCount = step.newLockedCount;
      const shownLocked = Math.min(spec.targetCount, lockedCount);

      plaqueLayer.removeChildren().forEach((c) => c.destroy({ children: true }));
      const pTextStr = step.succeeded
        ? `✦ 五行圆满 · 凑齐 ${spec.targetCount} 颗【${spec.targetEl}】✦`
        : hits.length > 0
          ? `命中 ${hits.length} 颗【${spec.targetEl}】  (${shownLocked} / ${spec.targetCount})`
          : step.rollsLeft > 0
            ? `未中【${spec.targetEl}】  (${shownLocked} / ${spec.targetCount})`
            : `差 ${spec.targetCount - shownLocked} 颗【${spec.targetEl}】`;
      const pTxt = makeText(pTextStr, 22, hits.length > 0 ? 0xffe478 : 0xb5c2cb, {
        bold: true,
        stroke: 0x090f15,
      });
      pTxt.anchor.set(0.5);
      pTxt.position.set(cx, 668);
      plaqueLayer.addChild(pTxt);

      void animateMs(200, (q) => {
        const sc = q < 0.4 ? lerp(0.82, 1.12, q / 0.4) : lerp(1.12, 1.0, (q - 0.4) / 0.6);
        pTxt.scale.set(sc);
      });

      if (hits.length > 0) {
        for (let i = 0; i < hits.length; i++) {
          const h = hits[i];
          h.luckHalo.visible = true;
          h.shine.alpha = 1;
          const baseY = h.node.y;
          void animateMs(260, (q) => {
            const peak = Math.sin(q * Math.PI);
            h.node.y = baseY - peak * 12;
            h.node.scale.set(0.92 + peak * 0.22);
          });
          this.spawnParticles(h.node.x, h.node.y, 0xffd966, 12);
          soundEngine.tick(prevLocked + i + 1, true);
          await delay(115);
        }
        await delay(210);

        const flyTargets = hits.map((h, i) => {
          const slotIdx = prevLocked + i;
          const dst = slotIdx < slotCenters.length ? slotCenters[slotIdx] : { x: h.node.x, y: h.node.y };
          return { h, slotIdx, sx: h.node.x, sy: h.node.y, ex: dst.x, ey: dst.y };
        });
        await animateMs(380, (q) => {
          const e = easeInOutQuad(q);
          for (const ft of flyTargets) {
            if (ft.slotIdx >= slotCenters.length) continue;
            ft.h.node.position.set(
              lerp(ft.sx, ft.ex, e),
              lerp(ft.sy, ft.ey, e) - Math.sin(Math.PI * q) * 34,
            );
            ft.h.node.scale.set(lerp(0.92, 0.85, e));
          }
        });
        for (const ft of flyTargets) {
          if (ft.slotIdx < slotCenters.length) {
            this.fillLockedSlot(slotContainers[ft.slotIdx], ft.h.die);
            ft.h.node.visible = false;
            this.spawnParticles(ft.ex, ft.ey, elCol.gem, 10);
          }
        }
      } else {
        soundEngine.sound(185, 0.16, 0.045, 0.35);
        await delay(520);
      }

      if (step.succeeded) {
        succeeded = true;
        await delay(440);
        break;
      }

      if (step.rollsLeft <= 0) {
        await delay(500);
        break;
      }

      await animateMs(220, (q) => {
        for (const m of misses) m.node.alpha = 0.38 * (1 - q);
        pTxt.alpha = 1 - q;
      });
      rollLayer.removeChildren().forEach((c) => c.destroy({ children: true }));
      plaqueLayer.removeChildren().forEach((c) => c.destroy({ children: true }));
    }

    if (!this.alive) return;

    const finalRes = this.engine.finishCharmAscendRitual(offerIdx, charmId, succeeded);

    await animateMs(260, (q) => {
      diceStage.alpha = 1 - q;
    });
    diceStage.visible = false;

    await this.playCharmEvolutionStage(charmId, succeeded, () => {
      this.cancel();
      cb.onComplete(finalRes);
    });
  }

  /**
   * 符箓本体升阶变色蜕变动画（无多余外框、无实心圆圈）：
   * - 成功：纯像素符箓本体自底至顶染上伪阶流光 + 星芒爆闪 + 旁侧「升阶成功！」+ 金钟和弦音效
   * - 失败：符箓本体染色至 58% 处骤停震颤 + 裂纹闪光 + 彻底褪色变灰下沉 + 灰烟飘散 + 旁侧「升阶失败」+ 熄火碎裂音效
   */
  private async playCharmEvolutionStage(
    charmId: number,
    succeeded: boolean,
    onDone: () => void,
    instantPreview = false,
  ): Promise<void> {
    const def = CHARMS[charmId];
    const baseVis = charmVisualTheme(def.tier, false);
    const nextVis = charmVisualTheme(def.tier, true);

    const stage = new Container();
    this.contentLayer.addChild(stage);

    const scrollCx = STAGE_W * 0.5 - 160;
    const scrollCy = STAGE_H * 0.5 - 22;

    const scrollRoot = new Container();
    scrollRoot.position.set(scrollCx, scrollCy);
    stage.addChild(scrollRoot);

    // 底层：原品符箓像素卷轴本体（放大展示，干净利落不套卡片方框）
    const baseArt = new Sprite(this.textures.charms[charmId]);
    baseArt.anchor.set(0.5);
    const artScale = fitSprite(baseArt, 162, 268);
    const artW = baseArt.width || 152;
    const artH = baseArt.height || 268;

    // 升阶成功后显现的贴身伪阶底色背板（与对应伪阶卡面底色 1:1 统一：伪紫/伪金/伪神红）
    const fw = artW + 24;
    const fh = artH + 24;
    const upgradeBg = new Graphics();
    upgradeBg.roundRect(-fw * 0.5, -fh * 0.5, fw, fh, 6).fill({ color: nextVis.fill, alpha: 0.94 });
    upgradeBg.ellipse(0, 0, fw * 0.42, fh * 0.42).fill({ color: nextVis.border, alpha: 0.22 });
    upgradeBg.alpha = 0;
    scrollRoot.addChild(upgradeBg);

    scrollRoot.addChild(baseArt);
    if (def.tier === 2) {
      attachImmortalSheen(scrollRoot, baseArt, { pseudoGod: succeeded, intensity: 1.08 });
    }

    // 顶层：伪阶染色变色符箓（用源贴图着色叠加 + 自底向上遮罩扫描！）
    const nextArtWrap = new Container();
    const nextArt = new Sprite(this.textures.charms[charmId]);
    nextArt.anchor.set(0.5);
    nextArt.scale.set(artScale);
    const nextTint = new Sprite(this.textures.charms[charmId]);
    nextTint.anchor.set(0.5);
    nextTint.scale.set(artScale);
    nextTint.tint = nextVis.border;
    nextTint.alpha = 0.52;
    nextTint.blendMode = 'add';
    nextArtWrap.addChild(nextArt, nextTint);

    const sweepMask = new Graphics();
    nextArtWrap.mask = sweepMask;
    scrollRoot.addChild(nextArtWrap, sweepMask);

    // 紧贴扫光上缘的细亮灵光束
    const scanLine = new Graphics();
    scrollRoot.addChild(scanLine);

    // 升阶成功后显现的贴身伪阶品阶边框（紧贴符箓卷轴本身 + 四角金饰）
    const upgradeFrame = new Graphics();
    upgradeFrame.roundRect(-fw * 0.5, -fh * 0.5, fw, fh, 6).stroke({ color: nextVis.border, width: 3.5, alpha: 0.96 });
    upgradeFrame.roundRect(-fw * 0.5 - 4, -fh * 0.5 - 4, fw + 8, fh + 8, 8).stroke({ color: nextVis.border, width: 1.5, alpha: 0.38 });
    if (def.tier === 2) {
      upgradeFrame.roundRect(-fw * 0.5 + 5, -fh * 0.5 + 5, fw - 10, fh - 10, 4).stroke({ color: 0xffe280, width: 1.5, alpha: 0.72 });
    }
    // 四角精巧像素角饰
    const cLen = 12;
    for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const cx0 = sx * (fw * 0.5);
      const cy0 = sy * (fh * 0.5);
      upgradeFrame.moveTo(cx0, cy0 - sy * cLen).lineTo(cx0, cy0).lineTo(cx0 - sx * cLen, cy0)
        .stroke({ color: 0xfff3c4, width: 2.5, alpha: 0.92 });
    }
    upgradeFrame.alpha = 0;
    scrollRoot.addChild(upgradeFrame);

    // 符箓下方极简品阶与符名（无外框）
    const nameTxt = makeText(def.name, 26, baseVis.title, { bold: true, stroke: 0x090f15 });
    nameTxt.anchor.set(0.5);
    nameTxt.position.set(0, artH * 0.5 + 36);
    const gradeTxt = makeText(GRADES[def.tier], 16, 0xb6c5ce, { bold: true, stroke: 0x090f15 });
    gradeTxt.anchor.set(0.5);
    gradeTxt.position.set(0, artH * 0.5 + 66);
    scrollRoot.addChild(nameTxt, gradeTxt);

    // 右侧极简文字结果区（不套大框、不加无意义方章外框）
    const rightX = scrollCx + artW * 0.5 + 74;
    const resultPanel = new Container();
    resultPanel.position.set(rightX, scrollCy - 114);
    resultPanel.alpha = 0;
    stage.addChild(resultPanel);

    const drawSweep = (progress: number, alpha = 1) => {
      sweepMask.clear();
      scanLine.clear();
      if (progress <= 0.005 || alpha <= 0.01) return;
      const h = artH * clamp01(progress);
      const topY = artH * 0.5 - h;
      sweepMask.rect(-artW * 0.5 - 8, topY, artW + 16, h + 8).fill({ color: 0xffffff });
      nextArtWrap.alpha = alpha;

      if (progress < 0.995) {
        scanLine.rect(-artW * 0.52, topY - 3, artW * 1.04, 6).fill({ color: nextVis.border, alpha: 0.72 * alpha });
        scanLine.rect(-artW * 0.48, topY - 1, artW * 0.96, 2).fill({ color: 0xffffff, alpha: 0.95 * alpha });
      }
    };

    let confirming = false;
    const handleConfirm = async () => {
      if (confirming) return;
      confirming = true;

      // 找到左侧黑市对应已装符箓槽的精确落点坐标（与 modals.ts buildDualColumnShop 1:1 对齐）
      const slotIdx = Math.max(0, this.engine.run.charms.indexOf(charmId));
      const dstX = 108;
      const dstY = 389 + slotIdx * 74;

      const dimLayer = this.contentLayer.children[0];
      const startX = scrollRoot.x;
      const startY = scrollRoot.y;
      const startSc = scrollRoot.scale.x;
      const endSc = 58 / Math.max(1, artH); // 精确缩小到黑市左侧槽位图标尺寸

      soundEngine.tick(2, succeeded);

      // 1. 淡出右侧文案与符名、渐退半黑幕，同时符箓沿优美弧线飞回左侧对应符箓槽！
      let trailStep = 0;
      await animateMs(460, (q) => {
        const e = easeInOutQuad(q);
        const fade = clamp01(1 - q * 2.4);
        resultPanel.alpha = fade;
        nameTxt.alpha = fade;
        gradeTxt.alpha = fade;
        if (dimLayer) dimLayer.alpha = 1 - e;

        const curX = lerp(startX, dstX, e);
        const curY = lerp(startY, dstY, e) - Math.sin(Math.PI * q) * 86;
        scrollRoot.position.set(curX, curY);
        scrollRoot.scale.set(lerp(startSc, endSc, e));
        scrollRoot.rotation = Math.sin(Math.PI * q) * -0.14;
        if (succeeded && q * 12 > trailStep) {
          trailStep++;
          this.spawnParticles(curX, curY, nextVis.border, 2);
        }
      });

      // 2. 落槽闪星提示 + 清脆归位音效
      if (succeeded) {
        soundEngine.tick(5, true);
        this.spawnParticles(dstX, dstY, nextVis.border, 16);
        this.spawnParticles(dstX, dstY, 0xfff4bd, 10);
      } else {
        soundEngine.tick(1, false);
      }
      await delay(110);
      onDone();
    };

    const buildRightResult = () => {
      resultPanel.removeChildren().forEach((c) => c.destroy({ children: true }));

      const stampTitle = makeText(
        succeeded ? '升阶成功！' : '升阶失败',
        46,
        succeeded ? 0xffe478 : 0xbcc6cf,
        {
          bold: true,
          stroke: succeeded ? 0x3b1a04 : 0x14171c,
        },
      );
      stampTitle.position.set(0, 0);
      resultPanel.addChild(stampTitle);

      const subStr = succeeded
        ? `${GRADES[def.tier]}  ➜  ${PSEUDO_GRADES[def.tier]}`
        : `维持原品 · ${GRADES[def.tier]}`;
      const subBadge = makeText(subStr, 20, succeeded ? nextVis.title : 0x9aa4ad, {
        bold: true,
        stroke: 0x090f15,
      });
      subBadge.position.set(0, 66);
      resultPanel.addChild(subBadge);

      // 无边框清爽效果文字，直接排在半黑幕上
      const descStr = succeeded
        ? charmDisplayDesc(charmId, true)
        : `灵光中途熄火，未能突破。\n${def.desc}`;
      const descTxt = makeText(descStr, 17.5, succeeded ? PALETTE.textCream : 0x9da7b0, {
        wordWrapWidth: 440,
        stroke: 0x090f15,
      });
      descTxt.position.set(0, 110);
      resultPanel.addChild(descTxt);

      const doneBtn = createButton({
        w: 196,
        h: 48,
        label: '确认',
        gold: succeeded,
        accent: succeeded ? undefined : 0x5c6873,
        fontSize: 18,
        onClick: () => { void handleConfirm(); },
      });
      doneBtn.position.set(0, 198);
      resultPanel.addChild(doneBtn);
    };

    if (instantPreview) {
      if (succeeded) {
        drawSweep(1, 1);
        upgradeBg.alpha = 1;
        upgradeFrame.alpha = 1;
        nameTxt.style.fill = nextVis.title;
        gradeTxt.text = PSEUDO_GRADES[def.tier];
        gradeTxt.style.fill = nextVis.title;
      } else {
        drawSweep(0, 0);
        const gray = new ColorMatrixFilter();
        gray.desaturate();
        gray.brightness(0.76, true);
        scrollRoot.filters = [gray];
        scrollRoot.y = scrollCy + 10;
      }
      buildRightResult();
      resultPanel.alpha = 1;
      return;
    }

    // 符箓本体浮入
    scrollRoot.scale.set(0.78);
    scrollRoot.alpha = 0;
    await animateMs(240, (q) => {
      const pe = easeOutQuad(q);
      scrollRoot.alpha = pe;
      scrollRoot.scale.set(lerp(0.78, 1.0, pe));
    });

    if (succeeded) {
      soundEngine.ascendChargeSfx(0.86);
      let sparkStep = 0;
      await animateMs(860, (q) => {
        const p = easeInOutQuad(q);
        drawSweep(p, 1);
        if (q * 14 > sparkStep) {
          sparkStep++;
          this.spawnParticles(scrollCx + (Math.random() - 0.5) * artW * 0.8, scrollCy + artH * 0.5 - artH * p, nextVis.border, 3);
        }
      });

      soundEngine.ascendSuccessSfx();
      nameTxt.style.fill = nextVis.title;
      gradeTxt.text = PSEUDO_GRADES[def.tier];
      gradeTxt.style.fill = nextVis.title;
      this.spawnParticles(scrollCx, scrollCy, nextVis.border, 28);
      this.spawnParticles(scrollCx, scrollCy, 0xfff7cc, 18);
      buildRightResult();

      await animateMs(400, (q) => {
        const sc = q < 0.32 ? lerp(1.0, 1.15, q / 0.32) : lerp(1.15, 1.0, (q - 0.32) / 0.68);
        scrollRoot.scale.set(sc);
        upgradeBg.alpha = clamp01(q * 2.6);
        upgradeFrame.alpha = clamp01(q * 2.6);
        nextTint.alpha = q < 0.25 ? lerp(0.52, 0.95, q / 0.25) : lerp(0.95, 0.42, (q - 0.25) / 0.75);
        resultPanel.alpha = clamp01(q * 2.2);
        resultPanel.x = rightX + (1 - easeOutQuad(clamp01(q * 1.6))) * 30;
      });
      upgradeBg.alpha = 1;
      upgradeFrame.alpha = 1;
      resultPanel.alpha = 1;
      resultPanel.x = rightX;
    } else {
      // 失败分支：先沿符箓本体染色到 58% → 骤停抖动熄火 → 彻底去色变灰下坠（无折线裂纹）
      soundEngine.ascendChargeSfx(0.60);
      let sparkStep = 0;
      await animateMs(640, (q) => {
        const p = easeOutQuad(q) * 0.58;
        drawSweep(p, 1);
        if (q * 8 > sparkStep) {
          sparkStep++;
          this.spawnParticles(scrollCx + (Math.random() - 0.5) * artW * 0.75, scrollCy + artH * 0.5 - artH * p, nextVis.border, 2);
        }
      });

      soundEngine.ascendFailSfx();
      await animateMs(230, (q) => {
        const shake = Math.sin(q * Math.PI * 10) * (1 - q) * 11;
        scrollRoot.x = scrollCx + shake;
        drawSweep(0.58, q % 0.14 < 0.07 ? 0.95 : 0.35);
      });
      scrollRoot.x = scrollCx;

      // 关键修复：brightness 使用 multiply=true，确保完整保留去色变灰效果！
      const grayFilter = new ColorMatrixFilter();
      scrollRoot.filters = [grayFilter];
      this.spawnParticles(scrollCx, scrollCy, 0x8e98a1, 24, true);
      buildRightResult();

      await animateMs(460, (q) => {
        const pe = easeOutQuad(q);
        drawSweep(0.58 * (1 - pe), 1 - pe);
        grayFilter.reset();
        grayFilter.saturate(-pe, false);
        grayFilter.brightness(1 - pe * 0.24, true);
        scrollRoot.y = scrollCy + pe * 12;
        resultPanel.alpha = clamp01(q * 2.0);
        resultPanel.x = rightX + (1 - easeOutQuad(clamp01(q * 1.5))) * 28;
      });
      scanLine.clear();
      sweepMask.clear();
      resultPanel.alpha = 1;
      resultPanel.x = rightX;
    }
  }

  /** QA 静态定格预览（cup / luck_cup / evo_ok / evo_fail） */
  showQaPreview(
    mode: 'cup' | 'luck_cup' | 'evo_ok' | 'evo_fail',
    charmId: number,
    spec: AscendRitualSpec,
  ): void {
    this.cancel();
    this.active = true;
    this.alive = true;
    this.visible = true;

    const dim = new Graphics();
    dim.rect(0, 0, STAGE_W, STAGE_H).fill({ color: 0x050911, alpha: 0.80 });
    dim.eventMode = 'static';
    this.contentLayer.addChild(dim);

    if (mode === 'evo_ok' || mode === 'evo_fail') {
      void this.playCharmEvolutionStage(charmId, mode === 'evo_ok', () => this.cancel(), true);
      return;
    }

    const cx = STAGE_W * 0.5;
    const isLuck = mode === 'luck_cup';
    const lockedCount = isLuck ? 2 : 0;

    const { helpPopup } = this.buildMinimalHeader(this.contentLayer, charmId, spec);
    const { containers: slotContainers } = this.buildElementSlots(this.contentLayer, spec.targetEl, 162);
    for (let i = 0; i < lockedCount; i++) {
      this.fillLockedSlot(slotContainers[i], { id: `qa-${i}`, el: spec.targetEl, n: 5 + (i % 2) });
    }

    if (isLuck) {
      const lbTxt = makeText('✦ 气运加赠 · 额外天命重摇一次 ✦', 20, 0xffe478, { bold: true, stroke: 0x3b1f05 });
      lbTxt.anchor.set(0.5);
      lbTxt.position.set(cx, 236);
      this.contentLayer.addChild(lbTxt);
    }

    const altarCy = 446;
    const cup = new Sprite(this.textures.cup);
    cup.anchor.set(0.5, 0.65);
    cup.scale.set(344 / (this.textures.cup.width || 344), 338 / (this.textures.cup.height || 338));
    cup.position.set(cx, altarCy + 34);
    this.contentLayer.addChild(cup);

    const remDice = spec.diceCount - lockedCount;
    const btnW = 240;
    const btnH = 52;
    const btn = createButton({
      w: btnW,
      h: btnH,
      label: isLuck ? `气运重摇（${remDice} 颗）` : `摇骰（${remDice} 颗）`,
      gold: true,
      fontSize: 18.5,
      onClick: () => {},
    });
    btn.position.set(cx - btnW * 0.5, 668 - btnH * 0.5);
    const btnGlow = new Graphics();
    btnGlow.roundRect(cx - btnW * 0.5, 668 - btnH * 0.5, btnW, btnH, 4).fill({ color: 0xfff8cc, alpha: 0.22 });
    const countTxt = makeText(
      isLuck ? '气运加赠 · 剩余 1 次' : `剩余 ${spec.totalRolls} 次`,
      17,
      isLuck ? 0xffe478 : 0xdbe6ec,
      { bold: true, stroke: 0x090f15 },
    );
    countTxt.anchor.set(0, 0.5);
    countTxt.position.set(cx + btnW * 0.5 + 18, 668);

    this.contentLayer.addChild(btn, btnGlow, countTxt, helpPopup);
  }

  private makeElemBadge(el: ElementType, dieSize: number): Container {
    const badge = new Container();
    const col = ELEM_COLORS[el];
    const bw = Math.round(dieSize * 0.36);
    const bh = Math.round(dieSize * 0.27);
    const bg = new Graphics();
    bg.rect(-bw * 0.5, dieSize * 0.5 - bh + 2, bw, bh).fill({ color: 0x0a1b23 });
    bg.rect(-bw * 0.5, dieSize * 0.5 - bh + 2, bw, bh).stroke({ color: col.deep, width: 2 });
    const bt = makeText(el, Math.max(13, Math.round(bh * 0.72)), col.gem, { bold: true });
    bt.anchor.set(0.5);
    bt.position.set(0, dieSize * 0.5 - bh * 0.5 + 2);
    badge.addChild(bg, bt);
    return badge;
  }
}
