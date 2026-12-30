import { Container, Graphics, Rectangle, Sprite, Texture } from 'pixi.js';
import type { GameEngine } from '../core/engine';
import { CHARACTER_ORDER, CHARACTERS } from '../core/characters';
import { DIFFICULTIES } from '../core/difficulties';
import { ACHIEVEMENTS } from '../core/achievements';
import { isCharacterRealmUnlocked, saveProfile } from '../core/save';
import type { CharacterId, RealmTier } from '../core/types';
import { HALL_SCENES, type HeroTextures } from './assets';
import { realmResist } from '../core/rules';
import { STAGE_H, STAGE_W } from './layout';
import { PALETTE, createButton, drawStonePanel, drawHalfHpBars, makeText } from './theme';
import { RealmHeroHDRenderer } from './realmHeroRenderer';
import { hallBackdrop, hallHighlight, heroMask } from './hallBackdrop';
import { hallIcon, skillIcon, schoolMark } from './hallIcons';
import { soundEngine } from '../audio/sound';

// 第四版验收图的舞台内尺寸，不含安全区。坐标整体转为游戏逻辑尺寸。
const W = 1256,
  H = 634;
const skillSummary = [
  '翻骰触发同点或五行奖励，购买点 +2。',
  '翻骰奖励额外 +3 购买点，抵抗首领负面效果再得 2 点。',
  '每局额外重摇 1 次，抵消本境的重摇惩罚。',
  '首手倍率 ×1.35，翻骰有 1/2 概率再获基础奖励。',
];
const explanations = [
  ['每 6 关遇到一位首领，各有 1 条特殊词条。', '适合初次试炼，通关后解锁筑基。'],
  ['普通关的基础购买点从 7 降至 6。', '首领更容易施加负面效果，需谨慎留骰。'],
  ['首领多 1 条词条，黑市可能出现心魔贴纸。', '普通关少得 1 购买点，基础重摇减至 1 次。'],
  ['基础重摇减半，第 24 关起敌方额外增血。', '终关鬼王降至半血时，获得 25% 最大气血的护盾。'],
];
function difficultyValues(d: (typeof DIFFICULTIES)[number]) {
  return [
    d.hpScale === 1 ? '标准' : '+' + Math.round((d.hpScale - 1) * 100) + '%',
    2 + d.redrawDelta + ' 次',
    d.winHealHalf / 2 + ' 格',
    1 + d.extraBossAffixes + ' 条',
  ];
}

interface HallActions {
  onStartRun: (id: CharacterId, realm: RealmTier) => void;
  onResumeRun: () => void;
  onBackTitle?: () => void;
}

export class HallScene extends Container {
  private uiLayer = new Container();
  private modalLayer = new Container();
  private heroRenderer: RealmHeroHDRenderer;
  private selectedRealm: RealmTier = 0;
  private showAchievements = false;
  private compare = false;
  private elapsed = 0;
  private backdrop = new Sprite();
  private backdropCache = new Map<number, Texture>();
  private activeSchool = hallHighlight(false);
  private activeTier = hallHighlight(true);
  private portrait: Sprite;
  private waiting = makeText('正在载入境界…', 17, PALETTE.textMuted);
  private resist = DIFFICULTIES.map((d) => Math.round(realmResist('xuanfu', d.tier) * 100) + '%');

  constructor(
    private engine: GameEngine,
    private textures: HeroTextures,
    private actions: HallActions,
  ) {
    super();
    this.heroRenderer = new RealmHeroHDRenderer(textures);
    const scene = new Container();
    scene.scale.set(STAGE_W / W, STAGE_H / H);
    this.addChild(scene, this.modalLayer);
    this.portrait = new Sprite(this.heroRenderer.hallTexture);
    const mask = new Sprite(heroMask());
    for (const sp of [this.portrait, mask]) {
      sp.position.set(256, 57);
      sp.width = 450;
      sp.height = 470;
    }
    this.portrait.mask = mask;
    this.waiting.anchor.set(0.5);
    this.waiting.position.set(481, 292);
    scene.addChild(this.backdrop, this.portrait, mask, this.waiting, this.uiLayer);
  }

