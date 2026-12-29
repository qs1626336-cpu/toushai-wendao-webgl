import { Container, Graphics, Sprite } from 'pixi.js';
import type { GameEngine } from '../core/engine';
import { CHARACTER_ORDER, CHARACTERS } from '../core/characters';
import { DIFFICULTIES } from '../core/difficulties';
import { ACHIEVEMENTS } from '../core/achievements';
import { isCharacterRealmUnlocked, saveProfile } from '../core/save';
import type { CharacterId, RealmTier } from '../core/types';
import type { GameTextures } from './assets';
import { ELEMENTS, SCENES } from '../core/rules';
import { STAGE_H, STAGE_W } from './layout';
import { PALETTE, createButton, drawStonePanel, makeText } from './theme';
import { RealmHeroHDRenderer } from './realmHeroRenderer';
import { createForgedChainTexture } from './pixelArt';
import { soundEngine } from '../audio/sound';

/** 选角大厅四个试炼境界对应的实景夜战秘境（直接引用核心 SCENES 名称，杜绝偏差） */
const REALM_HALL_SCENE_IDS: readonly number[] = [0, 2, 5, 6]; // 忘川渡口 / 悬棺绝壁 / 倒悬天宫 / 星陨剑墟

/**
 * 1620 × 818 约束比例玄铁石刻选角大厅：
 * - 当前全力聚焦一号位「玄符道」（4 境界完整可玩，1:1 v14.2 视觉与特效）
 * - 其余四脉（灵光刃 · 天机卦 · 焚炉丹 · 堕火魔）保留「待启封」占位，预留终极五脉格局
 */
export class HallScene extends Container {
  private bgLayer = new Container();
  private uiLayer = new Container();
  private modalLayer = new Container();
  private bgSprite: Sprite;
  private heroRenderer: RealmHeroHDRenderer;
  private floatDice: Sprite[] = [];
  private coverEmbers: Array<{ x: number; y: number; sp: number; phase: number; col: number; sz: number }> = [];
  private coverFxGfx = new Graphics();
  private selectedRealm: RealmTier = 0;
  private showAchievements = false;
  private elapsed = 0;
  private engine: GameEngine;
  private textures: GameTextures;
  private onStartRun: (charId: CharacterId, realm: RealmTier) => void;
  private onResumeRun: () => void;
  private onBackTitle?: () => void;

  constructor(
    engine: GameEngine,
    textures: GameTextures,
    callbacks: {
      onStartRun: (charId: CharacterId, realm: RealmTier) => void;
      onResumeRun: () => void;
      onBackTitle?: () => void;
    },
  ) {
    super();
    this.engine = engine;
    this.textures = textures;
    this.onStartRun = callbacks.onStartRun;
    this.onResumeRun = callbacks.onResumeRun;
    this.onBackTitle = callbacks.onBackTitle;
    this.heroRenderer = new RealmHeroHDRenderer(textures);

    this.addChild(this.bgLayer, this.uiLayer, this.modalLayer);

    this.bgSprite = new Sprite(textures.scenes[0]);
    const scale = Math.max(STAGE_W / (this.bgSprite.texture.width || 500), STAGE_H / (this.bgSprite.texture.height || 150));
    this.bgSprite.scale.set(scale);
    this.bgSprite.position.set(
      (STAGE_W - this.bgSprite.texture.width * scale) * 0.5,
      (STAGE_H - this.bgSprite.texture.height * scale) * 0.5,
    );
    this.bgLayer.addChild(this.bgSprite);

    const veil = new Graphics();
    veil.rect(0, 0, STAGE_W, STAGE_H).fill({ color: 0x091015, alpha: 0.66 });
    this.bgLayer.addChild(veil);

    // 复刻 v14.2 封面左右动态暖灯笼与上升星火氛围
    for (let i = 0; i < 48; i++) {
      this.coverEmbers.push({
        x: (i * 139) % STAGE_W,
        y: (i * 73) % STAGE_H,
        sp: 22 + (i % 6) * 8,
        phase: i * 0.9,
        col: i % 4 ? 0xffba57 : 0xfa5530,
        sz: i % 3 ? 3 : 4,
      });
    }
    this.bgLayer.addChild(this.coverFxGfx);

    const nums = [5, 3, 1, 4, 2];
    ELEMENTS.forEach((el, i) => {
      const sp = new Sprite(textures.dice[`${el}-${nums[i]}`]);
      sp.anchor.set(0.5);
      sp.scale.set(2.5);
      sp.alpha = 0.28;
      sp.x = 240 + i * 285;
      sp.y = 104;
      this.floatDice.push(sp);
      this.bgLayer.addChild(sp);
    });
  }

  setSelectedRealm(realm: RealmTier): void {
    this.selectedRealm = realm;
    this.rebuild();
  }

  update(dtSec: number): void {
    this.elapsed += dtSec;
    const sceneId = REALM_HALL_SCENE_IDS[this.selectedRealm] ?? 0;
    this.heroRenderer.renderHallShowcase('xuanfu', this.selectedRealm, this.elapsed, sceneId);
    this.floatDice.forEach((sp, i) => {
      sp.y = 104 + Math.sin(this.elapsed * 2.1 + i * 1.15) * 10;
    });
    this.coverFxGfx.clear();
    const glowR = 54 + Math.sin(this.elapsed * 4) * 5;
    for (const lx of [76, STAGE_W - 76]) {
      this.coverFxGfx.circle(lx, 118, glowR).fill({ color: 0xff7828, alpha: 0.14 });
      this.coverFxGfx.circle(lx, 118, glowR * 0.45).fill({ color: 0xffd26a, alpha: 0.16 });
    }
    for (const em of this.coverEmbers) {
      em.y -= em.sp * dtSec;
      if (em.y < -12) em.y = STAGE_H + 12;
      const ex = (em.x + Math.sin(this.elapsed * 1.5 + em.phase) * 14 + STAGE_W) % STAGE_W;
      this.coverFxGfx.rect(ex, em.y, em.sz, em.sz).fill({ color: em.col, alpha: 0.65 });
    }
  }