  setSelectedRealm(realm: RealmTier) {
    this.selectedRealm = realm;
    this.rebuild();
  }

  update(dtSec: number) {
    this.elapsed += dtSec;
    const tier = this.selectedRealm;
    const raw = this.textures.rawImages;
    const ready = !!raw.xuanfuRealms.idle[tier]?.naturalWidth && !!raw.scenes[HALL_SCENES[tier]]?.naturalWidth;
    const scene = ready ? HALL_SCENES[tier] : 0;
    let bg = this.backdropCache.get(scene);
    if (!bg) {
      bg = hallBackdrop(raw.scenes[scene]);
      this.backdropCache.set(scene, bg);
    }
    if (this.backdrop.texture !== bg) {
      this.backdrop.texture = bg;
      this.backdrop.width = W;
      this.backdrop.height = H;
    }
    const force = !this.portrait.visible || dtSec === 0;
    this.portrait.visible = ready;
    this.waiting.visible = !ready;
    if (ready) this.heroRenderer.renderHallShowcase('xuanfu', tier, this.elapsed, scene, force);
  }

  private addLabel(
    s: string,
    x: number,
    y: number,
    size: number,
    color: number,
    bold = false,
    anchor = 0,
    limit = Infinity,
    stroke?: number,
  ) {
    const t = makeText(s, size, color, { bold, stroke });
    t.anchor.set(anchor, 0.5);
    t.position.set(x, y);
    t.resolution = 2;
    if (t.width > limit) t.scale.set(limit / t.width);
    this.uiLayer.addChild(t);
    return t;
  }
  private picture(tex: Texture, x: number, y: number, w: number, h = w) {
    const sp = new Sprite(tex);
    sp.position.set(x, y);
    sp.width = w;
    sp.height = h;
    this.uiLayer.addChild(sp);
    return sp;
  }
  private zone(x: number, y: number, w: number, h: number, fn: () => void) {
    const button = new Container();
    button.position.set(x, y);
    button.hitArea = new Rectangle(0, 0, w, h);
    button.eventMode = 'static';
    button.cursor = 'pointer';
    button.on('pointertap', () => {
      soundEngine.unlock();
      soundEngine.tick(1);
      fn();
    });
    this.uiLayer.addChild(button);
  }
  private header() {
    const { settings, achievements } = this.engine.profile;
    this.picture(hallIcon('back'), 44, 23, 30);
    this.addLabel('五脉问道', 109, 38, 19, 0xe9cd99, true);
    this.zone(25, 9, 182, 56, () => this.actions.onBackTitle?.());
    const line = new Graphics();
    for (const x of [91, 1110]) line.rect(x, 30, 1, 17).fill(0x705734);
    this.uiLayer.addChild(line);
    this.picture(hallIcon('scroll'), 1000, 23, 30);
    this.addLabel(achievements.length + ' / ' + ACHIEVEMENTS.length, 1038, 38, 15, 0xe9cd99, false, 0, 65);
    this.zone(990, 9, 115, 56, () => {
      this.showAchievements = true;
      this.rebuild();
    });
    for (const [key, mark, x] of [
      ['musicOn', 'bell', 1127],
      ['soundOn', 'sound', 1174],
    ] as const) {
      const icon = this.picture(hallIcon(mark), x, 23, 30);
      if (!settings[key]) {
        icon.alpha = 0.42;
        line
          .moveTo(x + 4, 50)
          .lineTo(x + 26, 26)
          .stroke({ color: 0xe08b76, width: 2 });
      }
      this.zone(x - 8, 11, 46, 54, () => {
        settings[key] = !settings[key];
        soundEngine.setFlags(settings.musicOn, settings.soundOn);
        saveProfile(this.engine.profile);
        this.rebuild();
      });
    }
  }
  private schools() {
    this.picture(this.activeSchool, 42, 124, 227, 79);
    CHARACTER_ORDER.forEach((id, i) => {
      const y = 164 + 79 * i;
      this.picture(hallIcon(schoolMark[id]), 59, y - 20, 40).alpha = i ? 0.72 : 1;
      this.addLabel(CHARACTERS[id].name, 115, y, i ? 22 : 26, i ? 0xa9b4b6 : 0xffde96, true, 0, 98, 0x0a1015);
      if (i) this.picture(hallIcon('lock'), 200, y - 8, 17);
    });
  }
  private heroInfo() {
    const tier = this.selectedRealm;
    const hero = CHARACTERS.xuanfu;
    this.addLabel(hero.name, 702, 108, 40, PALETTE.goldBright, true, 0, 160, 0x0a1015);
    this.addLabel('气血', 881, 98, 15, 0xd2d9d5);
    const max = hero.baseMaxHpHalf;
    this.addLabel(max / 2 + ' / ' + max / 2, 1049, 98, 16, PALETTE.goldBright, true, 1);
    const hp = new Graphics();
    drawHalfHpBars(hp, 882, 118, 166, 10, max, max);
    hp.rect(1069, 93, 1, 30).fill({ color: 0xa38655, alpha: 0.4 });
    this.uiLayer.addChild(hp);
    this.addLabel('道心抗性', 1090, 108, 15, 0xd2d9d5);
    this.addLabel(this.resist[tier], 1195, 108, 17, 0x8ee7ce, true, 1);
    const seal = this.picture(skillIcon(hero.id, tier), 718, 182, 42, 56);
    seal.anchor.set(0.5);
    seal.rotation = 0.14;
    this.addLabel(hero.evolutions[tier].skillName, 747, 167, 21, PALETTE.goldBright, true);
    this.addLabel(skillSummary[tier], 747, 199, 16, PALETTE.textCream, false, 0, 448);
  }
  private tiers() {
    const prof = this.engine.profile;
    this.addLabel('试炼难度', 702, 244, 17, PALETTE.goldBright, true);
    this.uiLayer.addChild(new Graphics().rect(786, 244, 290, 1).fill({ color: 0x956738, alpha: 0.55 }));
    const dev = prof.settings.devUnlockAll;
    this.addLabel(
      dev ? '关闭全境预览' : '预览全境界',
      1195,
      244,
      14,
      dev ? PALETTE.jade : PALETTE.textMuted,
      false,
      1,
    );
    this.zone(1083, 223, 120, 42, () => {
      prof.settings.devUnlockAll = !dev;
      saveProfile(prof);
      this.rebuild();
    });
    DIFFICULTIES.forEach((d) => {
      const x = 702 + d.tier * 128,
        selected = this.selectedRealm === d.tier;
      if (selected) this.picture(this.activeTier, x, 268, 110, 56);
      else this.uiLayer.addChild(new Graphics().rect(x + 8, 322, 94, 1).fill({ color: 0x526264, alpha: 0.35 }));
      this.addLabel(d.name, x + 55, 296, 22, selected ? 0xffdc85 : PALETTE.textMuted, true, 0.5);
      if (!isCharacterRealmUnlocked(prof, 'xuanfu', d.tier)) this.picture(hallIcon('lock'), x + 85, 289, 16);
      this.zone(x, 268, 110, 56, () => this.setSelectedRealm(d.tier));
    });
  }
  private difficulty() {
    const tier = this.selectedRealm,
      d = DIFFICULTIES[tier];
    if (this.compare) {
      const xs = [724, 790, 885, 981, 1067, 1157];
      const row = (labels: string[], y: number, color: number) =>
        labels.forEach((s, i) => this.addLabel(s, xs[i], y, 15, color, false, 0.5, i === 2 ? 90 : 74));
      row(['境界', '敌方气血', '过关基础点', '基础重摇', '胜后回血', '首领词条'], 349, 0xf8ce80);
      DIFFICULTIES.forEach((item) => {
        const y = 372 + item.tier * 22;
        const [hp, ...rest] = difficultyValues(item);
        if (item === d)
          this.uiLayer.addChild(new Graphics().rect(702, y - 11, 493, 22).fill({ color: 0xc28838, alpha: 0.15 }));
        row([item.name, hp, 7 + item.stageCoinDelta + ' 点', ...rest], y, item === d ? 0xffe7a6 : 0xc3cecc);
      });
      return;
    }
    const vals = difficultyValues(d);
    const danger = [d.hpScale > 1, d.redrawDelta < 0, d.winHealHalf < 4, d.extraBossAffixes > 0];
    ['敌方气血', '基础重摇', '胜后回血', '首领词条'].forEach((s, i) => {
      const x = [702, 834, 965, 1095][i];
      this.addLabel(s, x, 357, 15, 0xc6d2ce);
      this.addLabel(vals[i], x + 65, 357, 18, danger[i] ? 0xff9977 : 0xf9d59a, true, 0, 50);
    });
    this.addLabel(d.badge.split(' · ')[1], 702, 394, 16, 0xf7c77f, true);
    this.addLabel(explanations[tier][0], 782, 394, 16, 0xe1e4db, false, 0, 410);
    this.addLabel(explanations[tier][1], 702, 421, 16, 0xe1e4db, false, 0, 493);
  }
  private controls() {
    const tier = this.selectedRealm;
    const unlocked = isCharacterRealmUnlocked(this.engine.profile, 'xuanfu', tier);
    const hasSave = this.engine.hasSavedRun();
    const start = createButton({
      w: 203,
      h: 47,
      fontSize: unlocked ? 17 : 15,
      gold: unlocked,
      disabled: !unlocked,
      label: unlocked ? '开始试炼' : '通关' + DIFFICULTIES[Math.max(0, tier - 1)].name + '解锁',
      onClick: () => {
        soundEngine.unlock();
        soundEngine.tick(4, true);
        this.actions.onStartRun('xuanfu', tier);
      },
    });
    start.position.set(703, 460);
    this.uiLayer.addChild(start);
    if (hasSave) {
      const resume = createButton({
        w: 143,
        h: 47,
        fontSize: 16,
        label: '继续上次进度',
        accent: PALETTE.jade,
        onClick: () => {
          soundEngine.unlock();
          soundEngine.tick(3, true);
          this.actions.onResumeRun();
        },
      });
      resume.position.set(921, 460);
      this.uiLayer.addChild(resume);
    }
    const x = hasSave ? 1081 : 926;
    this.addLabel(this.compare ? '返回境界说明 〉' : '查看难度对照 〉', x, 483, 15, 0xacb9b9);
    this.zone(x - 8, 457, 132, 52, () => {
      this.compare = !this.compare;
      this.rebuild();
    });
  }
  rebuild() {
    this.uiLayer.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.modalLayer.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.update(0);
    this.header();
    this.schools();
    this.heroInfo();
    this.tiers();
    this.difficulty();
    this.controls();
    if (this.showAchievements) this.renderAchievementsModal();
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

      const t1 = makeText(`${ach.icon} ${ach.name}${done ? ' ✓' : ''}`, 16, done ? PALETTE.goldBright : 0x869aa2, {
        bold: true,
      });
      t1.position.set(ax + 14, ay + 10);
      const t2 = makeText(ach.desc, 13.5, done ? PALETTE.textCream : 0x6f828a, { wordWrapWidth: cellW - 28 });
      t2.position.set(ax + 14, ay + 38);
      this.modalLayer.addChild(t1, t2);
    });
  }
}