  rebuild(): void {
    this.uiLayer.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.modalLayer.removeChildren().forEach((c) => c.destroy({ children: true }));

    const prof = this.engine.profile;
    const padX = 44;
    const innerW = STAGE_W - padX * 2;

    // 顶部品牌与快捷控制栏
    const taiji = new Sprite(this.textures.bagua.taijiSeal);
    taiji.scale.set(1.45);
    taiji.position.set(padX, 24);
    this.uiLayer.addChild(taiji);

    const title = makeText('投骰问道 · 山门夜战', 40, PALETTE.goldBright, { bold: true, stroke: 0x0a1015 });
    title.position.set(padX + 74, 24);
    this.uiLayer.addChild(title);

    const sub = makeText('WebGL 60fps 跨端玄铁重制版  ·  五脉问道', 16, PALETTE.textMuted);
    sub.position.set(padX + 76, 74);
    this.uiLayer.addChild(sub);

    // 右上工具按钮
    let rx = STAGE_W - padX;
    const addTopBtn = (label: string, bw: number, onClick: () => void, accent?: number) => {
      rx -= bw;
      const b = createButton({
        w: bw,
        h: 42,
        label,
        fontSize: 16,
        accent,
        onClick: () => {
          soundEngine.unlock();
          soundEngine.tick(1);
          onClick();
        },
      });
      b.position.set(rx, 34);
      this.uiLayer.addChild(b);
      rx -= 12;
    };

    addTopBtn(`音效 ${prof.settings.soundOn ? '开' : '关'}`, 94, () => {
      prof.settings.soundOn = !prof.settings.soundOn;
      soundEngine.setFlags(prof.settings.musicOn, prof.settings.soundOn);
      saveProfile(prof);
      this.rebuild();
    });
    if (this.onBackTitle) {
      addTopBtn('返回封面', 96, () => this.onBackTitle!(), 0x5c727d);
    }
    addTopBtn(`音乐 ${prof.settings.musicOn ? '开' : '关'}`, 94, () => {
      prof.settings.musicOn = !prof.settings.musicOn;
      soundEngine.setFlags(prof.settings.musicOn, prof.settings.soundOn);
      saveProfile(prof);
      this.rebuild();
    });
    addTopBtn(
      prof.settings.devUnlockAll ? '四境全开:开' : '预览全境界',
      118,
      () => {
        prof.settings.devUnlockAll = !prof.settings.devUnlockAll;
        saveProfile(prof);
        this.rebuild();
      },
      prof.settings.devUnlockAll ? PALETTE.jade : undefined,
    );
    addTopBtn(
      `成就 ${prof.achievements.length}/${ACHIEVEMENTS.length}`,
      110,
      () => {
        this.showAchievements = true;
        this.rebuild();
      },
      PALETTE.goldMid,
    );

    // 上排：极简五脉名称签（不再重复摆静止小人；未启封四脉压精绘像素玄铁锁链 + 铜锁，让画面更通透！）
    const charY = 114;
    const charH = 88;
    const gap = 16;
    const cardW = (innerW - gap * 4) / 5;
    const chainTex = createForgedChainTexture(cardW, charH);

    CHARACTER_ORDER.forEach((cid, idx) => {
      const ch = CHARACTERS[cid];
      const isReady = cid === 'xuanfu';
      const cleared = prof.clearedRealms[cid] ?? -1;
      const cx = padX + idx * (cardW + gap);
      const card = new Container();
      card.position.set(cx, charY);

      const g = new Graphics();
      drawStonePanel(g, 0, 0, cardW, charH, {
        fill: isReady ? 0x1c2a33 : 0x10171d,
        border: isReady ? PALETTE.goldMid : 0x34434c,
        alpha: isReady ? 0.98 : 0.88,
        rivets: isReady,
      });
      if (isReady) {
        g.rect(4, 4, cardW - 8, 4).fill({ color: PALETTE.goldMid });
        g.rect(cardW * 0.5 - 32, charH - 5, 64, 3).fill({ color: PALETTE.goldBright });
      }
      card.addChild(g);

      if (isReady) {
        const nameTxt = makeText(ch.name, 26, PALETTE.goldBright, { bold: true, stroke: 0x0a1015 });
        nameTxt.anchor.set(0.5);
        nameTxt.position.set(cardW * 0.5, 34);

        const badgeStr = cleared >= 3 ? '★ 渡劫成神' : cleared >= 0 ? `已通${DIFFICULTIES[cleared].name}` : '当前选中';
        const badge = makeText(badgeStr, 13.5, PALETTE.jade, { bold: true });
        badge.anchor.set(0.5);
        badge.position.set(cardW * 0.5, 66);
        card.addChild(nameTxt, badge);
      } else {
        // 精绘 2× 像素风玄铁镇魔锁链（四角铆钉 + 重力垂弧 + 3D 中空环扣），上方 V 口自然露出角色名！
        const chainSp = new Sprite(chainTex);
        chainSp.width = cardW;
        chainSp.height = charH;
        card.addChild(chainSp);

        const nameTxt = makeText(ch.name, 22, 0x99aeb8, { bold: true, stroke: 0x060b10 });
        nameTxt.anchor.set(0.5);
        nameTxt.position.set(cardW * 0.5, 25);
        card.addChild(nameTxt);

        // 锁链交汇中心合锁环上直接挂原版金色封印铜锁
        const lockSp = new Sprite(this.textures.bagua.lock);
        lockSp.anchor.set(0.5);
        lockSp.scale.set(1.08);
        lockSp.position.set(cardW * 0.5, Math.round(charH * 0.64) + 1);
        card.addChild(lockSp);
      }

      this.uiLayer.addChild(card);
    });

    // 下半区（大空间留白呼吸排版）：左 4 境界试炼选择（676px），右 当前角色实景动态立绘与觉醒技（840px）
    const lowerY = 226;
    const lowerH = 556;
    const leftW = 676;
    const rightX = padX + leftW + gap;
    const rightW = innerW - leftW - gap;

    const lPanel = new Graphics();
    drawStonePanel(lPanel, padX, lowerY, leftW, lowerH, { fill: PALETTE.ironPanel });
    this.uiLayer.addChild(lPanel);

    const lHead = makeText('选择试炼境界', 20, PALETTE.goldBright, { bold: true });
    lHead.position.set(padX + 24, lowerY + 20);
    const lSub = makeText('炼气 → 筑基 → 元婴 → 化神', 14.5, PALETTE.textMuted);
    lSub.anchor.set(1, 0);
    lSub.position.set(padX + leftW - 24, lowerY + 24);
    this.uiLayer.addChild(lHead, lSub);

    DIFFICULTIES.forEach((d, idx) => {
      const tier = idx as RealmTier;
      const unlocked = isCharacterRealmUnlocked(prof, 'xuanfu', tier);
      const cleared = (prof.clearedRealms.xuanfu ?? -1) >= tier;
      const active = this.selectedRealm === tier;
      const rh = 104;
      const ry = lowerY + 64 + idx * (rh + 16);

      const row = new Container();
      row.position.set(padX + 20, ry);
      const rg = new Graphics();
      drawStonePanel(rg, 0, 0, leftW - 40, rh, {
        fill: active ? 0x20313a : 0x151f26,
        border: active ? PALETTE.goldMid : (unlocked ? PALETTE.ironEdge : 0x35434b),
        rivets: false,
      });
      if (active) {
        rg.rect(3, 12, 4, rh - 24).fill({ color: PALETTE.goldBright });
      }
      row.addChild(rg);

      const rn = makeText(`${d.name}  ·  ${d.badge}`, 20, unlocked ? PALETTE.textCream : 0x768790, { bold: true });
      rn.position.set(20, 16);
      const rSt = makeText(
        cleared ? '已破境 ✓' : unlocked ? '可出战' : '通关前境解锁',
        14.5,
        cleared ? PALETTE.jade : unlocked ? PALETTE.goldBright : 0x70828a,
        { bold: true },
      );
      rSt.anchor.set(1, 0);
      rSt.position.set(leftW - 60, 19);

      const rd = makeText(d.desc, 14.5, PALETTE.textMuted, { wordWrapWidth: leftW - 80 });
      rd.position.set(20, 50);
      row.addChild(rn, rSt, rd);

      row.eventMode = 'static';
      row.cursor = 'pointer';
      row.on('pointerup', () => {
        soundEngine.unlock();
        soundEngine.tick(idx + 1);
        this.selectedRealm = tier;
        this.rebuild();
      });
      this.uiLayer.addChild(row);
    });

    // 右侧：玄符道当前境界实时动态实景展示 + 宽松排版技能说明 + 出发操作
    const curChar = CHARACTERS.xuanfu;
    const curEvo = curChar.evolutions[this.selectedRealm];
    const curDiff = DIFFICULTIES[this.selectedRealm];
    const canPlay = isCharacterRealmUnlocked(prof, 'xuanfu', this.selectedRealm);

    const rPanel = new Graphics();
    drawStonePanel(rPanel, rightX, lowerY, rightW, lowerH, { fill: PALETTE.ironPanel, border: PALETTE.goldMid });
    this.uiLayer.addChild(rPanel);

    // 左侧大尺幅实景动态立绘展示窗（380×396，匹配 608×634 超清比例）
    const sceneId = REALM_HALL_SCENE_IDS[this.selectedRealm] ?? 0;
    const sceneLabel = SCENES[sceneId] ?? SCENES[0];
    this.heroRenderer.renderHallShowcase('xuanfu', this.selectedRealm, this.elapsed, sceneId, true);

    const portX = rightX + 26;
    const portY = lowerY + 28;
    const portW = 380;
    const portH = 396;

    const showcaseSp = new Sprite(this.heroRenderer.hallTexture);
    showcaseSp.position.set(portX + 3, portY + 3);
    showcaseSp.width = portW - 6;
    showcaseSp.height = portH - 6;
    this.uiLayer.addChild(showcaseSp);

    // 实景窗精致玄铁镶金外框 + 左上秘境名微标 + 右上境界称号
    const pg = new Graphics();
    pg.rect(portX, portY, portW, portH).stroke({ color: curEvo.accentHex, width: 2.2, alpha: 0.85 });
    pg.rect(portX + 3, portY + 3, portW - 6, portH - 6).stroke({ color: 0x091118, width: 2 });
    this.uiLayer.addChild(pg);

    const scTag = makeText(sceneLabel, 13, 0xd8ebe5, { bold: true });
    const scTagW = Math.round(scTag.width + 18);
    const scTagBg = new Graphics();
    scTagBg.rect(portX + 12, portY + 12, scTagW, 26).fill({ color: 0x09121a, alpha: 0.78 });
    scTagBg.rect(portX + 12, portY + 12, scTagW, 26).stroke({ color: curEvo.accentHex, width: 1, alpha: 0.6 });
    scTag.anchor.set(0.5);
    scTag.position.set(portX + 12 + scTagW * 0.5, portY + 25);
    this.uiLayer.addChild(scTagBg, scTag);

    const evoTag = makeText(curEvo.title, 14.5, PALETTE.goldBright, { bold: true });
    const evoTagW = Math.round(evoTag.width + 20);
    const evoTagBg = new Graphics();
    evoTagBg.rect(portX + portW - 12 - evoTagW, portY + 12, evoTagW, 28).fill({ color: 0x0c151c, alpha: 0.84 });
    evoTagBg.rect(portX + portW - 12 - evoTagW, portY + 12, evoTagW, 28).stroke({ color: PALETTE.goldMid, width: 1.2, alpha: 0.8 });
    evoTag.anchor.set(0.5);
    evoTag.position.set(portX + portW - 12 - evoTagW * 0.5, portY + 26);
    this.uiLayer.addChild(evoTagBg, evoTag);

    // 右侧精简宽松信息区（留白充足，只保留核心境界名、定位与觉醒技）
    const tx = portX + portW + 30;
    const tw = rightX + rightW - tx - 28;

    const hTitle = makeText(`${curChar.name} · ${curDiff.name}`, 32, PALETTE.goldBright, { bold: true });
    hTitle.position.set(tx, lowerY + 34);
    const hEpithet = makeText(curChar.epithet, 16, PALETTE.jade, { bold: true });
    hEpithet.position.set(tx, hTitle.y + 46);

    const hSum = makeText(curChar.summary, 15.5, 0xd4e2e6, { wordWrapWidth: tw });
    hSum.position.set(tx, hEpithet.y + 38);
    this.uiLayer.addChild(hTitle, hEpithet, hSum);

    const skY = hSum.y + hSum.height + 28;
    const skH = 158;
    const sg = new Graphics();
    drawStonePanel(sg, tx, skY, tw, skH, { fill: 0x152028, border: curEvo.accentHex, rivets: false });
    this.uiLayer.addChild(sg);

    const skHead = makeText(`${curDiff.name}觉醒技 · 【${curEvo.skillName}】`, 18, PALETTE.goldBright, { bold: true });
    skHead.position.set(tx + 18, skY + 18);
    const skBody = makeText(curEvo.skillDesc, 15.5, PALETTE.textCream, { wordWrapWidth: tw - 36 });
    skBody.position.set(tx + 18, skY + 56);
    this.uiLayer.addChild(skHead, skBody);

    const metaNote = makeText('气血上限 5 格  ·  每 6 关镇境妖王  ·  40 关 + 无尽', 14, PALETTE.textMuted);
    metaNote.position.set(tx, portY + portH - 22);
    this.uiLayer.addChild(metaNote);

    // 底部大按钮：开始试炼 + 继续存档
    const btnY = lowerY + lowerH - 84;
    const hasSave = this.engine.hasSavedRun();
    const bw1 = hasSave ? 470 : rightW - 52;

    const startBtn = createButton({
      w: bw1,
      h: 60,
      label: canPlay ? `开始试炼 · ${curChar.name}（${curDiff.name}）` : '未解锁（通关前境或开预览）',
      gold: canPlay,
      disabled: !canPlay,
      fontSize: canPlay ? 21 : 17,
      onClick: () => {
        soundEngine.unlock();
        soundEngine.tick(4, true);
        this.onStartRun('xuanfu', this.selectedRealm);
      },
    });
    startBtn.position.set(rightX + 26, btnY);
    this.uiLayer.addChild(startBtn);

    if (hasSave) {
      const resumeBtn = createButton({
        w: rightW - 68 - bw1,
        h: 60,
        label: '继续上次进度',
        accent: PALETTE.jade,
        fontSize: 19,
        onClick: () => {
          soundEngine.unlock();
          soundEngine.tick(3, true);
          this.onResumeRun();
        },
      });
      resumeBtn.position.set(rightX + 42 + bw1, btnY);
      this.uiLayer.addChild(resumeBtn);
    }

    if (this.showAchievements) {
      this.renderAchievementsModal();
    }
  }

  private renderAchievementsModal(): void {
    const mask = new Graphics();
    mask.rect(0, 0, STAGE_W, STAGE_H).fill({ color: 0x05090d, alpha: 0.8 });
    mask.eventMode = 'static';
    mask.on('pointerup', () => {
      this.showAchievements = false;
      this.rebuild();
    });
    this.modalLayer.addChild(mask);

    const mw = 960;
    const mh = 580;
    const mx = (STAGE_W - mw) * 0.5;
    const my = (STAGE_H - mh) * 0.5;

    const box = new Graphics();
    drawStonePanel(box, mx, my, mw, mh, { fill: PALETTE.ironPanel, border: PALETTE.goldMid });
    box.eventMode = 'static';
    this.modalLayer.addChild(box);

    const prof = this.engine.profile;
    const title = makeText(
      `问道成就殿堂（${prof.achievements.length} / ${ACHIEVEMENTS.length}）  ·  最高关 ${prof.records.maxStage}  ·  最高单手 ${prof.records.bestHit}`,
      20,
      PALETTE.goldBright,
      { bold: true },
    );
    title.position.set(mx + 24, my + 20);
    this.modalLayer.addChild(title);

    const closeBtn = createButton({
      w: 84,
      h: 36,
      label: '关闭',
      fontSize: 15,
      onClick: () => {
        this.showAchievements = false;
        this.rebuild();
      },
    });
    closeBtn.position.set(mx + mw - 104, my + 14);
    this.modalLayer.addChild(closeBtn);

    const cellW = (mw - 64) * 0.5;
    const cellH = 74;
    ACHIEVEMENTS.forEach((ach, i) => {
      const done = prof.achievements.includes(ach.id);
      const col = i % 2;
      const row = Math.floor(i / 2);
      const ax = mx + 24 + col * (cellW + 16);
      const ay = my + 68 + row * (cellH + 10);

      const cg = new Graphics();
      drawStonePanel(cg, ax, ay, cellW, cellH, {
        fill: done ? 0x192d2c : 0x11191f,
        border: done ? PALETTE.jade : 0x3b4c54,
        rivets: false,
      });
      this.modalLayer.addChild(cg);

      const t1 = makeText(`${ach.icon} ${ach.name}${done ? ' ✓' : ''}`, 16, done ? PALETTE.goldBright : 0x869aa2, { bold: true });
      t1.position.set(ax + 14, ay + 10);
      const t2 = makeText(ach.desc, 13.5, done ? PALETTE.textCream : 0x6f828a, { wordWrapWidth: cellW - 28 });
      t2.position.set(ax + 14, ay + 38);
      this.modalLayer.addChild(t1, t2);
    });
  }
}
