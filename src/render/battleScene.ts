import { art, corners, stonePlate } from './stoneArt';
import { ATTACK_MS, RELEASE_MS, HIT_MS, COUNTER_HIT_MS, prepareBattleMotion } from './xuanfuMotion';
import { ColorMatrixFilter, Container, type FederatedPointerEvent, Graphics, Sprite, Text } from 'pixi.js';
import type { CastOutcome, GameEngine } from '../core/engine';
import type { GameTextures } from './assets';
import { dieKey } from './assets';
import {
  CHARMS,
  CLEAR_STAGE,
  PSEUDO_GRADES,
  RELICS,
  ascendRitualSpec,
  fmtHp,
  fmtMult,
  isCharmAscended,
  powerOf,
  pseudoPrice,
  resolveOfferAscendEl,
  runPool,
  spellNameFor,
  stageAt,
} from '../core/rules';
import { getCharacter } from '../core/characters';
import { getDifficulty } from '../core/difficulties';
import { upcomingBossStageNum } from '../core/bosses';
import type { CharacterId, Die, ElementType, LuckReward } from '../core/types';
import { STAGE_H, STAGE_W, ZONES } from './layout';
import { ELEM_COLORS, PALETTE, attachImmortalSheen, createButton, drawHalfHpBars, drawStonePanel, fitSprite, makeText } from './theme';
import {
  FINAL_TIERS,
  type FlameSurface,
  SLAB_PAL,
  burstFlameSparks,
  createFlameSurface,
  digitProfile,
  getChunkyTexture,
  stepFlameSurface,
} from './pixelArt';
import { PixelArenaEngine } from './arenaEngine';
import { CharmAscendRitualOverlay } from './charmAscendRitual';
import {
  type BattleModalType,
  type DetailsTab,
  type ShopInspectTarget,
  type ShopRefTab,
  hasSeenTutorial,
  markTutorialSeen,
  renderBattleModal,
} from './modals';
import { soundEngine } from '../audio/sound';
import { platform } from '../platform';

const delay = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const easeOutQuad = (t: number) => 1 - (1 - t) * (1 - t);
const easeInQuad = (t: number) => t * t;
const easeInOutQuad = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

const KILL_TAGS: Record<number, string> = {
  4: '必杀',
  5: '必杀',
  6: '超必杀',
};

const SEAL_TIER_HEX = ['#67e2b3', '#bc9cff', '#ffbb43'];
const SEAL_TIER_NUM = [0x67e2b3, 0xbc9cff, 0xffbb43];

/** 人物被动精简标签（展示于人物血条上方，避免占据左上关卡卡空间） */
const HERO_PASSIVE_SHORT: Record<CharacterId, string> = {
  xuanfu: '翻骰多得购买点',
  lingguang: '5秒速斩倍率',
  tianji: '气运+1 · 乾坤改命',
  fenlu: '入炉焚骰炼灵',
  duohuo: '燃血百搭狂攻',
};

// 出骰区顶部唯一算分/终伤主舞台 & 骰下牌型条统一坐标（1620×818）
const TALLY_STAGE_Y = 434; // 顶部主舞台：先燃「基础点数 × 倍率」，撞击消散后原地炸终伤大数字
const FINAL_STAGE_Y = 414; // 6px 终伤大字 + 放大 19px 招式铭牌中心（铭牌底缘 y=482，距下方出骰槽 y=492 留 10px 净空）
const BELOW_CAST_Y = 638;  // 5 颗出骰下方：平时提示/幸运铭牌，计分时放三段分色牌型灯条（y=618..658）
const RESERVE_LINE_Y = 670;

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

/** 1:1 复刻 v14.2 圆盘内防碰撞随机落点采样（保留相邻骰子对角线间距 > 94） */
function rolledPositions(count: number): Array<{ x: number; y: number }> {
  const pts: Array<{ x: number; y: number }> = [];
  for (let attempt = 0; attempt < 24; attempt++) {
    pts.length = 0;
    for (let i = 0; i < 180 && pts.length < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * 128;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      if (pts.every((p) => Math.hypot(p.x - x, p.y - y) > 94)) pts.push({ x, y });
    }
    if (pts.length === count) return pts;
  }
  const turn = Math.random() * Math.PI * 2;
  return Array.from({ length: count }, (_, i) =>
    i ? { x: 112 * Math.cos(turn + i * 1.57), y: 112 * Math.sin(turn + i * 1.57) } : { x: 0, y: 0 },
  );
}

interface PopEffect {
  node: Container;
  vy: number;
  age: number;
  life: number;
  startScale: number;
}

interface StarParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  col: number;
  size: number;
  age: number;
  life: number;
}

interface AshParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  swayPhase: number;
  swaySpeed: number;
  swayAmp: number;
  col: number;
  size: number;
  age: number;
  life: number;
}

interface SpringAnim {
  node: Container;
  age: number;
  dur: number;
  fn: (q: number) => void;
  onDone?: () => void;
}

interface DragState {
  dieId: string;
  die: Die;
  fromCastIdx: number; // -1 表示来自存骰或新骰区，0..4 表示来自出骰区
  startX: number;
  startY: number;
  moved: boolean;
  clone: Container | null;
  sourceNode: Container;
}

interface TumbleBody {
  die: Die;
  node: Container;
  resin: Sprite;
  shine: Sprite;
  luckHalo: Graphics;
  badge: Container;
  p: { x: number; y: number };
  scatterX: number;
  scatterY: number;
  dstX: number;
  dstY: number;
  angle: number;
  spin: number;
  start: number;
  phase: number;
  curFrame: number;
  bounces: number;
  baseScale: number;
}

/**
 * 1:1 完整复刻 v14.2 全部视觉、音效与动效的 WebGL 战斗场景：
 * - 真实 `cup.png` 盖盅降落、4/10 次摇盅剧震、揭盅飞离 + 21 声空腔哗啦声
 * - 6 帧半截拼接 3D 滚动翻面骰子 + 3 次物理弹跳落盘 + 3 级青石玉骨弹跳声 + 错峰抛物线归位
 * - 选骰弹入动画、真实指针拖拽换位/入列/退回、源槽「✓ 已选」状态
 * - 翻出三同/四同/五同/五行齐全：骰子逐颗亮金边弹跳 + 金币光徽与 4 颗金星拖尾飞入购买点
 * - 逐项步进计分：3 段分色牌型灯条 + 骰子带倾角弹性跳分与点数/五行双光效 + 直燃双焰 + 炉火声
 * - 符箓卷轴从左侧栏真实起飞翻滚进场 + 魔法阵 + 双焰合击破框大数字 + 3 档时停 + 10 妖反击
 * - 回合末未选新骰高抛弧线飞回存骰区 (`collectKeep`) + 过关购买点逐点跳涨黑屏过幕 (`stageClearCurtain`)
 */
export class BattleScene extends Container {
  private arenaEngine: PixelArenaEngine;
  private sidebarLayer = new Container();
  private arenaHudLayer = new Container();
  private tableLayer = new Container();
  private tallyLayer = new Container();
  private motionLayer = new Container();
  private fxLayer = new Container();
  private dragLayer = new Container();
  private curtainLayer = new Container();
  private modalLayer = new Container();
  private fxGfx = new Graphics();

  // 持久动态引导图层与节点引用
  private baguaGlowSprite: Sprite | null = null;
  private holdPulseGfx: Graphics | null = null;
  private bossInfoGlowGfx: Graphics | null = null;
  private enemyHpBox: Container | null = null;
  private enemyHpTrailGfx: Graphics | null = null;
  private enemyHpFlashGfx: Graphics | null = null;
  private playerHpBox: Container | null = null;
  private hudEnemyHpOverride: number | null = null;
  private hudEnemyTrailHp: number | null = null;
  private hudPlayerHpOverride: number | null = null;
  private castDiceNodes: Array<{ dieId: string; node: Container; cx: number; cy: number }> = [];
  private holdDiceNodes: Array<{ dieId: string; node: Container; cx: number; cy: number }> = [];
  private freshDiceNodes: Array<{ dieId: string; node: Container; cx: number; cy: number }> = [];
  private castDropRings: Graphics[] = [];
  private moneyValueText: Text | null = null;
  private moneyCardCenter = { x: 80, y: 204 };
  private charmSlotCenters: Array<{ x: number; y: number }> = [];
  private formulaTextNode: Text | null = null;
  private noteTextNode: Text | null = null;

  // 骰盅精灵（持久复用 `cup.png`）
  private cupSprite: Sprite;

  // 3 块微型直燃像素火焰画布（零显存泄漏）
  private chipsFlame: FlameSurface;
  private multFlame: FlameSurface;
  private finalFlame: FlameSurface;
  private chipsFlameSp: Sprite;
  private multFlameSp: Sprite;
  private finalFlameSp: Sprite;
  private chipsNumSp: Sprite;
  private multNumSp: Sprite;
  private crossSp: Sprite;
  private chipsWrap = new Container();
  private multWrap = new Container();
  private chipsInner = new Container();
  private multInner = new Container();
  private finalWrap = new Container();
  private tallyActive = false;
  private tallyShake = 0;
  private chipsGrowScale = 1;
  private multGrowScale = 1;
  private flameSoundLvl = 0;

  // 独立角色动画与四阶技能审核台状态（?qa=hero）
  private heroReviewActive = false;
  private heroReviewSceneId: number | null = null;
  private heroReviewSlowMo = false;
  private heroReviewVirtualNow = 0;
  private heroReviewBar: Container | null = null;
  private previewRequest = 0;
  private previewStill = false;

  // 黑焰诅咒骰动态精灵队列（覆盖翻滚动画、出骰区、新骰盘、拖拽副本，零 Canvas 重绘开销）
  private cursedAnimNodes: Array<{
    flameSp: Sprite;
    faceSp?: Sprite;
    mode: 'pips' | 'elem';
    el: ElementType;
    seed: number;
  }> = [];

  // 飘字、星屑、飞灰、微弹簧动画与提示条
  private pops: PopEffect[] = [];
  private stars: StarParticle[] = [];
  private ashParticles: AshParticle[] = [];
  private springs: SpringAnim[] = [];
  private activeBreakdownBar: Container | null = null;
  private toastWrap = new Container();
  private toastBg = new Graphics();
  private toastTxt: Text;
  private toastTimer = 0;

  // 跨境与入场黑屏渐显转场（仅盖住右上对战区，让夜战场景与敌方从黑幕中缓缓显现）
  private arenaCurtain = new Container();
  private curtainTimer = 0;
  private curtainFadeDur = 0.55;

  // 顶部招式横幅 & 命中大数字
  private castBanner = new Container();
  private hitBanner = new Container();

  // 动效期间临时隐藏的骰子 ID（由 motionLayer 接管飞行动画）
  private hiddenDieIds = new Set<string>();
  private inMotion = false;
  private formulaOverride: string | null = null;
  private noteOverride: string | null = null;
  private lastAddedCastDieId: string | null = null;
  private lowPoolWarned = false;

  // 拖拽状态
  private dragState: DragState | null = null;

  private engine: GameEngine;
  private textures: GameTextures;
  private onBackHall: () => void;

  private elapsed = 0;
  private busy = false;
  private lastCast: CastOutcome | null = null;
  private modal: BattleModalType = null;
  private detailsTab: DetailsTab = 'log';
  private shopRefTab: ShopRefTab = 'hands';
  private shownBossBriefStage: number | null = null;
  private tutorialStep = 0;
  private tutorialOnDone: (() => void) | null = null;
  private inspectCharmId: number | null = null;
  private shopInspect: ShopInspectTarget | null = null;
  private pendingRefineIdx: number | null = null;
  private pendingRefineN: number | null = null;
  private pendingReplaceOfferIdx: number | null = null;
  private relicTargets: string[] = [];
  private relicParam: number | ElementType | undefined;
  private ascendRitual: CharmAscendRitualOverlay;

  constructor(
    engine: GameEngine,
    textures: GameTextures,
    callbacks: { onBackHall: () => void },
  ) {
    super();
    this.engine = engine;
    this.textures = textures;
    this.onBackHall = callbacks.onBackHall;

    // 让整个 BattleScene 接收拖拽 pointermove / pointerup
    this.eventMode = 'static';
    this.on('globalpointermove', (e: FederatedPointerEvent) => this.onGlobalPointerMove(e));
    this.on('pointerup', (e: FederatedPointerEvent) => this.onGlobalPointerUp(e));
    this.on('pointerupoutside', (e: FederatedPointerEvent) => this.onGlobalPointerUp(e));

    // 1. 500×150 高精度动态像素战场
    this.arenaEngine = new PixelArenaEngine(textures);
    this.arenaEngine.sprite.position.set(ZONES.arena.x, ZONES.arena.y);
    this.arenaEngine.sprite.width = ZONES.arena.w;
    this.arenaEngine.sprite.height = ZONES.arena.h;

    // 2. 真实 `cup.png` 像素骰盅（anchor 0.5, 0.65 与 v14.2 `transform-origin: 50% 65%` 1:1 对齐）
    this.cupSprite = new Sprite(textures.cup);
    this.cupSprite.anchor.set(0.5, 0.65);
    this.cupSprite.width = 344;
    this.cupSprite.height = 338;
    this.cupSprite.visible = false;
    this.motionLayer.addChild(this.cupSprite);

    // 3. 直燃双焰算分图层（火焰画布与数字笔画按像素网格 0px 严丝合缝对齐，并共处 inner 容器同步缩放跳动）
    this.chipsFlame = createFlameSurface(52, 36, SLAB_PAL.chips, 'right');
    this.multFlame = createFlameSurface(52, 36, SLAB_PAL.mult, 'left');
    this.finalFlame = createFlameSurface(82, 34, FINAL_TIERS[2].pal, 'center');

    this.chipsFlameSp = new Sprite(this.chipsFlame.texture);
    this.chipsFlameSp.scale.set(4);
    this.chipsFlameSp.anchor.set(1, 29 / 36);
    this.chipsFlameSp.position.set(24, 0);
    this.chipsNumSp = new Sprite();
    this.chipsNumSp.anchor.set(1, 0.5);
    this.chipsInner.addChild(this.chipsFlameSp, this.chipsNumSp);
    this.chipsWrap.addChild(this.chipsInner);

    this.multFlameSp = new Sprite(this.multFlame.texture);
    this.multFlameSp.scale.set(4);
    this.multFlameSp.anchor.set(0, 29 / 36);
    this.multFlameSp.position.set(-24, 0);
    this.multNumSp = new Sprite();
    this.multNumSp.anchor.set(0, 0.5);
    this.multInner.addChild(this.multFlameSp, this.multNumSp);
    this.multWrap.addChild(this.multInner);

    this.crossSp = new Sprite(
      getChunkyTexture('X', { scale: 3, outline: '#290d0c', shadow: '#471614', depth: 2, top: '#f0c880', mid: '#c76246', bot: '#852924' }),
    );
    this.crossSp.anchor.set(0.5);

    this.finalFlameSp = new Sprite(this.finalFlame.texture);
    this.finalFlameSp.anchor.set(0.5, 26 / 34);
    this.finalWrap.visible = false;

    const midCx = ZONES.middle.x + ZONES.middle.w * 0.5;
    // 顶部统一主舞台：双焰「点数 × 倍率」与撞击后的终伤大数字共用此处，先后切换绝不同屏重复
    this.chipsWrap.position.set(midCx - 30, TALLY_STAGE_Y);
    this.crossSp.position.set(midCx, TALLY_STAGE_Y);
    this.multWrap.position.set(midCx + 30, TALLY_STAGE_Y);
    this.finalWrap.position.set(midCx, FINAL_STAGE_Y);
    this.tallyLayer.addChild(this.chipsWrap, this.crossSp, this.multWrap, this.finalWrap);
    this.tallyLayer.visible = false;

    // 4. Toast 悬浮条
    this.toastTxt = makeText('', 18, PALETTE.goldBright, { bold: true });
    this.toastTxt.anchor.set(0.5);
    this.toastWrap.addChild(this.toastBg, this.toastTxt);
    this.toastWrap.position.set(ZONES.arena.x + ZONES.arena.w * 0.5, 326);
    this.toastWrap.visible = false;

    this.fxLayer.addChild(this.fxGfx, this.castBanner, this.hitBanner, this.arenaCurtain, this.toastWrap);

    this.ascendRitual = new CharmAscendRitualOverlay(engine, textures);

    this.addChild(
      this.arenaEngine.sprite,
      this.arenaEngine.hdSprite,
      this.arenaEngine.pfxSprite,
      this.arenaHudLayer,
      this.tableLayer,
      this.sidebarLayer,
      this.tallyLayer,
      this.motionLayer,
      this.fxLayer,
      this.dragLayer,
      this.curtainLayer,
      this.modalLayer,
      this.ascendRitual,
    );
  }

  enter(): void {
    this.lastCast = null;
    this.arenaEngine.action = null;
    this.arenaEngine.still = null;
    this.busy = false;
    this.inMotion = false;
    this.hiddenDieIds.clear();
    this.formulaOverride = null;
    this.noteOverride = null;
    this.lowPoolWarned = false;
    this.hudEnemyHpOverride = null;
    this.hudEnemyTrailHp = null;
    this.hudPlayerHpOverride = null;
    this.cancelDrag();
    this.clearMotionDice();
    this.ascendRitual.cancel();
    this.cupSprite.visible = false;
    this.tallyActive = false;
    this.tallyLayer.visible = false;
    this.finalWrap.visible = false;
    soundEngine.stopFireLoop(true);
    this.castBanner.removeChildren();
    this.hitBanner.removeChildren();
    this.curtainLayer.removeChildren();
    this.arenaCurtain.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.curtainTimer = 0;
    this.pendingRefineIdx = null;
    this.pendingRefineN = null;
    this.pendingReplaceOfferIdx = null;
    this.shopInspect = null;
    this.inspectCharmId = null;
    this.syncArenaMeta();
    const st = this.engine.currentStage();
    if (st.stageNum === 1) this.shownBossBriefStage = null;
    soundEngine.setScene(st.sceneId);
    if (!this.engine.run.pickedOpening) {
      if (!hasSeenTutorial()) {
        this.tutorialStep = 0;
        this.tutorialOnDone = () => {
          this.modal = 'opening';
          this.rebuild();
        };
        this.modal = 'tutorial';
      } else {
        this.modal = 'opening';
      }
    } else if (this.engine.run.shop) {
      this.modal = 'shop';
    } else if (
      st.boss &&
      st.affixes.length > 0 &&
      this.engine.battle.phase !== 'cleared' &&
      this.engine.battle.phase !== 'lost' &&
      this.shownBossBriefStage !== st.stageNum
    ) {
      this.shownBossBriefStage = st.stageNum;
      this.modal = 'boss_brief';
    } else {
      this.modal = null;
    }
    this.rebuild();
  }

  /** 供 ?qa= 自动视觉自检：直接切到高风险视觉态（高热双焰/黑市/40关BOSS/妖王弹窗）做像素级验收，不影响正常游玩 */
  applyQaPreview(mode: string): void {
    // 审核台使用启动时的临时角色，不通过 startNewRun 写入正式存档。
    this.engine.run.characterId = 'xuanfu';
    this.engine.run.pickedOpening = true;
    // 定稿对照用初始局与首次黑市。只设置预览数据，复用正常的绘制与交互。
    if (mode === 'seed' || mode === 'shop_start') {
      const run = this.engine.run;
      run.charms = mode === 'seed' ? [5] : [0];
      if (mode === 'shop_start') {
        run.coins = 66;
        run.stageIndex = 2;
        run.shop = {
          charms: [2, 3, 1].map(id => ({ id, sold: false, price: CHARMS[id].cost })),
          curios: [
            { kind: 'scroll', id: 1, sold: false },
            { kind: 'relic', id: 3, sold: false },
            { kind: 'scroll', id: 4, sold: false },
          ],
          refreshes: 0, refreshCost: 4, healedThisShop: false, quenchUsed: false,
        };
      }
      this.engine.battle = this.engine.createBattleState(run.stageIndex);
      this.enter();
      return;
    }
    this.engine.run.coins = 58;
    this.engine.run.charms = [0, 9];
    this.engine.run.bag = 1;
    this.engine.run.levels = [2, 1, 0, 1, 0, 0];
    this.engine.run.extraDice = [
      { id: 'sp-1', el: '火', n: 6, mark: '仙', origin: '星河骰炼化' },
      { id: 'sp-2', el: '金', n: 5, mark: '玄', origin: '乾坤骰炼化' },
    ];
    this.enter();
    if (mode === 'shop' || mode === 'shop4' || mode.startsWith('ascend_')) {
      this.engine.run.coins = 72;
      this.engine.run.charms = mode === 'ascend_luck' || mode === 'ascend_info' ? [0, 18, 9] : [0, 15, 9];
      if (this.engine.run.charms.includes(15)) this.engine.run.charmMeta[15] = { level: 1 }; // 已升品伪金·万法归宗
      this.engine.run.shopCharmSlots = mode === 'shop4' ? 4 : 3;
      this.engine.openShop();
      const baseOffers = [
        { id: 9, sold: false, ascendEl: '火' as ElementType, price: CHARMS[9].cost }, // 轨 A：同名重逢摇骰升伪神红
        { id: 8, sold: false, ascended: true, price: pseudoPrice(CHARMS[8].cost) }, // 轨 B：稀世伪神红直出(×2.0)
        { id: 0, sold: false, ascendEl: '木' as ElementType, price: CHARMS[0].cost }, // 轨 A：同名凡品摇骰升伪紫
      ];
      if (mode === 'shop4') {
        baseOffers.push({ id: 4, sold: false, ascended: true, price: pseudoPrice(CHARMS[4].cost) }); // 第 4 格稀世伪金
      }
      this.engine.run.shop!.charms = baseOffers;
      this.engine.run.shop!.curios = [
        { kind: 'scroll', id: 0, sold: false },
        { kind: 'scroll', id: 1, sold: false },
        { kind: 'scroll', id: 3, sold: true },
        { kind: 'relic', id: 0, sold: false },
      ];
      this.engine.run.shopSlots = 4;
      if (mode === 'ascend_info') {
        this.shopInspect = { kind: 'charm', offerIndex: 0 };
        this.modal = 'shop_info';
        this.rebuild();
      } else if (mode === 'ascend_cup' || mode === 'ascend_luck' || mode === 'ascend_ok' || mode === 'ascend_fail') {
        this.modal = 'shop';
        this.rebuild();
        const offer = this.engine.run.shop!.charms[0];
        const def = CHARMS[offer.id];
        const spec = ascendRitualSpec(def.tier, resolveOfferAscendEl(offer), this.engine.run);
        const qaSub = mode === 'ascend_cup' ? 'cup' : mode === 'ascend_luck' ? 'luck_cup' : mode === 'ascend_ok' ? 'evo_ok' : 'evo_fail';
        this.ascendRitual.showQaPreview(qaSub, offer.id, spec);
      } else {
        this.modal = 'shop';
        this.rebuild();
      }
    } else if (mode === 'shop_hands' || mode === 'shop_pool') {
      this.engine.openShop();
      this.shopRefTab = mode === 'shop_pool' ? 'pool' : 'hands';
      this.modal = 'shop_pool';
      this.rebuild();
    } else if (mode === 'boss' || mode === 'boss_brief' || mode === 'boss6' || mode === 'boss6_brief' || mode === 'boss24_brief') {
      const idx = mode === 'boss6' || mode === 'boss6_brief' ? 5 : mode === 'boss24_brief' ? 23 : 39;
      if (mode === 'boss_brief' || mode === 'boss') this.engine.run.realm = 3;
      this.engine.battle = this.engine.createBattleState(idx);
      this.shownBossBriefStage = this.engine.currentStage().stageNum;
      this.modal = mode === 'boss_brief' || mode === 'boss6_brief' || mode === 'boss24_brief' ? 'boss_brief' : null;
      this.rebuild();
    } else if (mode === 'cursed_dice') {
      // 实机验收两种黑焰骰同台混排（幽冥黑气马赛克骰 + 墨煞吞行漆黑墨骰）
      this.engine.battle = this.engine.createBattleState(23);
      this.shownBossBriefStage = 24;
      this.modal = null;
      this.engine.seedDice();
      this.engine.rollFresh(Date.now());
      this.engine.battle.keep = [
        { id: 'k1', el: '火', n: 6 },
        { id: 'k2', el: '水', n: 5 },
        { id: 'k3', el: '木', n: 4 },
      ];
      this.engine.battle.fresh = [
        { id: 'f1', el: '金', n: 4, blinded: true, blindedMode: 'pips' },
        { id: 'f2', el: '木', n: 3, blinded: true, blindedMode: 'pips' },
        { id: 'f3', el: '火', n: 6, blinded: true, blindedMode: 'elem' },
        { id: 'f4', el: '土', n: 2, blinded: true, blindedMode: 'elem' },
        { id: 'f5', el: '水', n: 5 },
      ];
      this.engine.battle.selected = ['k1', 'f1', 'f3'];
      this.rebuild();
    } else if (mode === 'flames' || mode === 'final') {
      this.modal = null;
      this.engine.seedDice();
      this.engine.rollFresh(Date.now());
      this.engine.battle.keep = [
        { id: 'k1', el: '金', n: 2 },
        { id: 'k2', el: '木', n: 4 },
        { id: 'k3', el: '土', n: 3 },
      ];
      this.engine.battle.fresh = [
        { id: 'f1', el: '火', n: 6 },
        { id: 'f2', el: '水', n: 5 },
        { id: 'f3', el: '金', n: 1 },
        { id: 'f4', el: '火', n: 3 },
        { id: 'f5', el: '水', n: 2 },
      ];
      this.engine.battle.selected = ['f1', 'f2', 'k2', 'k3', 'k1'];
      this.tallyActive = true;
      this.tallyLayer.visible = true;
      this.rebuild();
      // 5 颗五行骰全部亮起对应元素色高饱和点数高亮，便于一次验收五色发光
      this.castDiceNodes.forEach((item) => {
        const sh = item.node.getChildByLabel('shine');
        const re = item.node.getChildByLabel('resin') as Sprite | null;
        if (sh) { sh.visible = true; sh.alpha = 1; if (re) re.tint = 0xc8c0b4; }
      });
      // 在 5 颗出骰下方渲染三段分色牌型灯条（两个阶段都可见）
      const hb = this.buildHandBreakdownBar('顺子', '五行齐全', '+2倍', true);
      this.tableLayer.addChild(hb);

      if (mode === 'flames') {
        // 阶段 1：顶部主舞台展示高热双焰「156 × 15」（终伤大数字尚未出现）
        this.chipsWrap.visible = true;
        this.multWrap.visible = true;
        this.crossSp.visible = true;
        this.finalWrap.visible = false;
        this.chipsFlame.cols = digitProfile('156');
        this.chipsFlame.target = 0.88;
        this.chipsFlame.cur = 0.88;
        this.chipsNumSp.texture = getChunkyTexture('156', { scale: 4, outline: '#2e1905', shadow: '#4d2b0b', depth: 3, top: '#fff6cf', mid: '#f2c65e', bot: '#c4852b' });
        this.chipsFlameSp.scale.set(4);
        this.chipsFlameSp.position.set(24, 0);
        this.chipsInner.scale.set(1.22);

        this.multFlame.cols = digitProfile('15');
        this.multFlame.target = 0.88;
        this.multFlame.cur = 0.88;
        this.multNumSp.texture = getChunkyTexture('15', { scale: 4, outline: '#330a0a', shadow: '#571414', depth: 3, top: '#ffe4d4', mid: '#e66855', bot: '#b0332e' });
        this.multFlameSp.scale.set(4);
        this.multFlameSp.position.set(-24, 0);
        this.multInner.scale.set(1.24);
      } else {
        // 阶段 2：双焰撞击消散后，顶部同一位置原地炸出终伤大数字与招式铭牌
        this.chipsWrap.visible = false;
        this.multWrap.visible = false;
        this.crossSp.visible = false;
        this.chipsFlame.target = 0;
        this.multFlame.target = 0;
        this.showFinalDamageBanner(2340, 4);
        this.showCastBanner(4);
        this.showHitDamageNumber(2340, 4);
        this.buildArenaHudOnly();
      }
    } else if (mode === 'fx' || mode.startsWith('fx_snap') || mode.startsWith('fx_still')) {
      // 玄符道 7 档全新符箓技能 + PixelFX 4/5/6 档大招样板互动验收台 / 静态定格截屏模式
      const params = new URLSearchParams(window.location.search);
      if (params.has('realm')) {
        this.engine.run.realm = Math.max(0, Math.min(3, Math.trunc(Number(params.get('realm'))) || 0)) as 0 | 1 | 2 | 3;
      } else {
        // 默认用化神/元婴高阶实绘形态展示大招，方便直观看高清角色 + PixelFX 像素大招协同效果
        this.engine.run.realm = 2;
      }
      this.arenaEngine.usePixelFxUlts = params.get('pfx') !== '0';
      this.engine.battle = this.engine.createBattleState(5); // 忘川渡口 BOSS 场景，方便观感
      this.shownBossBriefStage = 6;
      this.modal = null;
      this.rebuild();

      if (mode.startsWith('fx_still')) {
        const tier = Math.max(4, Math.min(6, Number(mode.replace('fx_still', '')) || 6));
        const baseNow = 10000;
        this.arenaEngine.still = { start: baseNow, duration: 1000, tier };
        this.arenaEngine.action = null;
        this.arenaEngine.qaFreezeNow = baseNow + 680;
        this.showCastBanner(tier, true);
        this.arenaEngine.render(baseNow + 680);
      } else if (mode.startsWith('fx_snap')) {
        const raw = mode.replace('fx_snap', '');
        const hitPhase = raw.endsWith('b');
        const tier = Math.max(0, Math.min(6, Number(raw.replace('b', '')) || 0));
        const baseNow = 10000;
        const offsetMs = params.has('at') ? Math.max(0, Number(params.get('at')) || 0) : hitPhase ? HIT_MS + 50 : RELEASE_MS + 120;
        this.arenaEngine.still = null;
        this.arenaEngine.action = { start: baseNow, counter: params.get('counter') === '1', tier, foeId: this.engine.currentStage().foeId };
        this.arenaEngine.qaFreezeNow = baseNow + offsetMs;
        this.showCastBanner(tier, false);
        this.arenaEngine.render(baseNow + offsetMs);
      } else {
        // 互动试演台：点击任意 0~6 档实时播放时停 + PixelFX 大招样板，并可一键切换 PixelFX / 旧版特效 & 境界对比
        this.buildFxShowcaseBar();
      }
    } else if (mode === 'hero') {
      // 独立角色动画与四阶技能进化审核台（?qa=hero；支持 &realm=0..3&pose=idle|cast|hurt&spell=0..6&scene=0..7&ghost=1&snap=1）
      const params = new URLSearchParams(window.location.search);
      const initRealm = Math.max(0, Math.min(3, Math.trunc(Number(params.get('realm'))) || 0)) as 0 | 1 | 2 | 3;
      const initPose = params.get('pose') || 'idle';
      const initScene = params.has('scene') ? Math.max(0, Math.min(7, Number(params.get('scene')) || 0)) : 5;
      const initSpell = params.has('spell') ? Math.max(0, Math.min(6, Number(params.get('spell')) || 0)) : null;
      const isSnap = params.get('snap') === '1';

      this.engine.run.characterId = 'xuanfu';
      this.engine.run.realm = initRealm;
      this.engine.battle = this.engine.createBattleState(5); // 忘川渡口默认实景
      this.shownBossBriefStage = 6;
      this.modal = null;

      this.heroReviewActive = true;
      this.heroReviewSceneId = initScene;
      this.heroReviewSlowMo = false;
      this.heroReviewVirtualNow = performance.now();

      this.arenaEngine.useRealmHero = true;
      this.arenaEngine.realmTier = initRealm;
      this.arenaEngine.sceneId = initScene;
      this.arenaEngine.forceCastPose = initPose === 'cast';
      this.arenaEngine.forceHurt = initPose === 'hurt' ? 0.85 : 0;
      this.arenaEngine.showOldGhost = params.get('ghost') === '1';
      this.arenaEngine.qaFreezeNow = null;
      this.arenaEngine.still = null;
      this.arenaEngine.action = null;

      this.rebuild();

      if (initSpell !== null && isSnap) {
        const baseNow = 10000;
        const offsetMs = params.has('at') ? Math.max(0, Number(params.get('at')) || 0)
          : params.get('phase') === 'hit' ? HIT_MS + 50 : params.get('phase') === 'still' ? 680 : RELEASE_MS;
        if (params.get('phase') === 'still' && initSpell >= 4) {
          this.arenaEngine.still = { start: baseNow, duration: 1000, tier: initSpell };
        } else {
          this.arenaEngine.action = { start: baseNow, counter: params.get('counter') === '1', tier: initSpell, foeId: this.engine.currentStage().foeId };
        }
        this.arenaEngine.qaFreezeNow = baseNow + offsetMs;
        this.showCastBanner(initSpell, params.get('phase') === 'still' && initSpell >= 4);
        this.arenaEngine.render(baseNow + offsetMs);
        this.buildHeroReviewBar();
      } else if (initSpell !== null) {
        this.triggerHeroReviewSpell(initSpell);
      } else {
        this.buildHeroReviewBar();
      }
    } else if (mode === 'clear_small') {
      // 小关过关验收态：上方对战区降下黑幕 + 下方可见骰子化灰消散定格（含漂浮飞灰粒子）
      this.engine.run.realm = 2; // 元婴期顺带验血条与高清角色对齐
      this.engine.battle = this.engine.createBattleState(1); // 第 2 关普通小关
      this.modal = null;
      this.engine.seedDice();
      this.engine.rollFresh(Date.now());
      this.engine.battle.keep = [
        { id: 'k1', el: '金', n: 5 },
        { id: 'k2', el: '木', n: 4 },
        { id: 'k3', el: '水', n: 3 },
      ];
      this.engine.battle.fresh = [
        { id: 'f1', el: '火', n: 6 },
        { id: 'f2', el: '土', n: 5 },
        { id: 'f3', el: '金', n: 2 },
        { id: 'f4', el: '火', n: 4 },
        { id: 'f5', el: '木', n: 6 },
      ];
      this.engine.battle.selected = ['k1', 'k2', 'f1', 'f2', 'f4'];
      this.engine.battle.enemyHP = 0;
      this.engine.battle.phase = 'cleared';
      this.engine.battle.receipt = { base: 8, bonus: 3, bossBonus: 0, nextHpHalf: 10, healedHalf: 2 };
      this.rebuild();

      // 冻结盘面所有可见骰于「化灰消散中段」以直观验收灰化与飞灰上升效果
      const allVis = [...this.castDiceNodes, ...this.holdDiceNodes, ...this.freshDiceNodes];
      allVis.forEach((item, idx) => {
        const resin = item.node.getChildByLabel('resin') as Sprite | null;
        if (!resin) {
          item.node.alpha = 0.28;
          return;
        }
        const p = 0.42 + (idx % 3) * 0.14;
        const cm = new ColorMatrixFilter();
        this.setAshColorMatrix(cm, p);
        item.node.filters = [cm];
        const ov = new Graphics();
        this.drawAshErosionOverlay(ov, p, this.dieAnimSeed(item.dieId));
        item.node.addChild(ov);
        item.node.position.set(item.cx + p * 12, item.cy - p * 16);
        item.node.scale.set(lerp(1, 0.86, p * p));
        item.node.alpha = lerp(1, 0.32, p);
        this.spawnAshDust(item.cx + p * 8, item.cy - p * 10, 14, 34);
      });

      // 上方对战区独立黑幕预览
      const a = ZONES.arena;
      const cx = a.x + a.w * 0.5;
      const cy = a.y + a.h * 0.5;
      const st = this.engine.currentStage();
      const root = new Container();
      const bg = new Graphics();
      bg.rect(a.x, a.y, a.w, a.h).fill({ color: 0x050a11, alpha: 0.9 });
      bg.rect(cx - 250, a.y + 42, 500, 2).fill({ color: 0xe6b458, alpha: 0.75 });
      bg.rect(cx - 250, a.y + a.h - 46, 500, 2).fill({ color: 0xe6b458, alpha: 0.55 });
      bg.rect(a.x, a.y + a.h - 3, a.w, 3).fill({ color: 0x8a754c, alpha: 0.85 });
      const title = makeText(`第 ${st.stageNum} 局 · 驱邪破阵`, 34, 0xffe6a1, { bold: true, stroke: 0x3b1e0e });
      title.anchor.set(0.5);
      title.position.set(cx, a.y + 84);
      const sub = makeText(`已驱除 ${st.name}`, 17.5, 0x9ec8be, { bold: true });
      sub.anchor.set(0.5);
      sub.position.set(cx, a.y + 124);
      const purse = new Container();
      purse.position.set(cx, cy + 16);
      const pg = new Graphics();
      drawStonePanel(pg, -280, -40, 560, 80, { fill: 0x131d24, border: 0xd9aa52, alpha: 0.95 });
      pg.rect(-12, -24, 1.5, 48).fill({ color: 0x3d515c });
      const coinSp = new Sprite(art('coin'));
      coinSp.anchor.set(0.5);
      fitSprite(coinSp, 44, 44);
      coinSp.position.set(-228, 0);
      const numSp = new Sprite(
        getChunkyTexture('69', { scale: 3.5, outline: '#2e1905', top: '#fff6cf', mid: '#ffe082', bot: '#c4852b' }),
      );
      numSp.anchor.set(1, 0.5);
      numSp.position.set(-108, 0);
      const gainSp = new Sprite(
        getChunkyTexture('+11', { scale: 2.8, outline: '#0c3526', top: '#e4fff0', mid: '#7cf2bb', bot: '#2ea67a' }),
      );
      gainSp.anchor.set(0, 0.5);
      gainSp.position.set(-94, 0);
      const rLine1 = makeText('过关 +8   ·   余血 +3', 16, 0xefe0ba, { bold: true });
      rLine1.position.set(12, -22);
      const rLine2 = makeText('战后调息：气血 5 / 5', 14.5, 0x89d6b8);
      rLine2.position.set(12, 6);
      purse.addChild(pg, coinSp, numSp, gainSp, rLine1, rLine2);
      const hint = makeText('即将自动进入下一关…   （点击对战区可立即跳过）', 14.5, 0xc7ba99);
      hint.anchor.set(0.5);
      hint.position.set(cx, a.y + a.h - 24);
      root.addChild(bg, title, sub, purse, hint);
      this.curtainLayer.addChild(root);
    } else if (mode === 'result_boss' || mode === 'result_final' || mode === 'result_lost') {
      // 全屏透明黑幕 + 图表化 BOSS / 终极 / 落败结算页视觉验收态
      const isFinal = mode === 'result_final';
      const isLost = mode === 'result_lost';
      this.engine.run.realm = isFinal ? 3 : 2;
      this.engine.run.coins = 86;
      this.engine.run.bestHit = 5420;
      const stageIdx = isFinal ? 39 : 5;
      this.engine.battle = this.engine.createBattleState(stageIdx);
      this.shownBossBriefStage = this.engine.currentStage().stageNum;

      const sampleHands: Array<{
        total: number;
        pName: string;
        eName: string;
        dice: Array<[ElementType, number]>;
      }> = isLost
        ? [
            { total: 780, pName: '两对', eName: '三同火', dice: [['火', 5], ['火', 5], ['火', 2], ['金', 2], ['水', 4]] },
            { total: 1460, pName: '葫芦', eName: '无', dice: [['金', 6], ['木', 6], ['火', 6], ['土', 3], ['水', 3]] },
            { total: 1920, pName: '顺子', eName: '五行齐全', dice: [['金', 2], ['木', 3], ['水', 4], ['火', 5], ['土', 6]] },
            { total: 1120, pName: '三条', eName: '三同金', dice: [['金', 4], ['金', 4], ['金', 1], ['火', 4], ['土', 2]] },
          ]
        : [
            { total: 960, pName: '三条', eName: '三同火', dice: [['火', 6], ['火', 6], ['火', 3], ['金', 6], ['木', 2]] },
            { total: 2180, pName: '顺子', eName: '五行齐全', dice: [['金', 2], ['木', 3], ['水', 4], ['火', 5], ['土', 6]] },
            { total: 1640, pName: '葫芦', eName: '三同水', dice: [['水', 5], ['水', 5], ['水', 2], ['火', 5], ['金', 2]] },
            { total: 5420, pName: '五同点', eName: '五行齐全', dice: [['金', 6], ['木', 6], ['水', 6], ['火', 6], ['土', 6]] },
            { total: 2890, pName: '四同点', eName: '四同火', dice: [['火', 6], ['火', 6], ['火', 6], ['火', 3], ['金', 6]] },
          ];

      this.engine.handHistory = sampleHands.map((sh, i) => ({
        kept: [],
        fresh: [],
        dice: sh.dice.map(([el, n], j) => ({ id: `qa-${i}-${j}`, el, n })),
        score: {
          pName: sh.pName,
          pScore: 80,
          pMult: 6,
          eName: sh.eName,
          eScore: 40,
          eMult: 3,
          pipScore: 24,
          pipIndices: [0, 1, 2, 3, 4],
          combo: sh.eName !== '无',
          bonus: 2,
          chips: 180,
          mult: Math.max(4, Math.round(sh.total / 180)),
          xMult: 1,
          total: sh.total,
          dieBonuses: {},
          markChips: 0,
          markMult: 0,
          markXMult: 1,
          spellMult: 1,
          chain: 1,
          nextShuangxiu: 0,
          grewShuangxiu: false,
          effects: [],
        },
        nextKeep: [],
        enemyHP: 0,
        hpHalf: isLost ? 0 : 8,
      }));
      this.engine.battle.used = sampleHands.length;
      this.engine.battle.damage = sampleHands.reduce((s, h) => s + h.total, 0);
      this.engine.battle.enemyMaxHP = isLost ? this.engine.battle.damage + 2150 : Math.max(3880, this.engine.battle.damage - 1420);
      this.engine.battle.enemyHP = isLost ? 2150 : 0;
      this.engine.battle.hpHalf = isLost ? 0 : 8;
      this.engine.battle.phase = isLost ? 'lost' : 'cleared';
      this.engine.battle.receipt = isLost ? null : { base: 14, bonus: 6, bossBonus: 12, nextHpHalf: 10, healedHalf: 2 };
      this.modal = 'result';
      this.rebuild();
    }
  }

  private cancelPreview(): void {
    this.arenaEngine.qaFreezeNow = null;
    this.previewRequest++;
    this.previewStill = false;
  }

  private async triggerHeroReviewSpell(tier: number): Promise<void> {
    this.cancelPreview();
    const id = this.previewRequest;
    if (this.engine.run.characterId === 'xuanfu') await prepareBattleMotion(this.engine.run.realm);
    if (id !== this.previewRequest) return;
    this.arenaEngine.qaFreezeNow = null;
    this.arenaEngine.still = null;
    this.arenaEngine.action = null;
    this.arenaEngine.forceCastPose = false;
    this.arenaEngine.forceHurt = 0;

    const now = this.heroReviewActive ? this.heroReviewVirtualNow : performance.now();
    if (tier >= 4) {
      const freezeDur = [1150, 1360, 1580][tier - 4] ?? 1150;
      this.showCastBanner(tier, true);
      this.arenaEngine.still = { start: now, duration: freezeDur, tier };
      soundEngine.sample('freeze', 0.65, 1);
      this.previewStill = true;
    } else {
      this.showCastBanner(tier, false);
      this.arenaEngine.action = { start: now, counter: false, tier, foeId: this.engine.currentStage().foeId };
    }
    if (this.heroReviewActive) this.buildHeroReviewBar();
  }

  private buildHeroReviewBar(): void {
    if (this.heroReviewBar) {
      this.heroReviewBar.parent?.removeChild(this.heroReviewBar);
      this.heroReviewBar.destroy({ children: true });
      this.heroReviewBar = null;
    }

    const bar = new Container();
    this.heroReviewBar = bar;
    const m = ZONES.table;
    const bw = m.w - 32;
    const bh = 252;
    const bx = m.x + 16;
    const by = m.y + 72;
    const bg = new Graphics();
    drawStonePanel(bg, bx, by, bw, bh, { fill: 0x0f1820, border: PALETTE.goldMid });
    bar.addChild(bg);

    const realmNames = ['炼气', '筑基', '元婴', '化神'] as const;
    const sceneNames = ['山门夜色', '荒原鬼道', '古刹禅林', '血色祠堂', '红月荒村', '忘川渡口', '倒悬天宫', '幽冥鬼殿'];
    const curRealm = Math.max(0, Math.min(3, this.arenaEngine.realmTier));
    const isCastingSpell = Boolean(this.arenaEngine.action || this.arenaEngine.still);
    const poseLabel = this.arenaEngine.forceCastPose
      ? '施法定格'
      : this.arenaEngine.forceHurt > 0
        ? '受击震颤'
        : isCastingSpell
          ? '招式演出'
          : '待机呼吸';
    const curScene = this.arenaEngine.sceneId;

    const title = makeText(
      `四阶形态与技能独立审核台  ·  当前：${realmNames[curRealm]}期 / ${poseLabel} / ${sceneNames[curScene] || `秘境${curScene}`} / ${this.arenaEngine.useRealmHero ? '四境精灵 · 2 秒施法' : '旧版 tao.png 对比'}`,
      16.5,
      PALETTE.goldBright,
      { bold: true },
    );
    title.position.set(bx + 20, by + 14);
    bar.addChild(title);

    const sub = makeText(
      '选择境界和招式查看动作。第 0.70 秒出招，第 1.08 秒命中，第 2 秒回到待机。高阶招式另有时停。',
      12.5,
      PALETTE.textMuted,
    );
    sub.position.set(bx + 20, by + 40);
    bar.addChild(sub);

    // 第 1 行：4 境界切换
    const rW = Math.floor((bw - 40 - 3 * 10) / 4);
    const rSub = ['拂尘起势 · 灵符破煞', '流风绕身 · 青风万符', '高清金丹星环 · 贯穿天雷', '高清背轮仙山 · 移山压顶'];
    for (let r = 0; r < 4; r++) {
      const active = curRealm === r;
      const btn = createButton({
        w: rW,
        h: 50,
        label: `${['一', '二', '三', '四'][r]}阶 · ${realmNames[r]}期`,
        subLabel: rSub[r],
        gold: active,
        accent: active ? PALETTE.goldBright : r === 3 ? 0xffd25e : r === 2 ? 0x62d9ff : PALETTE.jade,
        fontSize: 15,
        rivets: false,
        onClick: () => {
          this.cancelPreview();
          this.engine.run.realm = r as 0 | 1 | 2 | 3;
          this.arenaEngine.realmTier = r;
          this.arenaEngine.qaFreezeNow = null;
          this.arenaEngine.still = null;
          this.arenaEngine.action = null;
          this.buildArenaHudOnly();
          this.buildHeroReviewBar();
        },
      });
      btn.position.set(bx + 20 + r * (rW + 10), by + 64);
      bar.addChild(btn);
    }

    // 第 2 行：姿势 / 对比 / 夜景 / 慢放 控制
    const controls: Array<{ label: string; active: boolean; accent?: number; onClick: () => void }> = [
      {
        label: '待机呼吸',
        active: !this.arenaEngine.forceCastPose && this.arenaEngine.forceHurt === 0 && !isCastingSpell,
        accent: PALETTE.jade,
        onClick: () => {
          this.cancelPreview();
          this.arenaEngine.action = null;
          this.arenaEngine.still = null;
          this.arenaEngine.forceCastPose = false;
          this.arenaEngine.forceHurt = 0;
          this.buildHeroReviewBar();
        },
      },
      {
        label: '施法定格',
        active: this.arenaEngine.forceCastPose,
        accent: PALETTE.cyan,
        onClick: () => {
          this.cancelPreview();
          this.arenaEngine.action = null;
          this.arenaEngine.still = null;
          this.arenaEngine.forceCastPose = true;
          this.arenaEngine.forceHurt = 0;
          this.buildHeroReviewBar();
        },
      },
      {
        label: '受击震颤',
        active: this.arenaEngine.forceHurt > 0,
        accent: 0xff6b72,
        onClick: () => {
          this.cancelPreview();
          this.arenaEngine.action = null;
          this.arenaEngine.still = null;
          this.arenaEngine.forceCastPose = false;
          this.arenaEngine.forceHurt = this.arenaEngine.forceHurt > 0 ? 0 : 0.85;
          this.buildHeroReviewBar();
        },
      },
      {
        label: `旧版虚影：${this.arenaEngine.showOldGhost ? '开' : '关'}`,
        active: this.arenaEngine.showOldGhost,
        accent: 0xc89eff,
        onClick: () => {
          this.arenaEngine.showOldGhost = !this.arenaEngine.showOldGhost;
          this.buildHeroReviewBar();
        },
      },
      {
        label: this.arenaEngine.useRealmHero ? '⇄ 看旧版 tao' : '⇄ 看新版四阶',
        active: !this.arenaEngine.useRealmHero,
        accent: PALETTE.amber,
        onClick: () => {
          this.arenaEngine.useRealmHero = !this.arenaEngine.useRealmHero;
          this.buildHeroReviewBar();
        },
      },
      {
        label: '⇄ 切换夜景',
        active: false,
        accent: PALETTE.cyan,
        onClick: () => {
          const next = ((this.heroReviewSceneId ?? this.arenaEngine.sceneId) + 1) % 8;
          this.heroReviewSceneId = next;
          this.arenaEngine.sceneId = next;
          this.buildHeroReviewBar();
        },
      },
      {
        label: `慢放：${this.heroReviewSlowMo ? '0.35×' : '1.0×'}`,
        active: this.heroReviewSlowMo,
        accent: 0xf7a3ff,
        onClick: () => {
          this.heroReviewSlowMo = !this.heroReviewSlowMo;
          this.buildHeroReviewBar();
        },
      },
    ];

    const cW = Math.floor((bw - 40 - (controls.length - 1) * 8) / controls.length);
    controls.forEach((ctrl, idx) => {
      const cb = createButton({
        w: cW,
        h: 36,
        label: ctrl.label,
        gold: ctrl.active,
        accent: ctrl.accent,
        fontSize: 12.5,
        rivets: false,
        onClick: ctrl.onClick,
      });
      cb.position.set(bx + 20 + idx * (cW + 8), by + 126);
      bar.addChild(cb);
    });

    // 第 3 行：7 档招式试演（按当前选定境界叠加专属进化演出！）
    const sW = Math.floor((bw - 40 - 6 * 8) / 7);
    for (let tier = 0; tier <= 6; tier++) {
      const name = spellNameFor('xuanfu', tier);
      const sb = createButton({
        w: sW,
        h: 64,
        label: `${tier}档 · ${name}`,
        subLabel: tier >= 6 ? '超必杀 · 时停' : tier >= 4 ? '必杀 · 时停' : `${realmNames[curRealm]}进化`,
        gold: tier >= 4,
        accent: tier >= 6 ? 0xf7a3ff : tier >= 4 ? PALETTE.goldMid : PALETTE.jade,
        fontSize: 13.5,
        rivets: false,
        onClick: () => this.triggerHeroReviewSpell(tier),
      });
      sb.position.set(bx + 20 + tier * (sW + 8), by + 174);
      bar.addChild(sb);
    }

    this.tableLayer.addChild(bar);
  }

  private buildFxShowcaseBar(): void {
    const bar = new Container();
    const m = ZONES.table;
    const bw = m.w - 40;
    const bh = 166;
    const bx = m.x + 20;
    const by = m.y + 130;
    const bg = new Graphics();
    drawStonePanel(bg, bx, by, bw, bh, { fill: 0x111a22, border: PALETTE.goldMid });
    bar.addChild(bg);

    const realmNames = ['炼气', '筑基', '元婴', '化神'] as const;
    const pfxBadge = this.arenaEngine.usePixelFxUlts ? '⚡ PixelFX 全 7 档统一像素特效（0~6档）' : '旧版矢量特效（对比）';
    const modeLabel = () =>
      `特效验收台 · ${this.engine.run.characterId === 'xuanfu' ? `玄符道·${realmNames[this.engine.run.realm]} · ${pfxBadge}` : '灵光刃（原版 7 档剑阵）'}`;
    const title = makeText(modeLabel(), 16, PALETTE.goldBright, { bold: true });
    title.position.set(bx + 20, by + 17);
    bar.addChild(title);

    const pfxToggleBtn = createButton({
      w: 220,
      h: 34,
      label: this.arenaEngine.usePixelFxUlts ? '⚡ 当前：PixelFX（点切旧版）' : '○ 当前：旧版（点切 PixelFX）',
      gold: this.arenaEngine.usePixelFxUlts,
      accent: this.arenaEngine.usePixelFxUlts ? PALETTE.goldBright : PALETTE.ironEdge,
      fontSize: 13,
      rivets: false,
      onClick: () => {
        this.cancelPreview();
        this.arenaEngine.usePixelFxUlts = !this.arenaEngine.usePixelFxUlts;
        this.arenaEngine.still = null;
        this.arenaEngine.action = null;
        this.rebuild();
        this.buildFxShowcaseBar();
      },
    });
    pfxToggleBtn.position.set(bx + bw - 588, by + 12);
    bar.addChild(pfxToggleBtn);

    const realmBtn = createButton({
      w: 138,
      h: 34,
      label: `境界：${realmNames[this.engine.run.realm]} ↻`,
      accent: PALETTE.jade,
      fontSize: 13,
      rivets: false,
      onClick: () => {
        this.cancelPreview();
        this.arenaEngine.still = this.arenaEngine.action = null;
        this.engine.run.realm = ((this.engine.run.realm + 1) % 4) as 0 | 1 | 2 | 3;
        this.syncArenaMeta();
        this.rebuild();
        this.buildFxShowcaseBar();
      },
    });
    realmBtn.position.set(bx + bw - 358, by + 12);
    bar.addChild(realmBtn);

    const toggleBtn = createButton({
      w: 190,
      h: 34,
      label: '⇄ 玄符 / 剑修 对比',
      accent: PALETTE.cyan,
      fontSize: 13,
      rivets: false,
      onClick: () => {
        this.cancelPreview();
        this.arenaEngine.still = this.arenaEngine.action = null;
        this.engine.run.characterId = this.engine.run.characterId === 'xuanfu' ? 'lingguang' : 'xuanfu';
        this.syncArenaMeta();
        this.rebuild();
        this.buildFxShowcaseBar();
      },
    });
    toggleBtn.position.set(bx + bw - 210, by + 12);
    bar.addChild(toggleBtn);

    const btnW = Math.floor((bw - 44 - 6 * 10) / 7);
    for (let tier = 0; tier <= 6; tier++) {
      const name = spellNameFor(this.engine.run.characterId, tier);
      const b = createButton({
        w: btnW,
        h: 72,
        label: `${tier}档 · ${name}`,
        subLabel: tier >= 6 ? '超必杀 · 时停' : tier >= 4 ? '必杀 · 时停' : '常规招式',
        gold: tier >= 4,
        accent: tier >= 6 ? 0xf7a3ff : tier >= 4 ? PALETTE.goldMid : PALETTE.jade,
        fontSize: 14,
        rivets: false,
        onClick: () => void this.triggerHeroReviewSpell(tier),
      });
      b.position.set(bx + 22 + tier * (btnW + 10), by + 72);
      bar.addChild(b);
    }
    this.tableLayer.addChild(bar);
  }

  /** 供外部或设置页打开 4 页新手教程 */
  openTutorial(onDone?: () => void): void {
    this.tutorialStep = 0;
    this.tutorialOnDone = onDone ?? (() => {
      this.modal = !this.engine.run.pickedOpening
        ? 'opening'
        : this.engine.run.shop
          ? 'shop'
          : (this.engine.battle.phase === 'cleared' || this.engine.battle.phase === 'lost')
            ? 'result'
            : null;
      this.rebuild();
    });
    this.modal = 'tutorial';
    this.rebuild();
  }

  // ===== 精确坐标查询（统一布局与所有飞行轨迹起终点） =====
  private castSlotRect(i: number): { x: number; y: number; cx: number; cy: number; size: number } {
    const m = ZONES.middle;
    const { y: cy0, size, gap } = ZONES.castOrigin;
    const totalW = size * 5 + gap * 4;
    const startX = m.x + (m.w - totalW) * 0.5;
    const x = startX + i * (size + gap);
    return { x, y: cy0, cx: x + size * 0.5, cy: cy0 + size * 0.5, size };
  }

  private holdSlotRect(i: number): { x: number; y: number; cx: number; cy: number; size: number } {
    const m = ZONES.middle;
    const midX = m.x + m.w * 0.5;
    const size = ZONES.holdOrigin.size;
    const gap = ZONES.holdOrigin.gap;
    const startX = midX - (size * 3 + gap * 2) * 0.5;
    const x = startX + i * (size + gap);
    const y = ZONES.holdOrigin.y;
    return { x, y, cx: x + size * 0.5, cy: y + size * 0.5, size };
  }

  private freshSlotRect(i: number): { x: number; y: number; cx: number; cy: number; size: number } {
    const { x: cx0, y: cy0 } = ZONES.trayCenter;
    const size = ZONES.freshSize;
    const ringR = ZONES.freshRingR;
    const ang = -Math.PI / 2 + (i * Math.PI * 2) / 5;
    const cx = cx0 + Math.cos(ang) * ringR;
    const cy = cy0 + Math.sin(ang) * ringR;
    return { x: cx - size * 0.5, y: cy - size * 0.5, cx, cy, size };
  }

  private cupRestPos(): { x: number; y: number } {
    // anchor=(0.5, 0.65), height=338 => 几何中心位于 y - 338*0.15
    return { x: ZONES.trayCenter.x, y: ZONES.trayCenter.y + 338 * 0.15 };
  }

  private clearMotionDice(): void {
    for (let i = this.motionLayer.children.length - 1; i >= 0; i--) {
      const ch = this.motionLayer.children[i];
      if (ch !== this.cupSprite) {
        this.motionLayer.removeChild(ch);
        ch.destroy({ children: true });
      }
    }
  }

  private syncArenaMeta(): void {
    const st = this.engine.currentStage();
    this.arenaEngine.characterId = this.engine.run.characterId;
    this.arenaEngine.realmTier = this.engine.run.realm;
    if (this.visible && this.engine.run.characterId === 'xuanfu') void prepareBattleMotion(this.engine.run.realm);
    this.arenaEngine.sceneId = this.heroReviewActive && this.heroReviewSceneId !== null ? this.heroReviewSceneId : st.sceneId;
    this.arenaEngine.foeId = st.foeId;
    this.arenaEngine.endless = st.endless;
    this.arenaEngine.enemyAlive = this.engine.battle.enemyHP > 0;
    this.arenaEngine.realmLoop = Math.floor(this.engine.battle.index / 10);
  }

  showToast(msg: string, sec = 2.0): void {
    this.toastTxt.text = msg;
    const tw = Math.max(220, this.toastTxt.width + 44);
    this.toastBg.clear();
    drawStonePanel(this.toastBg, -tw * 0.5, -22, tw, 44, { fill: 0x141d24, border: 0x768a94, alpha: 0.96, rivets: false });
    this.toastWrap.visible = true;
    this.toastTimer = sec;
  }

  private addSpring(node: Container, dur: number, fn: (q: number) => void, onDone?: () => void): void {
    this.springs.push({ node, age: 0, dur, fn, onDone });
  }

  /** 进战黑屏渐显揭幕（点击「开始试炼 / 继续进度」后，对战区先呈墨黑幕布与入场题字，随后缓缓褪黑显现夜战场景） */
  playEntryReveal(): void {
    this.arenaCurtain.removeChildren().forEach((c) => c.destroy({ children: true }));
    const a = ZONES.arena;
    const st = this.engine.currentStage();
    const ch = getCharacter(this.engine.run.characterId);
    const diff = getDifficulty(this.engine.run.realm);
    const cx = a.x + a.w * 0.5;
    const cy = a.y + a.h * 0.5;

    const g = new Graphics();
    g.rect(a.x, a.y, a.w, a.h).fill({ color: 0x04080d, alpha: 0.98 });
    g.rect(cx - 230, cy - 62, 460, 1.8).fill({ color: PALETTE.goldMid, alpha: 0.72 });
    g.rect(cx - 230, cy + 62, 460, 1.8).fill({ color: PALETTE.goldMid, alpha: 0.72 });
    g.eventMode = 'static';
    g.cursor = 'pointer';
    g.on('pointerup', () => {
      if (this.curtainTimer > 0.22) this.curtainTimer = 0.22;
    });
    this.arenaCurtain.addChild(g);

    const t1 = makeText(`${ch.name}  ·  ${diff.name}试炼`, 15.5, 0x9ec8be, { bold: true });
    t1.anchor.set(0.5);
    t1.position.set(cx, cy - 36);
    const t2 = makeText(`第 ${st.stageNum} 关 · ${st.sceneName}`, 40, PALETTE.goldBright, { bold: true, stroke: 0x261507 });
    t2.anchor.set(0.5);
    t2.position.set(cx, cy + 2);
    const t3 = makeText(
      `妖邪现身：${st.name}${st.finalBoss ? ' · 终极鬼王' : st.boss ? ' · 镇境妖王' : ''}`,
      16,
      PALETTE.textCream,
    );
    t3.anchor.set(0.5);
    t3.position.set(cx, cy + 38);
    this.arenaCurtain.addChild(t1, t2, t3);

    this.arenaCurtain.alpha = 1;
    this.curtainFadeDur = 0.88;
    this.curtainTimer = 1.48; // 配合外层 0.44s 渐开，对战区先停留展示题字再优雅淡显夜战实景
  }

  /** 同秘境换关黑幕渐显（避免新怪突兀切出，从黑幕柔和浮现） */
  private triggerArenaFadeIn(stageNum: number, foeName: string): void {
    this.arenaCurtain.removeChildren().forEach((c) => c.destroy({ children: true }));
    const a = ZONES.arena;
    const cx = a.x + a.w * 0.5;
    const cy = a.y + a.h * 0.5;
    const g = new Graphics();
    g.rect(a.x, a.y, a.w, a.h).fill({ color: 0x04080d, alpha: 0.96 });
    this.arenaCurtain.addChild(g);

    const t1 = makeText(`第 ${stageNum} 局  ·  ${foeName} 现身`, 24, 0xffe4a0, { bold: true, stroke: 0x221206 });
    t1.anchor.set(0.5);
    t1.position.set(cx, cy);
    this.arenaCurtain.addChild(t1);

    this.arenaCurtain.alpha = 1;
    this.curtainFadeDur = 0.58;
    this.curtainTimer = 0.72;
  }

  private triggerRealmCurtain(sceneName: string, stageNum: number, foeName: string): void {
    this.arenaCurtain.removeChildren().forEach((c) => c.destroy({ children: true }));
    const a = ZONES.arena;
    const g = new Graphics();
    g.rect(a.x, a.y, a.w, a.h).fill({ color: 0x05090d, alpha: 0.96 });
    const cx = a.x + a.w * 0.5;
    const cy = a.y + a.h * 0.5;
    g.rect(cx - 220, cy - 58, 440, 2).fill({ color: PALETTE.goldMid, alpha: 0.8 });
    g.rect(cx - 220, cy + 56, 440, 2).fill({ color: PALETTE.goldMid, alpha: 0.8 });
    this.arenaCurtain.addChild(g);

    const t1 = makeText(`已过第 ${stageNum - 1} 关 · 踏入新境`, 16, PALETTE.textMuted, { bold: true });
    t1.anchor.set(0.5);
    t1.position.set(cx, cy - 34);
    const t2 = makeText(sceneName, 42, PALETTE.goldBright, { bold: true, stroke: 0x2b1808 });
    t2.anchor.set(0.5);
    t2.position.set(cx, cy + 2);
    const t3 = makeText(`镇境妖邪：${foeName}`, 16, PALETTE.textCream);
    t3.anchor.set(0.5);
    t3.position.set(cx, cy + 36);
    this.arenaCurtain.addChild(t1, t2, t3);
    this.arenaCurtain.alpha = 1;
    this.curtainFadeDur = 0.62;
    this.curtainTimer = 1.65;
  }

  private spawnStars(x: number, y: number, col: number, count = 12): void {
    for (let i = 0; i < count; i++) {
      const a = (Math.PI * 2 * (i + Math.random() * 0.45)) / count;
      const sp = 95 + Math.random() * 140;
      this.stars.push({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 24,
        col,
        size: 3 + Math.random() * 3,
        age: 0,
        life: 0.32 + Math.random() * 0.22,
      });
    }
  }

  private spawnAshDust(x: number, y: number, count = 8, spread = 34): void {
    const ashPalette = [0xe4e8ec, 0xc3cad2, 0x9aa2ab, 0x727a84, 0x4e545c];
    for (let i = 0; i < count; i++) {
      const isEmber = i === 0 && Math.random() < 0.28;
      this.ashParticles.push({
        x: x + (Math.random() - 0.5) * spread * 2,
        y: y + (Math.random() - 0.5) * spread * 1.8,
        vx: 16 + Math.random() * 48,
        vy: -(34 + Math.random() * 72),
        swayPhase: Math.random() * Math.PI * 2,
        swaySpeed: 3.5 + Math.random() * 4.5,
        swayAmp: 12 + Math.random() * 20,
        col: isEmber ? 0xe09f5a : ashPalette[Math.floor(Math.random() * ashPalette.length)],
        size: isEmber ? 2.5 : 2 + Math.random() * 3.5,
        age: 0,
        life: 0.58 + Math.random() * 0.52,
      });
    }
  }

  private spawnPop(node: Container, x: number, y: number, life = 0.58, vy = -48, startScale = 1.24): void {
    node.position.set(x, y);
    node.scale.set(startScale);
    this.fxLayer.addChild(node);
    this.pops.push({ node, vy, age: 0, life, startScale });
  }

  private soundedAction: number | null = null;

  update(dtSec: number): void {
    const dt = Math.min(0.05, dtSec);
    this.elapsed += dt;
    this.ascendRitual.update(dt);
    const now = performance.now();

    // 审核台慢放与实战用同一个时钟。取消或重放动作不会留下延迟音效。
    if (this.heroReviewActive) this.heroReviewVirtualNow += dtSec * 1000 * (this.heroReviewSlowMo ? 0.35 : 1);
    const actionClock = this.heroReviewActive ? this.heroReviewVirtualNow : now;
    const still = this.arenaEngine.still;
    if (this.previewStill && still && actionClock >= still.start + still.duration) {
      this.previewStill = false;
      this.arenaEngine.still = null;
      this.arenaEngine.pausedMs += actionClock - still.start;
      this.showCastBanner(still.tier, false);
      this.arenaEngine.action = { start: actionClock, counter: false, tier: still.tier, foeId: this.engine.currentStage().foeId };
    }
    const action = this.arenaEngine.action;
    const release = this.arenaEngine.characterId === 'xuanfu' ? RELEASE_MS : 0;
    if (action && this.arenaEngine.qaFreezeNow === null && this.soundedAction !== action.start &&
        actionClock - action.start >= release) {
      this.soundedAction = action.start;
      if (actionClock - action.start < release + 300) soundEngine.attackHit(action.tier);
    }

    // 全屏弹窗遮挡时暂停战场渲染省电（结算黑幕期间驱动主角实时高清待机动画）
    if (!this.modal || this.modal === 'opening') {
      this.arenaEngine.render(actionClock);
    } else if (this.modal === 'result' || this.modal === 'shop') {
      this.arenaEngine.hdRenderer.renderPortrait(
        this.engine.run.characterId,
        this.engine.run.realm,
        this.elapsed,
        this.modal === 'result' && this.engine.battle.phase === 'lost',
      );
    }

    if (this.heroReviewActive && action && this.arenaEngine.qaFreezeNow === null && actionClock - action.start >= ATTACK_MS) {
      this.arenaEngine.action = null;
      this.castBanner.removeChildren().forEach(child => child.destroy({ children: true }));
      this.buildHeroReviewBar();
    }

    // 阶段高亮引导呼吸
    const pulse = 0.5 + 0.5 * Math.sin(this.elapsed * 3.4);
    const b = this.engine.battle;
    if (this.baguaGlowSprite) {
      const glow = this.baguaGlowSprite;
      const ready = b.phase === 'ready';
      glow.visible = !this.busy && (ready || b.phase === 'seed');
      glow.alpha = (ready ? 0.52 : 0.32) + pulse * 0.31;
      glow.scale.set(0.86 + pulse * 0.12);
      glow.rotation = this.elapsed * 0.16;
    }
    if (this.holdPulseGfx) {
      this.holdPulseGfx.alpha = !this.busy && b.phase === 'seed' ? 0.25 + pulse * 0.75 : 0;
    }
    if (this.bossInfoGlowGfx) {
      this.bossInfoGlowGfx.alpha = !this.busy ? 0.25 + pulse * 0.62 : 0.12;
    }

    // 驱动所有黑焰诅咒骰（翻滚/落盘/出骰/拖拽全程 60fps 像素黑焰 + 跳动马赛克）
    if (this.cursedAnimNodes.length) {
      const fIdx = Math.floor(this.elapsed * 11.5);
      const mIdx = Math.floor(this.elapsed * 9.5);
      for (let i = this.cursedAnimNodes.length - 1; i >= 0; i--) {
        const it = this.cursedAnimNodes[i];
        if (it.flameSp.destroyed || (it.faceSp && it.faceSp.destroyed)) {
          this.cursedAnimNodes.splice(i, 1);
          continue;
        }
        const fSeq = it.mode === 'elem' ? this.textures.blackFlame.ink : this.textures.blackFlame.mosaic;
        if (fSeq.length) it.flameSp.texture = fSeq[(fIdx + it.seed) % fSeq.length];
        if (it.faceSp && it.mode === 'pips') {
          const mSeq = this.textures.diceMosaic[it.el];
          if (mSeq?.length) it.faceSp.texture = mSeq[(mIdx + it.seed) % mSeq.length];
        }
      }
    }

    // 直燃双焰动画 & 三级递进震颤
    if (this.tallyActive || this.finalWrap.visible) {
      stepFlameSurface(this.chipsFlame, this.elapsed, dt, false);
      stepFlameSurface(this.multFlame, this.elapsed, dt, false);
      stepFlameSurface(this.finalFlame, this.elapsed, dt, true);

      const midCx = ZONES.middle.x + ZONES.middle.w * 0.5;
      if (this.tallyShake > 0 && this.chipsWrap.visible) {
        const amp = this.tallyShake === 3 ? 2.6 : this.tallyShake === 2 ? 1.5 : 0.85;
        const jx = (Math.random() - 0.5) * 2 * amp;
        const jy = (Math.random() - 0.5) * 2 * amp;
        this.chipsWrap.position.set(midCx - 30 + jx, TALLY_STAGE_Y + jy);
        this.multWrap.position.set(midCx + 30 - jx, TALLY_STAGE_Y - jy);
      } else if (!this.busy && this.chipsWrap.visible) {
        this.chipsWrap.position.set(midCx - 30, TALLY_STAGE_Y);
        this.multWrap.position.set(midCx + 30, TALLY_STAGE_Y);
      }
    }

    // 点亮中的 numGlow 骰面呼吸闪烁
    if (this.tallyActive) {
      const litPulse = 0.68 + 0.32 * (0.5 + 0.5 * Math.sin(this.elapsed * 16));
      for (const item of this.castDiceNodes) {
        const sh = item.node.getChildByLabel('shine');
        if (sh && sh.visible && sh.alpha > 0.05) sh.alpha = litPulse;
      }
    }

    // 微弹簧动画队列（选骰入槽、卡片弹跳等）
    for (let i = this.springs.length - 1; i >= 0; i--) {
      const sp = this.springs[i];
      sp.age += dt;
      if (sp.node.destroyed) {
        this.springs.splice(i, 1);
        continue;
      }
      const q = clamp01(sp.age / sp.dur);
      sp.fn(q);
      if (q >= 1) {
        sp.onDone?.();
        this.springs.splice(i, 1);
      }
    }

    // 星屑 & 飞灰粒子更新
    this.fxGfx.clear();
    for (let i = this.stars.length - 1; i >= 0; i--) {
      const s = this.stars[i];
      s.age += dt;
      if (s.age >= s.life) {
        this.stars.splice(i, 1);
        continue;
      }
      s.vy += 220 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      const a = 1 - s.age / s.life;
      this.fxGfx.rect(s.x - s.size * 0.5, s.y - s.size * 0.5, s.size, s.size).fill({ color: s.col, alpha: a });
    }
    for (let i = this.ashParticles.length - 1; i >= 0; i--) {
      const p = this.ashParticles[i];
      p.age += dt;
      if (p.age >= p.life) {
        this.ashParticles.splice(i, 1);
        continue;
      }
      const q = p.age / p.life;
      p.vy -= 18 * dt; // 轻烟飞灰向上微浮
      p.x += (p.vx + Math.sin(p.swayPhase + p.age * p.swaySpeed) * p.swayAmp) * dt;
      p.y += p.vy * dt;
      const a = q < 0.15 ? q / 0.15 : (1 - (q - 0.15) / 0.85) * 0.92;
      const sz = Math.max(1.2, p.size * (1 - q * 0.45));
      this.fxGfx.rect(p.x - sz * 0.5, p.y - sz * 0.5, sz, sz).fill({ color: p.col, alpha: a });
    }

    // 浮动数字更新
    for (let i = this.pops.length - 1; i >= 0; i--) {
      const p = this.pops[i];
      p.age += dt;
      if (p.age >= p.life) {
        p.node.destroy({ children: true });
        this.pops.splice(i, 1);
        continue;
      }
      const q = p.age / p.life;
      p.node.y += p.vy * dt * (1 - q * 0.55);
      const sc = q < 0.22 ? lerp(p.startScale * 0.55, p.startScale, q / 0.22) : q < 0.6 ? lerp(p.startScale, 1.0, (q - 0.22) / 0.38) : 1.0;
      p.node.scale.set(sc);
      p.node.alpha = q > 0.65 ? Math.max(0, 1 - (q - 0.65) / 0.35) : 1;
    }

    // 对战区黑幕平滑渐显（支持入场揭幕 / 跨境新幕 / 同境换关渐显）
    if (this.curtainTimer > 0) {
      this.curtainTimer -= dt;
      if (this.curtainTimer <= 0) {
        this.arenaCurtain.removeChildren().forEach((c) => c.destroy({ children: true }));
        this.arenaCurtain.alpha = 1;
      } else if (this.curtainTimer < this.curtainFadeDur) {
        const frac = clamp01(this.curtainTimer / this.curtainFadeDur);
        this.arenaCurtain.alpha = frac * frac; // 柔和缓出曲线，渐显更自然细腻
      }
    }

    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.toastWrap.visible = false;
    }
  }

  rebuild(): void {
    this.syncArenaMeta();
    this.sidebarLayer.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.arenaHudLayer.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.tableLayer.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.modalLayer.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.baguaGlowSprite = null;
    this.holdPulseGfx = null;
    this.bossInfoGlowGfx = null;
    this.enemyHpBox = null;
    this.enemyHpTrailGfx = null;
    this.enemyHpFlashGfx = null;
    this.playerHpBox = null;
    this.castDiceNodes = [];
    this.holdDiceNodes = [];
    this.freshDiceNodes = [];
    this.castDropRings = [];
    this.charmSlotCenters = [];
    this.moneyValueText = null;
    this.formulaTextNode = null;
    this.noteTextNode = null;
    this.activeBreakdownBar = null;

    this.buildSidebar();
    this.buildArenaHud();
    this.buildTable();

    if (this.modal) {
      // 直接进入商店、教程或首领预告时先绘制一帧，遮罩下仍能看到战场。
      if (this.modal !== 'opening' && !this.busy) this.arenaEngine.render(performance.now());
      if (this.modal === 'result' || this.modal === 'shop') {
        this.arenaEngine.hdRenderer.renderPortrait(
          this.engine.run.characterId,
          this.engine.run.realm,
          this.elapsed,
          this.modal === 'result' && this.engine.battle.phase === 'lost',
          true,
        );
      }
      renderBattleModal(this.modalLayer, this.modal, {
        engine: this.engine,
        textures: this.textures,
        heroPortraitTexture: this.arenaEngine.hdRenderer.portraitTexture,
        lastCast: this.lastCast,
        detailsTab: this.detailsTab,
        shopRefTab: this.shopRefTab,
        tutorialStep: this.tutorialStep,
        inspectCharmId: this.inspectCharmId,
        shopInspect: this.shopInspect,
        pendingRefineIdx: this.pendingRefineIdx,
        pendingRefineN: this.pendingRefineN,
        pendingReplaceOfferIdx: this.pendingReplaceOfferIdx,
        relicTargets: this.relicTargets,
        relicParam: this.relicParam,
        setModal: (m) => { this.modal = m; },
        setDetailsTab: (tab) => { this.detailsTab = tab; },
        setShopRefTab: (tab) => { this.shopRefTab = tab; },
        setTutorialStep: (step) => { this.tutorialStep = step; },
        onTutorialDone: () => {
          markTutorialSeen();
          const cb = this.tutorialOnDone;
          this.tutorialOnDone = null;
          if (cb) cb();
          else {
            this.modal = !this.engine.run.pickedOpening
              ? 'opening'
              : this.engine.run.shop
                ? 'shop'
                : (this.engine.battle.phase === 'cleared' || this.engine.battle.phase === 'lost')
                  ? 'result'
                  : null;
            this.rebuild();
          }
        },
        setInspectCharmId: (id) => { this.inspectCharmId = id; },
        setShopInspect: (t) => { this.shopInspect = t; },
        setPendingRefineIdx: (idx) => { this.pendingRefineIdx = idx; },
        setPendingRefineN: (n) => { this.pendingRefineN = n; },
        setPendingReplaceOfferIdx: (idx) => { this.pendingReplaceOfferIdx = idx; },
        setRelicTargets: (ids) => { this.relicTargets = ids; },
        setRelicParam: (p) => { this.relicParam = p; },
        showToast: (msg, sec) => this.showToast(msg, sec),
        rebuild: () => this.rebuild(),
        onAdvanceStage: () => this.advanceStageWithCurtain(),
        onConfirmWash: () => { void this.performWashAnimated(); },
        onStartCharmAscend: (offerIndex) => { void this.startCharmAscendFlow(offerIndex); },
        onBackHall: () => this.onBackHall(),
      });
    }
  }

  /** 启动黑市同名符箓「摇骰炼符 · 升阶仪式」全屏互动演出 */
  private async startCharmAscendFlow(offerIndex: number): Promise<void> {
    if (this.ascendRitual.isActive) return;
    const st = this.engine.startCharmAscendRitual(offerIndex);
    if (!st.ok || !st.spec || st.charmId === undefined) {
      this.showToast(st.msg, 2.6);
      return;
    }
    soundEngine.tick(2, true);
    this.shopInspect = null;
    this.modal = 'shop';
    this.rebuild();

    await this.ascendRitual.run(offerIndex, st.charmId, st.spec, {
      onComplete: (res) => {
        this.showToast(res.msg, 2.8);
        this.rebuild();
      },
    });
  }

  private setFormulaAndNote(formula?: string | null, note?: string | null): void {
    if (formula !== undefined) {
      this.formulaOverride = formula;
      if (this.formulaTextNode && formula !== null) this.formulaTextNode.text = formula;
    }
    if (note !== undefined) {
      this.noteOverride = note;
      if (this.noteTextNode && note !== null) this.noteTextNode.text = note;
    }
  }

  private advanceStageWithCurtain(): void {
    const prevScene = this.engine.currentStage().sceneId;
    this.engine.advanceToNextStage();
    const nxt = this.engine.currentStage();
    this.lastCast = null;
    this.lowPoolWarned = false;
    soundEngine.setScene(nxt.sceneId);
    if (nxt.sceneId !== prevScene) {
      this.triggerRealmCurtain(nxt.sceneName, nxt.stageNum, nxt.name);
    } else {
      this.triggerArenaFadeIn(nxt.stageNum, nxt.name);
    }
    if (nxt.boss && nxt.affixes.length > 0 && this.shownBossBriefStage !== nxt.stageNum) {
      this.shownBossBriefStage = nxt.stageNum;
      this.modal = 'boss_brief';
    } else {
      this.modal = null;
    }
    this.rebuild();
  }

  /** 1:1 复刻 v14.2 左侧玄铁全能行囊栏（含原版像素图标 `menu.png` / `guide.png` / `emptyGem`） */
  private buildSidebar(): void {
    const sb = ZONES.sidebar;
    const run = this.engine.run;
    const b = this.engine.battle;
    const st = this.engine.currentStage();
    const ch = getCharacter(run.characterId);
    const diff = getDifficulty(run.realm);

    const bg = new Graphics();
    bg.texture(art('sidebar'), 0xffffff, sb.x, sb.y, sb.w, sb.h);
    this.sidebarLayer.addChild(bg);

    const px = 19;
    const pw = sb.w - px * 2;
    let y = 15;

    // 1. 关卡牌（加高排版并彻底防溢出：释放道具骰下方留白，人物被动改至血条上方展示）
    const stageH = 188;
    const stG = new Graphics();
    stG.texture(art('stage'), 0xffffff, px, y, pw, stageH);
    this.sidebarLayer.addChild(stG);

    const mark = new Sprite(art('seal'));
    fitSprite(mark, 48, 48);
    mark.position.set(px + 15, y + 18);
    this.sidebarLayer.addChild(mark);

    // 局次、回合分列，固定右侧留白，长关卡名独占第二行。
    const left = px + 72;
    const right = px + pw - 25;
    const title = makeText(`第${st.stageNum}局`, 18, 0xffe3bf, { bold: true, stroke: 0x100f17 });
    const round = makeText(`第${b.used + 1}回合`, 16, 0xffe3bf, { bold: true });
    const mid = left + (right - left) * 0.48;
    const place = (label: Text, x: number, cy: number, width: number) => {
      label.anchor.set(0.5);
      label.scale.set(Math.min(1, width / label.width));
      label.position.set(x + width / 2, cy);
    };
    place(title, left, y + 29, mid - left - 5);
    place(round, mid + 5, y + 29, right - mid - 5);
    stG.rect(mid, y + 21, 1.5, 16).fill(0x788892);
    const scene = makeText(`${st.sceneName}（${diff.name}）`, 15, st.endless ? PALETTE.violet : 0xd6eee5, { bold: true });
    place(scene, left, y + 56, right - left);
    this.sidebarLayer.addChild(title, round, scene);

    const stDiv = new Graphics();
    stDiv.rect(px + 14, y + 80, pw - 28, 1.5).fill({ color: 0x334752, alpha: 0.9 });
    this.sidebarLayer.addChild(stDiv);

    // 6 关一幕钻石进度条
    const stepsY = y + 94;
    const stepLine = new Graphics();
    stepLine.rect(px + 22, stepsY + 5, pw - 44, 3).fill({ color: 0x485a63 });
    const posInChap = st.finalBoss ? 5 : (st.stageNum - 1) % 6;
    for (let i = 0; i < 6; i++) {
      const sx = px + 22 + ((pw - 44) * i) / 5;
      const done = i < posInChap;
      const now = i === posInChap;
      const fill = now ? 0xe8be5a : done ? 0x4ec99c : 0x151f26;
      const bd = now ? 0xffe49e : done ? 0x1f614c : (i === 5 ? 0x9a4b74 : 0x0b151f);
      stepLine.rect(sx - 6, stepsY, 12, 12).fill({ color: fill });
      stepLine.rect(sx - 6, stepsY, 12, 12).stroke({ color: bd, width: 2 });
    }
    this.sidebarLayer.addChild(stepLine);

    const nextBoss = upcomingBossStageNum(st.stageNum);
    const bossPrev = nextBoss ? stageAt(nextBoss - 1, run.realm) : null;
    const bTag = bossPrev
      ? (bossPrev.affixes.length
        ? `${nextBoss}关BOSS：${bossPrev.affixes.map((a) => a.shortTag).join(' · ')}`
        : nextBoss === CLEAR_STAGE
          ? `40关终极鬼王 · ${bossPrev.name}`
          : `${nextBoss}关镇境妖王 · ${bossPrev.name}`)
      : st.endless
        ? '无尽试炼 · 60关天劫壁垒'
        : '40 关终极鬼王在望';

    // BOSS 预告内嵌栏：自动换行 + 限高防溢出
    const bossBoxY = y + 118;
    const bossBoxH = 58;
    const bossPlate = new Graphics();
    bossPlate.rect(px + 10, bossBoxY, pw - 20, bossBoxH).fill({ color: 0x101920, alpha: 0.85 });
    bossPlate.rect(px + 10, bossBoxY, pw - 20, bossBoxH).stroke({
      color: nextBoss === st.stageNum ? 0x993e3e : 0x354954,
      width: 1.5,
    });
    this.sidebarLayer.addChild(bossPlate);

    const bossLine = makeText(bTag, 18, nextBoss === st.stageNum ? 0xff8b7d : PALETTE.amber, {
      bold: true,
      align: 'center',
      wordWrapWidth: pw - 48,
    });
    bossLine.anchor.set(0.5);
    bossLine.position.set(px + pw * 0.5, bossBoxY + bossBoxH * 0.5);
    bossLine.scale.set(Math.min(1, (pw - 48) / bossLine.width, (bossBoxH - 12) / bossLine.height));
    this.sidebarLayer.addChild(bossLine);
    y += stageH + 12;

    // 2. 2×2 玄铁铆钉数值卡
    const sw = (pw - 8) * 0.5;
    const sh = 74;
    const cards: Array<[string, string, number, boolean]> = [
      ['购买点', String(run.coins), PALETTE.goldBright, true],
      ['剩余出手', `${fmtHp(b.hpHalf)} / ${fmtHp(b.maxHpHalf)}`, PALETTE.jade, false],
      ['骰池剩余', `${b.pool.length} / ${runPool(run).length}`, PALETTE.textCream, false],
      ['累计伤害', String(b.damage), PALETTE.amber, false],
    ];
    cards.forEach(([k, v, col, isCoin], i) => {
      const cx = px + (i % 2) * (sw + 8);
      const cy = y + Math.floor(i / 2) * (sh + 8);
      const sg = new Graphics();
      sg.texture(art('stat'), 0xffffff, cx, cy, sw, sh);
      this.sidebarLayer.addChild(sg);

      const kt = makeText(k, 15.5, isCoin ? 0xffe4b7 : 0xf1f4f5, { bold: true, stroke: 0x131720 });
      kt.anchor.set(0.5, 0);
      kt.position.set(cx + sw * 0.5 + (isCoin ? 10 : 0), cy + 12);
      this.sidebarLayer.addChild(kt);
      if (isCoin) {
        const cSp = new Sprite(art('coin'));
        fitSprite(cSp, 19, 19);
        cSp.position.set(kt.x - kt.width * 0.5 - 23, cy + 11.5);
        this.sidebarLayer.addChild(cSp);
        this.moneyCardCenter = { x: cx + sw * 0.5, y: cy + 48 };
      }

      const vt = makeText(v, 26, col, { bold: true, stroke: 0x0e1219 });
      if (vt.width > sw - 20) vt.scale.set((sw - 20) / vt.width);
      vt.anchor.set(0.5);
      vt.position.set(cx + sw * 0.5, cy + 50);
      if (isCoin) this.moneyValueText = vt;
      this.sidebarLayer.addChild(vt);
    });
    y += sh * 2 + 18;

    // 3. 统一行囊收纳框（符箓 3 槽 + 法器 1 槽 + 距黑市条）
    const toolH = 50;
    const gearH = sb.h - y - toolH - 24;
    const gg = new Graphics();
    drawStonePanel(gg, px, y, pw, gearH, { fill: 0x151e25, border: 0x61747d });
    this.sidebarLayer.addChild(gg);

    const fHead = makeText('符箓', 19, 0xe6d6ae, { bold: true });
    fHead.position.set(px + 12, y + 12);
    const fCnt = makeText(`${run.charms.length} / 3`, 14, 0x91a4ad);
    fCnt.anchor.set(1, 0);
    fCnt.position.set(px + pw - 12, y + 15);
    const fLine = new Graphics();
    fLine.rect(px + 54, y + 23, pw - 108, 2).fill({ color: 0x3a4b54 });
    this.sidebarLayer.addChild(fHead, fCnt, fLine);

    const cSlotW = (pw - 36) / 3;
    const cSlotH = 128;
    for (let i = 0; i < 3; i++) {
      const cid = run.charms[i];
      const sx = px + 12 + i * (cSlotW + 6);
      const sy = y + 40;
      this.charmSlotCenters.push({ x: sx + cSlotW * 0.5, y: sy + 51 });
      const sealed = b.sealedCharmIndex === i;
      const slot = new Container();
      slot.position.set(sx, sy);

      const cg = new Graphics();
      const isAsc = cid !== undefined && isCharmAscended(run, cid);
      const slotBorder = cid !== undefined
        ? (isAsc
          ? [0xd09cff, 0xffd25e, 0xff5a66][CHARMS[cid].tier]
          : [PALETTE.jade, PALETTE.violet, PALETTE.goldBright][CHARMS[cid].tier])
        : 0x45565f;
      const slotFill = cid !== undefined
        ? (isAsc
          ? [0x1c172b, 0x241d11, 0x2b1218][CHARMS[cid].tier]
          : [0x12221e, 0x1a1829, 0x231d13][CHARMS[cid].tier])
        : 0x11191f;
      drawStonePanel(cg, 0, 0, cSlotW, 102, {
        fill: cid !== undefined ? (sealed ? 0x2a1822 : slotFill) : 0x11191f,
        border: sealed ? PALETTE.crimson : slotBorder,
        rivets: false,
      });
      if (cid !== undefined && !sealed) {
        cg.roundRect(2, 2, cSlotW - 4, 98, 5).stroke({ color: slotBorder, width: 3 });
        cg.roundRect(2, 2, cSlotW - 4, 98, 5).stroke({ color: slotBorder, width: 10, alpha: 0.1 });
      }
      slot.addChild(cg);

      if (cid !== undefined) {
        const def = CHARMS[cid];
        const sp = new Sprite(this.textures.charms[cid]);
        sp.anchor.set(0.5);
        fitSprite(sp, 50, 88);
        sp.position.set(cSlotW * 0.5, 51);
        sp.alpha = sealed ? 0.35 : 1;
        slot.addChild(sp);
        if (def.tier === 2 && !sealed) {
          attachImmortalSheen(slot, sp, { pseudoGod: isAsc, intensity: 0.92, phaseOffset: i * 0.9 });
        }

        if (isAsc && !sealed) {
          const badgeCol = [0xd09cff, 0xffd25e, 0xff5a66][def.tier];
          const bgB = new Graphics();
          bgB.rect(cSlotW - 34, 4, 30, 15).fill({ color: [0x45276b, 0x6b4a14, 0x7c1926][def.tier] });
          bgB.rect(cSlotW - 34, 4, 30, 15).stroke({ color: badgeCol, width: 1 });
          const bt = makeText(PSEUDO_GRADES[def.tier], 10, 0xfff2d2, { bold: true });
          bt.anchor.set(0.5);
          bt.position.set(cSlotW - 19, 11.5);
          slot.addChild(bgB, bt);
        }

        const nm = makeText(sealed ? '封印' : def.name.slice(0, 2), 16, sealed ? PALETTE.crimson : slotBorder, { bold: true });
        nm.anchor.set(0.5, 0);
        nm.position.set(cSlotW * 0.5, 106);
        slot.addChild(nm);

        if (!this.busy) {
          slot.eventMode = 'static';
          slot.cursor = 'pointer';
          slot.on('pointerover', () => { sp.y = 47; });
          slot.on('pointerout', () => { sp.y = 51; });
          slot.on('pointerup', () => {
            soundEngine.tick(1);
            this.inspectCharmId = cid;
            this.modal = 'charm_info';
            this.rebuild();
          });
        }
      }
      this.sidebarLayer.addChild(slot);
    }

    // 道具骰槽（含原版 `emptyGem` 像素图标）
    const rHeadY = y + 40 + cSlotH + 12;
    const rHead = makeText('道具栏', 19, 0xe6d6ae, { bold: true });
    rHead.position.set(px + 12, rHeadY);
    const rCnt = makeText(run.bag !== null ? '1 / 1' : '0 / 1', 14, 0x91a4ad);
    rCnt.anchor.set(1, 0);
    rCnt.position.set(px + pw - 12, rHeadY + 3);
    const rLine = new Graphics();
    rLine.rect(px + 72, rHeadY + 11, pw - 126, 2).fill({ color: 0x3a4b54 });
    this.sidebarLayer.addChild(rHead, rCnt, rLine);

    const bagY = rHeadY + 28;
    const bagH = 74;
    const bagBox = new Container();
    bagBox.position.set(px + 12, bagY);
    const bagRel = run.bag !== null ? RELICS[run.bag] : null;
    const bagBorder = bagRel !== null && !b.bagUsed
      ? [PALETTE.jade, PALETTE.violet, PALETTE.goldBright][bagRel.tier]
      : 0x576a73;
    const bagFill = bagRel !== null && !b.bagUsed
      ? [0x12221e, 0x1a1829, 0x221c12][bagRel.tier]
      : 0x131c22;
    const bgG = new Graphics();
    drawStonePanel(bgG, 0, 0, pw - 24, bagH, {
      fill: bagFill,
      border: bagBorder,
    });
    bagBox.addChild(bgG);

    if (bagRel !== null) {
      const rel = bagRel;
      const sp = new Sprite(this.textures.relics[rel.id]);
      sp.anchor.set(0.5);
      fitSprite(sp, 52, 52);
      sp.position.set(36, bagH * 0.5);
      if (b.bagUsed) sp.alpha = 0.55;
      bagBox.addChild(sp);
      if (rel.tier === 2 && !b.bagUsed) {
        attachImmortalSheen(bagBox, sp, { intensity: 0.92, phaseOffset: 1.4 });
      }

      const rt1 = makeText(rel.name, 16, [PALETTE.jade, PALETTE.violet, PALETTE.goldBright][rel.tier], { bold: true });
      rt1.position.set(68, 14);
      const rt2 = makeText(b.bagUsed ? '本局已施法' : '点击详情 / 施法', 13, b.bagUsed ? PALETTE.textMuted : PALETTE.jade);
      rt2.position.set(68, 40);
      bagBox.addChild(rt1, rt2);

      if (!this.busy) {
        bagBox.eventMode = 'static';
        bagBox.cursor = 'pointer';
        bagBox.on('pointerup', () => {
          soundEngine.tick(1);
          this.modal = 'bag_info';
          this.rebuild();
        });
      }
    } else {
      const egSp = new Sprite(art('die'));
      egSp.anchor.set(0.5);
      fitSprite(egSp, 36, 36);
      egSp.position.set(36, bagH * 0.5);
      bagBox.addChild(egSp);
      const rt1 = makeText('空置', 17, 0xcad6da, { bold: true });
      rt1.position.set(68, 14);
      const rt2 = makeText('黑市装备法器', 14, 0x8ea3ab);
      rt2.position.set(68, 40);
      bagBox.addChild(rt1, rt2);
      if (!this.busy) {
        bagBox.eventMode = 'static';
        bagBox.cursor = 'pointer';
        bagBox.on('pointerup', () => {
          soundEngine.tick(1);
          this.detailsTab = 'items';
          this.modal = 'details';
          this.rebuild();
        });
      }
    }
    this.sidebarLayer.addChild(bagBox);

    // 距黑市条（第 40 关终极鬼王改为终战高亮提示）
    const shopRem = 3 - (b.index % 3);
    const isFinal = st.finalBoss;
    const soon = shopRem === 1 && !isFinal;
    const untilY = y + gearH - 54;
    const ug = new Graphics();
    drawStonePanel(ug, px + 12, untilY, pw - 24, 42, {
      fill: isFinal ? 0x2c1418 : soon ? 0x2b2014 : 0x19232b,
      border: isFinal ? PALETTE.crimson : soon ? 0xd4a04a : 0x60737c,
      rivets: false,
    });
    if (!soon && !isFinal) {
      ug.clear();
      stonePlate(ug, 'realm', px+12, untilY, pw-24, 42, 14);
    }
    this.sidebarLayer.addChild(ug);
    const ut = makeText(
      isFinal ? '终极鬼王 · 问道终战' : soon ? '本局后开放黑市' : `距黑市 ${shopRem} 局`,
      15.5,
      isFinal ? 0xffc6a8 : soon ? 0xfff0be : 0xe4ecf0,
      { bold: true },
    );
    ut.anchor.set(0.5);
    ut.position.set(px + pw * 0.5, untilY + 21);
    this.sidebarLayer.addChild(ut);

    // 4. 左下双工具钮（挂载原版 `assets/ui/menu.png` 与 `assets/ui/guide.png` 像素图标！）
    const toolY = sb.h - toolH - 12;
    const tw = (pw - 8) * 0.5;
    const detailBtn = createButton({
      w: tw,
      h: toolH,
      label: '对局详情',
      skin: 'rivet',
      icon: art('record'),
      iconSize: 19,
      fontSize: 15,
      disabled: this.busy,
      onClick: () => {
        soundEngine.tick(1);
        this.detailsTab = 'log';
        this.modal = 'details';
        this.rebuild();
      },
    });
    detailBtn.position.set(px, toolY);

    const guideBtn = createButton({
      w: tw,
      h: toolH,
      label: '牌型规则',
      skin: 'rivet',
      icon: art('guide'),
      iconSize: 19,
      fontSize: 15,
      disabled: this.busy,
      onClick: () => {
        soundEngine.tick(1);
        this.detailsTab = 'table';
        this.modal = 'details';
        this.rebuild();
      },
    });
    guideBtn.position.set(px + tw + 8, toolY);
    this.sidebarLayer.addChild(detailBtn, guideBtn);
  }

  /** 顶部战场贴顶玄铁血条（精准对齐主角与妖魔正上方 + 血条上展示角色流派特性）+ 右上像素齿轮设置钮 */
  private buildArenaHud(): void {
    const a = ZONES.arena;
    const b = this.engine.battle;
    const st = this.engine.currentStage();
    const ch = getCharacter(this.engine.run.characterId);
    const dispPlayerHp = this.hudPlayerHpOverride ?? b.hpHalf;
    const dispEnemyHp = this.hudEnemyHpOverride ?? b.enemyHP;
    const maxEnemyHp = Math.max(1, b.enemyMaxHP);

    // 主角中心位于 x = 282 + 93*(1338/500) = 531；pX = a.x + 76 = 358, pW = 346 => 中心恰为 531，与右侧妖王血条(346)完全对称！
    const frame = new Graphics();
    frame.rect(a.x, 0, a.w, a.h).stroke({ width: 16, color: 0x131922 });
    frame.rect(a.x+5, 4, a.w-10, a.h-8).stroke({ width: 5, color: 0x50606b });
    frame.texture(art('arenaTop'), 0xffffff, a.x, 0, a.w, 15);
    frame.texture(art('arenaBottom'), 0xffffff, a.x, a.h-12, a.w, 12);
    corners(frame, 'bracket', a.x, 0, a.w, a.h, 40);
    this.arenaHudLayer.addChild(frame);
    const pW = 346;
    const pH = 64;
    const pX = a.x + 76;
    const pBox = new Container();
    pBox.position.set(pX, a.y + 19);
    const hG = new Graphics();
    drawStonePanel(hG, 0, 0, pW, pH, { fill: 0x121b21, border: 0x697c85, alpha: 0.92 });
    drawHalfHpBars(hG, 14, 37, pW - 28, 15, dispPlayerHp, b.maxHpHalf, 0x42ca9b);
    pBox.addChild(hG);

    const hName = makeText(ch.name, 18.5, 0xfff0c9, { bold: true });
    hName.position.set(14, 7);
    const passiveTag = HERO_PASSIVE_SHORT[ch.id] ?? ch.styleTag;
    const hPassive = makeText(`· ${passiveTag}`, 12.5, 0x99dbc6, { bold: true });
    hPassive.position.set(14 + hName.width + 8, 11.5);
    const hVal = makeText(`${fmtHp(dispPlayerHp)} / ${fmtHp(b.maxHpHalf)}`, 18, PALETTE.goldBright, { bold: true });
    hVal.anchor.set(1, 0);
    hVal.position.set(pW - 14, 7);
    const maxPassiveW = Math.max(60, hVal.x - hVal.width - 10 - hPassive.x);
    if (hPassive.width > maxPassiveW) hPassive.scale.set(maxPassiveW / hPassive.width);
    pBox.addChild(hName, hPassive, hVal);
    this.playerHpBox = pBox;
    this.arenaHudLayer.addChild(pBox);

    const eW = 346;
    const eH = 64;
    const eX = a.x + a.w - eW - 88;
    const eBox = new Container();
    eBox.position.set(eX, a.y + 19);
    const eG = new Graphics();
    drawStonePanel(eG, 0, 0, eW, eH, {
      fill: 0x121b21,
      border: st.boss ? PALETTE.crimson : 0x697c85,
      alpha: 0.92,
    });
    const ratio = Math.max(0, Math.min(1, dispEnemyHp / maxEnemyHp));
    eG.rect(14, 37, eW - 28, 15).fill({ color: 0x202c34 });
    eG.rect(14, 37, eW - 28, 15).stroke({ color: 0x050a0e, width: 2 });
    eBox.addChild(eG);

    // 扣血残影层（技能打到怪物瞬间，被削掉的一段先亮金白闪光再急速回缩）
    const trailG = new Graphics();
    if (this.hudEnemyTrailHp !== null && this.hudEnemyTrailHp > dispEnemyHp) {
      const trailRatio = Math.max(0, Math.min(1, this.hudEnemyTrailHp / maxEnemyHp));
      const innerW = eW - 30;
      const sx = 15 + innerW * ratio;
      const tw = Math.max(0, innerW * (trailRatio - ratio));
      if (tw > 0.5) trailG.rect(sx, 38, tw, 13).fill({ color: 0xfff1c4, alpha: 0.92 });
    }
    this.enemyHpTrailGfx = trailG;
    eBox.addChild(trailG);

    const fillG = new Graphics();
    if (ratio > 0) {
      fillG.rect(15, 38, (eW - 30) * ratio, 13).fill({ color: 0xdc4941 });
      fillG.rect(15, 38, (eW - 30) * ratio, 3).fill({ color: 0xffae69 });
      fillG.rect(15, 48, (eW - 30) * ratio, 3).fill({ color: 0x8a2630 });
    }
    eBox.addChild(fillG);

    // 命中高光闪烁罩（默认透明，受击瞬间一闪）
    const flashG = new Graphics();
    flashG.rect(0, 0, eW, eH).fill({ color: 0xffe4a8, alpha: 0.48 });
    flashG.alpha = 0;
    this.enemyHpFlashGfx = flashG;

    const eName = makeText(st.finalBoss ? `${st.name}·终极鬼王` : st.boss ? `${st.name}·BOSS` : st.name, 18.5, st.boss ? 0xffae78 : 0xfff0c9, { bold: true });
    eName.position.set(14, 7);
    const eVal = makeText(`${dispEnemyHp} / ${b.enemyMaxHP}`, 18, PALETTE.goldBright, { bold: true });
    eVal.anchor.set(1, 0);
    eVal.position.set(eW - 14, 7);
    eBox.addChild(eName, eVal, flashG);
    this.enemyHpBox = eBox;
    this.arenaHudLayer.addChild(eBox);

    if (st.boss && st.affixes.length > 0) {
      // BOSS 血条正前方微微发光的「！」按钮：点击随时重开本局妖王 Debuff 图文说明弹窗
      const bSize = 46;
      const bX = eX - bSize - 10;
      const bY = a.y + 19;
      const bossBtn = new Container();
      bossBtn.position.set(bX, bY);

      const glowG = new Graphics();
      glowG.rect(-5, -5, bSize + 10, bSize + 10).fill({ color: 0xffb84d, alpha: 0.22 });
      glowG.rect(-3, -3, bSize + 6, bSize + 6).stroke({ color: 0xffe08a, width: 2.5, alpha: 0.9 });
      this.bossInfoGlowGfx = glowG;
      bossBtn.addChild(glowG);

      const bgG = new Graphics();
      drawStonePanel(bgG, 0, 0, bSize, bSize, { fill: 0x2b1318, border: 0xffbf5e, rivets: false });
      bossBtn.addChild(bgG);

      const bang = makeText('!', 28, 0xffe696, { bold: true, stroke: 0x260808 });
      bang.anchor.set(0.5);
      bang.position.set(bSize * 0.5, bSize * 0.5);
      bossBtn.addChild(bang);

      if (!this.busy) {
        bossBtn.eventMode = 'static';
        bossBtn.cursor = 'pointer';
        bossBtn.on('pointerover', () => { bossBtn.scale.set(1.06); bossBtn.position.set(bX - 1.5, bY - 1.5); });
        bossBtn.on('pointerout', () => { bossBtn.scale.set(1.0); bossBtn.position.set(bX, bY); });
        bossBtn.on('pointerup', () => {
          soundEngine.tick(1, true);
          this.modal = 'boss_brief';
          this.rebuild();
        });
      }
      this.arenaHudLayer.addChild(bossBtn);
    }

    if (st.affixes.length && this.castBanner.children.length === 0) {
      const chip = st.affixes.map((af) => (af.suppressedEl ? `${af.name}(克${af.suppressedEl})` : af.name)).join(' · ');
      const cx = a.x + a.w * 0.5;
      const tg = makeText(`⚠ ${chip}`, 15, 0xffd185, { bold: true, stroke: 0x091015 });
      tg.anchor.set(0.5);
      const pw = Math.max(132, tg.width + 28);
      const pillWrap = new Container();
      const pill = new Graphics();
      drawStonePanel(pill, cx - pw * 0.5, a.y + 18, pw, 30, {
        fill: 0x1a0e14,
        border: 0xc25442,
        alpha: 0.92,
        rivets: false,
      });
      tg.position.set(cx, a.y + 33);
      pillWrap.addChild(pill, tg);
      if (!this.busy) {
        pillWrap.eventMode = 'static';
        pillWrap.cursor = 'pointer';
        pillWrap.on('pointerup', () => {
          soundEngine.tick(1, true);
          this.modal = 'boss_brief';
          this.rebuild();
        });
      }
      this.arenaHudLayer.addChild(pillWrap);
    }

    const gearBtn = new Container();
    gearBtn.position.set(a.x + a.w - 77, a.y + 28);
    const gSp = new Sprite(art('gear'));
    fitSprite(gSp, 49, 49);
    gearBtn.addChild(gSp);
    if (!this.busy) {
      gearBtn.eventMode = 'static';
      gearBtn.cursor = 'pointer';
      gearBtn.on('pointerup', () => {
        soundEngine.tick(1);
        this.modal = 'settings';
        this.rebuild();
      });
    }
    this.arenaHudLayer.addChild(gearBtn);
  }

  /** 1:1 复刻 v14.2 宽敞玄铁青灰石板操作台 + 139×139 八卦石盘与锻金圆钮 */
  private buildTable(): void {
    const t = ZONES.table;
    const m = ZONES.middle;
    const b = this.engine.battle;
    const run = this.engine.run;

    const bg = new Graphics();
    bg.texture(art('surface'), 0xffffff, t.x, t.y, t.w, t.h);
    bg.moveTo(t.x, t.y).lineTo(t.x + t.w, t.y).stroke({ color: 0x6e828c, width: 3 });
    bg.rect(t.x, t.y + 3, t.w, 4).fill({ color: 0x0c1216 });
    bg.rect(t.x, t.y + 7, t.w, 2).fill({ color: 0x3f5059 });
    this.tableLayer.addChild(bg);

    // 1. 出骰区顶部标题栏（居中于上方主舞台区，出牌后由双焰 / 终伤无缝接管）
    if (!this.tallyActive) {
      const cTitle = makeText('出骰区', 26, 0xf0ddb0, { bold: true });
      cTitle.position.set(m.x + 34, t.y + 42);
      const cCnt = makeText(`${b.selected.length} / 5`, 20, PALETTE.textMuted, { bold: true });
      cCnt.position.set(m.x + 124, t.y + 46);
      this.tableLayer.addChild(cTitle, cCnt);

      const sTag = makeText(this.lastCast ? '上次伤害' : '本次伤害', 18, 0xb6c4c9);
      sTag.anchor.set(1, 0);
      sTag.position.set(m.x + m.w - 134, t.y + 48);
      const sVal = makeText(this.lastCast ? String(this.lastCast.score.total) : '—', 32, PALETTE.goldBright, { bold: true });
      sVal.anchor.set(1, 0);
      sVal.position.set(m.x + m.w - 34, t.y + 37);
      this.tableLayer.addChild(sTag, sVal);
    }

    // 2. 5 个 112×112 玄铁出骰槽（底框常驻渲染，骰子落槽/化灰消散时槽框纹丝不动、绝不闪烁突现）
    const selectedList = this.engine.selectedDice();
    for (let i = 0; i < 5; i++) {
      const slot = this.castSlotRect(i);
      const eg = new Graphics();
      eg.texture(art('slot'), 0xffffff, slot.x-4, slot.y-4, slot.size+8, slot.size+8);
      this.tableLayer.addChild(eg);

      const die = selectedList[i];
      if (die) {
        const node = this.createDieNode(die, slot.size, true, i, false);
        node.position.set(slot.cx, slot.cy);
        this.tableLayer.addChild(node);
        this.castDiceNodes.push({ dieId: die.id, node, cx: slot.cx, cy: slot.cy });
        // 新选入骰子播放 v14.2 150ms 弹性飞入落槽动画
        if (this.lastAddedCastDieId === die.id) {
          this.lastAddedCastDieId = null;
          node.alpha = 0.25;
          node.y = slot.cy + 16;
          node.scale.set(0.78);
          this.addSpring(node, 0.15, (q) => {
            const e = easeOutQuad(q);
            node.alpha = lerp(0.25, 1, e);
            node.y = slot.cy + 16 * (1 - e);
            node.scale.set(lerp(0.78, 1, e));
          });
        }
      }

      // 拖拽悬停金框高亮
      const dropRing = new Graphics();
      dropRing.rect(slot.x - 3, slot.y - 3, slot.size + 6, slot.size + 6).stroke({ color: 0xfff3b4, width: 3 });
      dropRing.visible = false;
      this.castDropRings.push(dropRing);
      this.tableLayer.addChild(dropRing);
    }

    // 中央公式/状态提示行
    if (!this.tallyActive) {
      const tip =
        this.formulaOverride !== null
          ? this.formulaOverride
          : b.lastEvents.length > 0
            ? b.lastEvents[0]
            : b.phase === 'seed'
              ? '先投出 3 颗存骰，再摇 5 颗新骰'
              : b.phase === 'ready'
                ? '存骰已就位，点击右侧摇骰'
                : '点选或拖入骰子，满 5 颗自动出手 · 重摇只替换未选的新骰';
      const fTxt = makeText(tip, 20, b.lastEvents.length && this.formulaOverride === null ? PALETTE.goldBright : 0xcad4d6, {
        bold: true,
      });
      if (fTxt.width > m.w - 72) fTxt.scale.set((m.w - 72) / fTxt.width);
      fTxt.anchor.set(0.5);
      fTxt.position.set(m.x + m.w * 0.5, BELOW_CAST_Y);
      this.formulaTextNode = fTxt;
      this.tableLayer.addChild(fTxt);
    }

    // 3. 存骰区 + 右侧「全部重洗 [coin] 2」按钮
    const rLine = new Graphics();
    rLine.texture(art('divider'), 0xffffff, m.x+30, RESERVE_LINE_Y-10, m.w-60, 20);
    this.tableLayer.addChild(rLine);

    const visibleKept = b.keep.filter((d) => !this.hiddenDieIds.has(d.id) && !b.selected.includes(d.id)).length;
    const hTitle = makeText('存骰区', 26, b.phase === 'seed' ? 0xffe9a8 : 0xf0ddb0, { bold: true });
    hTitle.position.set(m.x + 36, 712);
    const hCnt = makeText(`${visibleKept} / 3`, 19, PALETTE.textMuted, { bold: true });
    hCnt.position.set(m.x + 38, 748);
    this.tableLayer.addChild(hTitle, hCnt);

    this.holdPulseGfx = new Graphics();
    for (let i = 0; i < 3; i++) {
      const slot = this.holdSlotRect(i);
      // 存骰槽底框常驻渲染，骰子化灰消散后自然露出原槽，绝不突兀消失重现
      const eg = new Graphics();
      eg.texture(art('reserve'), 0xffffff, slot.x-4, slot.y-4, slot.size+8, slot.size+8);
      this.tableLayer.addChild(eg);

      const die = b.keep[i];
      const showDie = die && !this.hiddenDieIds.has(die.id);
      if (showDie) {
        const isPicked = b.selected.includes(die.id);
        const vis = this.engine.visibleDie(die);
        const node = this.createDieNode(vis, slot.size, false, -1, isPicked);
        node.position.set(slot.cx, slot.cy);
        this.tableLayer.addChild(node);
        this.holdDiceNodes.push({ dieId: die.id, node, cx: slot.cx, cy: slot.cy });
      } else {
        this.holdPulseGfx.rect(slot.x - 2, slot.y - 2, slot.size + 4, slot.size + 4).stroke({ color: 0xf2cb6d, width: 3 });
      }
    }
    this.holdPulseGfx.alpha = 0;
    this.tableLayer.addChild(this.holdPulseGfx);

    // 存骰区右侧：原版「全部重洗 [coin] 2」按钮（带像素铜钱图标！）
    if (!this.busy && !this.tallyActive && (b.phase === 'choose' || (b.phase === 'ready' && b.used > 0))) {
      const washBtn = createButton({
        w: 152,
        h: 48,
        label: '全部重洗 2',
        icon: this.textures.bagua.coin,
        iconSize: 24,
        disabled: run.coins < 2,
        fontSize: 16,
        onClick: () => {
          soundEngine.unlock();
          soundEngine.tick(1);
          this.modal = 'wash_confirm';
          this.rebuild();
        },
      });
      washBtn.position.set(m.x + m.w - 184, 721);
      this.tableLayer.addChild(washBtn);
    }

    // 八卦石盘、5 颗新骰与锻金圆钮
    this.buildBaguaTray();
  }

  private buildBaguaTray(): void {
    const b = this.engine.battle;
    const { x: cx, y: cy } = ZONES.trayCenter;

    const ringSp = new Sprite(art('tray'));
    ringSp.width = 458;
    ringSp.height = 445;
    ringSp.position.set(cx-229, cy-210);
    this.tableLayer.addChild(ringSp);

    const glowSp = new Sprite(this.textures.bagua.ringGlow);
    glowSp.anchor.set(0.5);
    glowSp.blendMode = 'add';
    glowSp.position.set(cx, cy);
    glowSp.alpha = 0;
    this.baguaGlowSprite = glowSp;
    this.tableLayer.addChild(glowSp);

    // 5 颗新骰排布在八卦盘五芒星落点（摇盅动画期间隐藏已选的 ✓ 槽，避免与弹跳骰重叠）
    for (let i = 0; i < 5; i++) {
      const slot = this.freshSlotRect(i);
      const die = b.fresh[i];
      if (die && !this.hiddenDieIds.has(die.id)) {
        const isPicked = b.selected.includes(die.id);
        if (this.inMotion && isPicked) continue;
        const vis = this.engine.visibleDie(die);
        const node = this.createDieNode(vis, slot.size, false, -1, isPicked);
        node.position.set(slot.cx, slot.cy);
        this.tableLayer.addChild(node);
        this.freshDiceNodes.push({ dieId: die.id, node, cx: slot.cx, cy: slot.cy });
      }
    }

    // 中央锻金圆钮（摇盅期间隐藏，显露中枢八卦阵眼！）
    if (!this.inMotion) {
      const disabled = this.busy || (b.phase === 'choose' && b.redraw <= 0) || b.phase === 'cleared' || b.phase === 'lost';
      const label = b.phase === 'choose' ? '重摇' : '投骰';


      const btn = new Container();
      btn.position.set(cx, cy);
      const medSp = new Sprite(art('medal'));
      medSp.anchor.set(0.5);
      fitSprite(medSp, 118, 118);
      if (disabled) {
        medSp.tint = 0x708088;
        medSp.alpha = 0.65;
      }
      btn.addChild(medSp);

      const lbl = makeText(label, 24, disabled ? 0x202c32 : 0x2b1707, { bold: true });
      lbl.anchor.set(0.5);
      btn.addChild(lbl);

      if (!disabled) {
        btn.eventMode = 'static';
        btn.cursor = 'pointer';
        btn.on('pointerover', () => { btn.scale.set(1.04); });
        btn.on('pointerout', () => { btn.scale.set(1); });
        btn.on('pointerdown', () => { btn.scale.set(0.95); });
        btn.on('pointerup', () => {
          btn.scale.set(1.0);
          this.onCenterButtonClick();
        });
      }
      this.tableLayer.addChild(btn);
    }

    const noteStr =
      this.noteOverride !== null
        ? this.noteOverride
        : this.busy
          ? ''
          : b.phase === 'choose'
            ? (b.redraw
              ? `剩余重摇 ${b.redraw} / ${b.maxDraw} 次`
              : '本局重摇已用完')
            : `本局可重摇 ${b.redraw} 次`;
    const note = makeText(noteStr, 17, 0xf4f2f0, { bold: true, stroke: 0x131822 });
    note.anchor.set(0.5, 0);
    note.position.set(cx, 777);
    if (note.width > 198) note.scale.set(198 / note.width);
    this.noteTextNode = note;
    this.tableLayer.addChild(note);
  }

  /**
   * 构造居中锚点（0,0 为中心）的像素骰子节点，支持：
   * - 原版 `used` 已选源槽样式（内凹玄铁槽 + ✓ 勾号 + 彩色元素点数，点选即可退回）
   * - `shine` 点数亮光罩 (`light/1..6.png`)
   * - `elRing` 五行同色高亮双边 (`elGlow`)
   * - 真实按下拖拽（移动 > 6px 生成放大浮空副本，否则视为点击选入/退回）
   */
  /** 为骰子挂载 12 帧天照风像素黑焰光环（与验收预览 1:1 像素对齐） */
  private attachBlackFlameAura(
    parent: Container,
    size: number,
    mode: 'pips' | 'elem',
    el: ElementType,
    seed: number,
    faceSp?: Sprite,
  ): Sprite {
    const fSeq = mode === 'elem' ? this.textures.blackFlame.ink : this.textures.blackFlame.mosaic;
    const flameSp = new Sprite(fSeq[seed % fSeq.length]);
    flameSp.anchor.set(0.5);
    flameSp.scale.set(size / 18);
    flameSp.position.set(0, -size * 0.14);
    parent.addChildAt(flameSp, 0);
    this.cursedAnimNodes.push({ flameSp, faceSp, mode, el, seed });
    return flameSp;
  }

  private dieAnimSeed(dieId: string): number {
    let h = 0;
    for (let i = 0; i < dieId.length; i++) h = (h * 31 + dieId.charCodeAt(i)) | 0;
    return Math.abs(h);
  }

  private createDieNode(
    die: Die,
    size: number,
    inCast: boolean,
    castIdx: number,
    used: boolean,
    interactive = true,
  ): Container {
    const c = new Container();
    const col = ELEM_COLORS[die.el];
    const half = size * 0.5;
    const curseMode: 'pips' | 'elem' | null = die.blinded ? (die.blindedMode ?? 'pips') : null;
    const seed = this.dieAnimSeed(die.id);

    if (used) {
      // 1:1 复刻 v14.2 源槽「✓ 已选」半透明状态（黑焰骰绝不泄密隐藏信息！）
      const checkCol = curseMode === 'elem' ? 0x9b92b8 : col.gem;
      const usedText =
        curseMode === 'pips'
          ? `${die.el}?`
          : curseMode === 'elem'
            ? `?${die.n}`
            : `${die.el}${die.n}`;
      const ug = new Graphics();
      drawStonePanel(ug, -half, -half, size, size, { fill: 0x141d23, border: 0x596c75, rivets: false, alpha: 0.78 });
      ug.moveTo(-14, 0).lineTo(-4, 10).lineTo(15, -11).stroke({ color: checkCol, width: 3.5 });
      c.addChild(ug);
      const ut = makeText(usedText, 15, checkCol, { bold: true });
      ut.anchor.set(0.5);
      ut.position.set(0, half - 17);
      c.addChild(ut);
      c.alpha = 0.72;
      if (interactive && !this.busy && this.engine.battle.phase === 'choose') {
        c.eventMode = 'static';
        c.cursor = 'pointer';
        c.on('pointerup', () => this.onClickDie(die.id));
      }
      return c;
    }

    // 五行同色高亮双边 (`elGlow`，默认隐藏)
    const elRing = new Graphics();
    elRing.rect(-half + 4, -half + 2, size - 8, size - 4).stroke({ color: 0xfff8d0, width: 3 });
    elRing.rect(-half + 1, -half - 1, size - 2, size + 2).stroke({ color: col.gem, width: 4 });
    elRing.visible = false;
    elRing.label = 'elRing';
    c.addChild(elRing);

    // 物理骰子投影
    const shG = new Graphics();
    shG.rect(-size * 0.41, -size * 0.37, size * 0.82, size * 0.84).fill({ color: 0x071218, alpha: 0.55 });
    c.addChild(shG);

    const initTex =
      curseMode === 'pips'
        ? this.textures.diceMosaic[die.el][seed % 8]
        : curseMode === 'elem'
          ? this.textures.diceInk[die.n]
          : this.textures.dice[dieKey(die.el, die.n)];
    const sp = new Sprite(initTex);
    sp.anchor.set(0.5);
    const sc = (size * 0.88) / Math.max(sp.texture.width || 15, sp.texture.height || 16);
    sp.scale.set(sc);
    sp.position.set(0, -size * 0.04);
    sp.label = 'resin';
    c.addChild(sp);

    if (curseMode) {
      this.attachBlackFlameAura(c, size, curseMode, die.el, seed, curseMode === 'pips' ? sp : undefined);
    }

    // 计分高亮点数光罩：对应五行元素色高饱和高亮 + 同色外发光晕（按 6× 基准精准 0px 对齐骰面）
    const shine = new Sprite(this.textures.pipGlow[dieKey(die.el, die.n)] ?? this.textures.lights[die.n]);
    shine.anchor.set(0.5);
    shine.scale.set(this.textures.pipGlow[dieKey(die.el, die.n)] ? sc / 6 : sc);
    shine.position.set(0, -size * 0.04);
    shine.visible = false;
    shine.alpha = 0;
    shine.label = 'shine';
    c.addChild(shine);

    // 底部五行铭牌 (`sealBadge`)：墨煞吞行隐五行时改为暗黑「?」
    const badge = new Container();
    badge.label = 'badge';
    const g = new Graphics();
    const bw = Math.round(size * 0.36);
    const bh = Math.round(size * 0.26);
    g.rect(-bw * 0.5, half - bh + 2, bw, bh).fill({ color: 0x0a1b23 });
    g.rect(-bw * 0.5, half - bh + 2, bw, bh).stroke({ color: curseMode === 'elem' ? 0x4a4361 : col.deep, width: 2 });
    badge.addChild(g);
    const elTxt = makeText(
      curseMode === 'elem' ? '?' : die.el,
      Math.max(13, Math.round(bh * 0.72)),
      curseMode === 'elem' ? 0x9b92b8 : col.gem,
      { bold: true },
    );
    elTxt.anchor.set(0.5);
    elTxt.position.set(0, half - bh * 0.5 + 2);
    badge.addChild(elTxt);
    c.addChild(badge);

    // 灵骰/施法印记角标（术+2 / 玄+3 / 仙×1.5）
    const mk = die.tempMark || die.mark;
    if (mk) {
      const mkLabel = mk === '仙' ? '仙×1.5' : mk === '玄' ? '玄+3' : mk === '强术' ? '术+3' : '术+2';
      const mkBg = mk === '仙' ? 0x8c2416 : mk === '玄' ? 0x115748 : 0x4e2f70;
      const mkCol = mk === '仙' ? 0xffd966 : mk === '玄' ? 0x7cf5bc : 0xf5ce81;
      const mg = new Graphics();
      const mx0 = inCast ? -half - 2 : half - 44;
      mg.rect(mx0, -half - 4, 46, 18).fill({ color: mkBg, alpha: 0.96 });
      mg.rect(mx0, -half - 4, 46, 18).stroke({ color: mkCol, width: 1.5 });
      c.addChild(mg);
      const mt = makeText(mkLabel, 11, 0xfff4d0, { bold: true });
      mt.position.set(mx0 + 3, -half - 2);
      c.addChild(mt);
    }

    if (inCast && !this.busy && !this.tallyActive) {
      const xb = new Graphics();
      xb.rect(half - 22, -half, 22, 22).fill({ color: 0x0c1c23 });
      xb.rect(half - 22, -half, 22, 22).stroke({ color: curseMode === 'elem' ? 0x4a4361 : col.deep, width: 2 });
      c.addChild(xb);
      const xt = makeText('×', 16, curseMode === 'elem' ? 0x9b92b8 : col.gem, { bold: true });
      xt.anchor.set(0.5);
      xt.position.set(half - 11, -half + 11);
      c.addChild(xt);
    }

    if (die.locked) {
      const lg = new Graphics();
      lg.rect(-half, -half, size, size).fill({ color: 0x091a28, alpha: 0.62 });
      lg.rect(-half, -half, size, size).stroke({ color: PALETTE.cyan, width: 2 });
      c.addChild(lg);
      const lt = makeText('锁', 24, PALETTE.cyan, { bold: true, stroke: 0x061018 });
      lt.anchor.set(0.5);
      lt.position.set(0, -size * 0.05);
      c.addChild(lt);
    }

    if (interactive && !die.locked && !this.busy && this.engine.battle.phase === 'choose') {
      c.eventMode = 'static';
      c.cursor = 'pointer';
      c.on('pointerover', () => {
        if (!this.dragState) c.scale.set(1.04);
      });
      c.on('pointerout', () => {
        if (!this.dragState) c.scale.set(1.0);
      });
      c.on('pointerdown', (e: FederatedPointerEvent) => {
        if (this.busy || this.modal || this.dragState) return;
        const local = this.toLocal(e.global);
        this.dragState = {
          dieId: die.id,
          die,
          fromCastIdx: inCast ? castIdx : -1,
          startX: local.x,
          startY: local.y,
          moved: false,
          clone: null,
          sourceNode: c,
        };
      });
    }
    return c;
  }

  // ===== 真实拖拽系统（1:1 复刻 v14.2 pointermove/pointerup 换位/入列/退回） =====
  private onGlobalPointerMove(e: FederatedPointerEvent): void {
    const d = this.dragState;
    if (!d) return;
    const pt = this.toLocal(e.global);
    if (!d.moved && Math.hypot(pt.x - d.startX, pt.y - d.startY) < 7) return;
    if (!d.moved) {
      d.moved = true;
      const clone = this.createDieNode(d.die, 108, false, -1, false, false);
      clone.scale.set(1.08);
      clone.alpha = 0.94;
      this.dragLayer.addChild(clone);
      d.clone = clone;
      d.sourceNode.alpha = 0.32;
    }
    if (!d.clone) return;
    d.clone.position.set(pt.x, pt.y - 6);

    // 高亮悬停的目标出骰槽
    const hitCast = this.hitTestCastSlot(pt.x, pt.y);
    this.castDropRings.forEach((ring, i) => {
      ring.visible = hitCast === i && i !== d.fromCastIdx;
    });
  }

  private onGlobalPointerUp(e: FederatedPointerEvent): void {
    const d = this.dragState;
    if (!d) return;
    const pt = this.toLocal(e.global);
    this.cancelDrag();
    if (this.busy || this.modal || this.engine.battle.phase !== 'choose') return;

    if (!d.moved) {
      this.onClickDie(d.dieId);
      return;
    }

    const hitCast = this.hitTestCastSlot(pt.x, pt.y);
    if (hitCast >= 0) {
      if (d.fromCastIdx >= 0) {
        if (hitCast !== d.fromCastIdx) {
          this.engine.swapCastSlots(d.fromCastIdx, hitCast);
          soundEngine.dieClickSfx('swap');
          this.rebuild();
        }
      } else {
        const res = this.engine.placeDieInCast(d.dieId, hitCast);
        this.lastAddedCastDieId = d.dieId;
        soundEngine.dieClickSfx('pick');
        platform.vibrateLight();
        if (res.readyToCast) void this.resolveHandAnimated();
        else this.rebuild();
      }
      return;
    }

    // 从出骰区拖到空白/存骰/新骰区 => 退回或与目标骰子互换
    if (d.fromCastIdx >= 0) {
      const hitSrc = this.hitTestSourceDie(pt.x, pt.y);
      if (hitSrc && hitSrc !== d.dieId && !this.engine.battle.selected.includes(hitSrc)) {
        this.engine.placeDieInCast(hitSrc, d.fromCastIdx);
        soundEngine.dieClickSfx('swap');
        this.rebuild();
      } else {
        this.engine.removeCastSlot(d.fromCastIdx);
        soundEngine.dieClickSfx('drop');
        this.rebuild();
      }
    }
  }

  private hitTestCastSlot(x: number, y: number): number {
    for (let i = 0; i < 5; i++) {
      const r = this.castSlotRect(i);
      if (x >= r.x - 6 && x <= r.x + r.size + 6 && y >= r.y - 6 && y <= r.y + r.size + 6) return i;
    }
    return -1;
  }

  private hitTestSourceDie(x: number, y: number): string | null {
    for (const item of [...this.holdDiceNodes, ...this.freshDiceNodes]) {
      if (Math.hypot(x - item.cx, y - item.cy) <= 54) return item.dieId;
    }
    return null;
  }

  private cancelDrag(): void {
    if (!this.dragState) return;
    if (this.dragState.clone) {
      this.dragState.clone.destroy({ children: true });
    }
    if (!this.dragState.sourceNode.destroyed) {
      this.dragState.sourceNode.alpha = 1;
    }
    this.dragState = null;
    for (const r of this.castDropRings) r.visible = false;
  }

  private onClickDie(dieId: string): void {
    if (this.busy || this.modal) return;
    soundEngine.unlock();
    const res = this.engine.toggleSelect(dieId);
    soundEngine.dieClickSfx(res.selected ? 'pick' : 'drop');
    platform.vibrateLight();
    if (res.selected) this.lastAddedCastDieId = dieId;
    if (res.readyToCast) {
      void this.resolveHandAnimated();
    } else {
      this.rebuild();
    }
  }

  private onCenterButtonClick(): void {
    soundEngine.unlock();
    const b = this.engine.battle;
    if (b.phase === 'seed') void this.shakeCup('seed');
    else if (b.phase === 'ready') void this.shakeCup('roll');
    else if (b.phase === 'choose' && b.redraw > 0) void this.shakeCup('reroll');
  }

  private async performWashAnimated(): Promise<void> {
    if (this.busy) return;
    if (!this.engine.washPoolToSeed()) return;
    this.modal = null;
    this.lowPoolWarned = false;
    this.rebuild();
    await this.shakeCup('seed');
    await this.shakeCup('roll');
  }

  // =========================================================================
  // 1:1 复刻 v14.2 完整骰盅演出：盖盅 → 摇盅(clatter) → 揭盅 → 6 帧滚动 3 次弹跳
  // + 3 级青石落骰声(dieLandSfx) → 翻骰金币飞入(payLuck) → 错峰抛物线归位！
  // =========================================================================
  private async shakeCup(mode: 'seed' | 'roll' | 'reroll'): Promise<void> {
    const seed = mode === 'seed';
    const again = mode === 'reroll';
    const expected = seed ? 'seed' : again ? 'choose' : 'ready';
    const b = this.engine.battle;
    if (this.busy || this.modal || this.dragState || b.phase !== expected || (again && b.redraw < 1)) return;

    this.busy = true;
    this.inMotion = true;
    this.cancelDrag();
    this.clearMotionDice();

    const rest = this.cupRestPos();
    const { x: trayCx, y: trayCy } = ZONES.trayCenter;

    try {
      // 回风符触发额外重摇时先播符箓发动动画（1:1 v14.2 `game.js` line 891）
      if (again && b.redraw === 1 && this.engine.run.charms.includes(3)) {
        this.rebuild();
        await this.evokeCharmAnimation(3, '额外重摇', false, 0);
      }

      // 1. 盖盅降落（seed 模式轻快落盅 240ms；roll / reroll 模式 330ms 从右上方猛然罩下）
      this.cupSprite.visible = true;
      this.cupSprite.alpha = 1;
      this.cupSprite.rotation = 0;
      this.cupSprite.scale.set(344 / (this.textures.cup.width || 344), 338 / (this.textures.cup.height || 338));
      const baseSx = this.cupSprite.scale.x;
      const baseSy = this.cupSprite.scale.y;

      this.formulaOverride = seed ? '投出 3 颗存骰' : again ? '保留已选骰，重摇其余新骰' : '盖盅摇骰';
      this.noteOverride = '落盅';
      this.rebuild();
      await animateMs(seed ? 240 : 330, (q) => {
        if (q <= 0.86) {
          const p = q / 0.86;
          const pe = easeOutQuad(p);
          this.cupSprite.position.set(rest.x + 85 * (1 - pe), rest.y - (seed ? 220 : 305) * (1 - pe) + 6 * p);
          this.cupSprite.rotation = (((seed ? 16 : 21) * (1 - pe)) * Math.PI) / 180;
          const sc = lerp(seed ? 1.16 : 1.22, 0.985, pe);
          this.cupSprite.scale.set(baseSx * sc, baseSy * sc);
          this.cupSprite.alpha = Math.min(1, q / 0.35);
        } else {
          const p = (q - 0.86) / 0.14;
          this.cupSprite.position.set(rest.x, rest.y + 6 * (1 - p));
          this.cupSprite.rotation = 0;
          const sc = lerp(0.985, 1, p);
          this.cupSprite.scale.set(baseSx * sc, baseSy * sc);
          this.cupSprite.alpha = 1;
        }
      });

      // 2. 引擎抽骰（deferLuckCoins=true，待揭盅后播金币飞入入账！）
      let luckReward: LuckReward | null = null;
      let events: string[] = [];
      let rolledDice: Die[] = [];

      if (seed) {
        luckReward = this.engine.seedDice(true);
        rolledDice = this.engine.battle.keep.slice();
      } else if (again) {
        const res = this.engine.rerollLoose(Date.now(), true);
        luckReward = res.luckReward;
        rolledDice = this.engine.battle.fresh.filter((d) => res.rerolledIds.includes(d.id));
      } else {
        this.lastCast = null;
        const res = this.engine.rollFresh(Date.now(), true);
        luckReward = res.luckReward;
        events = res.events;
        rolledDice = this.engine.battle.fresh.slice();
      }

      this.hiddenDieIds = new Set(rolledDice.map((d) => d.id));
      this.formulaOverride = seed ? '投出 3 颗存骰' : again ? '保留已选骰，重摇其余新骰' : '摇骰中';
      this.noteOverride = '摇骰中';
      this.rebuild();

      // 3. 剧烈摇盅（4 次 330ms / 10 次 730ms）+ 21 声原版空腔哗啦声
      const swings = seed ? 4 : 10;
      const shakeDur = seed ? 330 : 730;
      soundEngine.clatter();
      await animateMs(shakeDur, (q) => {
        const pos = q * (swings + 1);
        const seg = Math.min(swings, Math.floor(pos));
        const frac = easeInOutQuad(pos - seg);
        const kf = (idx: number) => {
          if (idx <= 0 || idx > swings) return { x: 0, y: 0, rot: 0, sc: 1 };
          const i = idx - 1;
          const sgn = i % 2 ? -1 : 1;
          const k = Math.sin(((i + 1) / (swings + 1)) * Math.PI) * 0.52 + 0.48;
          return { x: sgn * 26 * k, y: -6 + Math.sin(i * 2.12) * 11 * k, rot: sgn * k * 9, sc: 1.018 };
        };
        const a = kf(seg);
        const c2 = kf(seg + 1);
        this.cupSprite.position.set(rest.x + lerp(a.x, c2.x, frac), rest.y + lerp(a.y, c2.y, frac));
        this.cupSprite.rotation = (lerp(a.rot, c2.rot, frac) * Math.PI) / 180;
        const sc = lerp(a.sc, c2.sc, frac);
        this.cupSprite.scale.set(baseSx * sc, baseSy * sc);
      });

      // 4. 在八卦盘内生成随机防碰撞散落骰子 + 揭盅飞离 + 6 帧翻滚 3 次物理弹跳！
      const scatter = rolledPositions(rolledDice.length);
      if (seed) scatter.sort((a, c2) => (a.x - 0.4 * a.y) - (c2.x - 0.4 * c2.y));

      const dieSize = seed ? 98 : ZONES.freshSize;
      const bodies: TumbleBody[] = rolledDice.map((d, idx) => {
        const vis = this.engine.visibleDie(d);
        const curseMode: 'pips' | 'elem' | null = vis.blinded ? (vis.blindedMode ?? 'pips') : null;
        const animSeed = this.dieAnimSeed(vis.id);
        const p = scatter[idx];
        const scatterX = trayCx + p.x;
        const scatterY = trayCy + p.y;
        const dst = seed
          ? this.holdSlotRect(this.engine.battle.keep.findIndex((x) => x.id === d.id))
          : this.freshSlotRect(this.engine.battle.fresh.findIndex((x) => x.id === d.id));

        const node = new Container();
        // 金色气运光环（payLuck 时亮起）
        const luckHalo = new Graphics();
        luckHalo.rect(-dieSize * 0.48, -dieSize * 0.48, dieSize * 0.96, dieSize * 0.96).stroke({ color: 0xfff8c4, width: 3 });
        luckHalo.rect(-dieSize * 0.52, -dieSize * 0.52, dieSize * 1.04, dieSize * 1.04).stroke({ color: 0xffbe3b, width: 4 });
        luckHalo.visible = false;
        node.addChild(luckHalo);

        const sh = new Graphics();
        sh.rect(-dieSize * 0.4, -dieSize * 0.35, dieSize * 0.8, dieSize * 0.8).fill({ color: 0x061018, alpha: 0.5 });
        node.addChild(sh);

        // 彻底杜绝穿帮：从揭盅滚落第 0 帧起，黑焰诅咒骰即以马赛克 / 漆黑墨骰 + 动态黑焰形态现身！
        const initResinTex =
          curseMode === 'pips'
            ? this.textures.diceMosaic[vis.el][animSeed % 8]
            : curseMode === 'elem'
              ? this.textures.diceInk[vis.n]
              : this.textures.dice[dieKey(vis.el, vis.n)];
        const resin = new Sprite(initResinTex);
        resin.anchor.set(0.5);
        const baseScale = (dieSize * 0.88) / Math.max(resin.texture.width || 15, resin.texture.height || 16);
        resin.scale.set(baseScale);
        resin.position.set(0, -dieSize * 0.04);
        node.addChild(resin);

        if (curseMode) {
          this.attachBlackFlameAura(node, dieSize, curseMode, vis.el, animSeed, curseMode === 'pips' ? resin : undefined);
        }

        const shine = new Sprite(this.textures.lights[vis.n]);
        shine.anchor.set(0.5);
        shine.scale.set(baseScale);
        shine.position.set(0, -dieSize * 0.04);
        shine.alpha = 0;
        node.addChild(shine);

        const badge = new Container();
        const col = ELEM_COLORS[vis.el];
        const bw = Math.round(dieSize * 0.36);
        const bh = Math.round(dieSize * 0.26);
        const bg = new Graphics();
        bg.rect(-bw * 0.5, dieSize * 0.5 - bh + 2, bw, bh).fill({ color: 0x0a1b23 });
        bg.rect(-bw * 0.5, dieSize * 0.5 - bh + 2, bw, bh).stroke({ color: curseMode === 'elem' ? 0x4a4361 : col.deep, width: 2 });
        const bt = makeText(
          curseMode === 'elem' ? '?' : vis.el,
          Math.max(13, Math.round(bh * 0.72)),
          curseMode === 'elem' ? 0x9b92b8 : col.gem,
          { bold: true },
        );
        bt.anchor.set(0.5);
        bt.position.set(0, dieSize * 0.5 - bh * 0.5 + 2);
        badge.addChild(bg, bt);
        badge.visible = false;
        node.addChild(badge);

        node.position.set(scatterX, scatterY);
        node.scale.set(0.77);
        // 骰子放在骰盅下方（index 0），保证揭盅时骰盅自然盖在上方飞走！
        this.motionLayer.addChildAt(node, 0);

        return {
          die: vis,
          node,
          resin,
          shine,
          luckHalo,
          badge,
          p,
          scatterX,
          scatterY,
          dstX: dst.cx,
          dstY: dst.cy,
          angle: Math.random() * 98 - 49,
          spin: (Math.random() > 0.5 ? 1 : -1) * (35 + Math.random() * 92),
          start: Math.random() * 0.16,
          phase: Math.random() * Math.PI * 2,
          curFrame: -1,
          bounces: 0,
          baseScale,
        };
      });

      this.setFormulaAndNote('骰子落定后自动归位', '揭盅');
      soundEngine.sound(300, 0.11, 0.036, 0.3);

      // 并行：骰盅扬起飞离 (420ms) + 骰子 3 次弹跳翻滚 (880ms / 755ms)
      const liftPromise = animateMs(420, (q) => {
        const e = easeInQuad(q);
        if (q <= 0.21) {
          const p = q / 0.21;
          this.cupSprite.position.set(rest.x - 5 * p, rest.y - 24 * p);
          this.cupSprite.rotation = ((-5 * p) * Math.PI) / 180;
          const sc = lerp(1, 1.04, p);
          this.cupSprite.scale.set(baseSx * sc, baseSy * sc);
          this.cupSprite.alpha = 1;
        } else if (q <= 0.68) {
          const p = (q - 0.21) / 0.47;
          this.cupSprite.position.set(rest.x + lerp(-5, 44, p), rest.y + lerp(-24, -219, p));
          this.cupSprite.rotation = (lerp(-5, 14, p) * Math.PI) / 180;
          const sc = lerp(1.04, 1.13, p);
          this.cupSprite.scale.set(baseSx * sc, baseSy * sc);
          this.cupSprite.alpha = 1;
        } else {
          const p = (q - 0.68) / 0.32;
          this.cupSprite.position.set(rest.x + lerp(44, 120, e), rest.y + lerp(-219, -403, e));
          this.cupSprite.rotation = (lerp(14, 23, p) * Math.PI) / 180;
          const sc = lerp(1.13, 1.18, p);
          this.cupSprite.scale.set(baseSx * sc, baseSy * sc);
          this.cupSprite.alpha = 1 - p;
        }
      });

      const tumblePromise = animateMs(seed ? 880 : 755, (t) => {
        for (const a of bodies) {
          const u = clamp01((t - 0.16 - a.start) / 0.68);
          const q = 1 - u;
          const h = Math.abs(Math.sin(u * Math.PI * 2.95)) * q * q * 45;
          const X = a.scatterX - a.p.x * 0.48 * q * q + Math.sin(a.phase) * 17 * q;
          const Y = a.scatterY - a.p.y * 0.48 * q * q + Math.cos(a.phase) * 17 * q - h;
          const f = Math.round(6 * q * q);
          if (a.curFrame !== f) {
            const cMode = a.die.blinded ? (a.die.blindedMode ?? 'pips') : null;
            if (cMode === 'pips') {
              const mFrames = this.textures.diceMosaic[a.die.el];
              if (mFrames?.length) a.resin.texture = mFrames[(f + this.dieAnimSeed(a.die.id)) % mFrames.length];
            } else if (cMode === 'elem') {
              const spinN = f === 0 ? a.die.n : ((a.die.n + f - 1) % 6) + 1;
              a.resin.texture = this.textures.diceInk[spinN];
            } else {
              const frames = this.textures.diceSpin[dieKey(a.die.el, a.die.n)];
              if (frames?.[f]) a.resin.texture = frames[f];
            }
            a.curFrame = f;
          }
          a.node.position.set(X, Y);
          a.node.rotation = ((a.angle + a.spin * q * q) * Math.PI) / 180;
          a.node.scale.set(0.82 + h * 0.003 + (f ? 0.32 : 0));

          if (a.bounces === 0 && u >= 0.33) { a.bounces = 1; soundEngine.dieLandSfx(0); }
          else if (a.bounces === 1 && u >= 0.67) { a.bounces = 2; soundEngine.dieLandSfx(1); }
          else if (a.bounces === 2 && u >= 0.97) { a.bounces = 3; soundEngine.dieLandSfx(2); }
        }
      });

      await Promise.all([liftPromise, tumblePromise]);
      this.cupSprite.visible = false;

      // 落定后确保回到清晰正面贴图并显示底标（黑焰诅咒骰绝不切回明面！）
      for (const a of bodies) {
        const cMode = a.die.blinded ? (a.die.blindedMode ?? 'pips') : null;
        if (cMode === 'pips') {
          a.resin.texture = this.textures.diceMosaic[a.die.el][this.dieAnimSeed(a.die.id) % 8];
        } else if (cMode === 'elem') {
          a.resin.texture = this.textures.diceInk[a.die.n];
        } else {
          a.resin.texture = this.textures.dice[dieKey(a.die.el, a.die.n)];
        }
        a.badge.visible = true;
      }
      this.setFormulaAndNote(undefined, seed ? '初始存骰' : again ? '重摇结果' : '本轮新骰');

      // 5. 翻出牌型购买点奖励完整演出 (`payLuck`：金边弹跳 + 金徽与 4 颗金星拖尾飞入左上购买点！)
      let rewarded = false;
      if (luckReward && luckReward.value > 0) {
        rewarded = true;
        await this.playLuckRewardFlight(luckReward, bodies);
      }

      // 播放 BOSS 免疫钟鸣或提示
      for (const ev of events) {
        if (ev.includes('免疫')) soundEngine.immuneChime();
      }
      if (!rewarded && events.length) this.showToast(events[0], 2.3);

      // 停顿展示结果再归位（有金币飞行则缩短停顿）
      await delay(rewarded ? 240 : 880);

      // 6. 错峰抛物线归位动画（存骰 arc=32px 飞入左下存骰槽 / 新骰 arc=7px 归入五芒星盘位）
      this.setFormulaAndNote(seed ? '' : undefined, seed ? '存骰归位' : '归位');
      const stagger = seed ? 0.1 : 0.026;
      const travel = seed ? 0.8 : 0.89;
      const arc = seed ? 32 : 7;
      await animateMs(seed ? 560 : 375, (t) => {
        for (let i = 0; i < bodies.length; i++) {
          const a = bodies[i];
          const p = clamp01((t - i * stagger) / travel);
          const q = 1 - p * p * (3 - 2 * p);
          a.node.position.set(
            a.dstX + (a.scatterX - a.dstX) * q,
            a.dstY + (a.scatterY - a.dstY) * q - arc * Math.sin(Math.PI * p),
          );
          a.node.rotation = (a.angle * q * Math.PI) / 180;
          a.node.scale.set(1 - q * 0.18);
        }
      });
    } finally {
      this.cupSprite.visible = false;
      this.clearMotionDice();
      this.hiddenDieIds.clear();
      this.inMotion = false;
      this.formulaOverride = null;
      this.noteOverride = null;
      this.busy = false;
      this.rebuild();

      // 1:1 复刻 v14.2 骰池不足 5 颗提醒弹窗
      if (this.engine.battle.pool.length >= 5) {
        this.lowPoolWarned = false;
      } else if (!this.lowPoolWarned && this.engine.battle.phase === 'choose' && !this.modal) {
        this.lowPoolWarned = true;
        this.modal = 'low_pool';
        this.rebuild();
      }
    }
  }

  /** 1:1 复刻 v14.2 `payLuck()`：骰子逐颗亮金边弹跳 + 中央金徽 + 4 颗金星拖尾弧线飞入购买点！ */
  private async playLuckRewardFlight(reward: LuckReward, bodies: TumbleBody[]): Promise<void> {
    const hits = bodies.filter((b) => reward.ids.includes(b.die.id));
    const quiet = bodies.filter((b) => !reward.ids.includes(b.die.id));
    quiet.forEach((b) => { b.node.alpha = 0.46; });

    // 中央结算铭牌（位于 5 颗出骰下方）
    const midCx = ZONES.middle.x + ZONES.middle.w * 0.5;
    const plaque = new Container();
    plaque.position.set(midCx, BELOW_CAST_Y);
    const labelStr = `${reward.names}${reward.charBonus ? ` (玄符+${reward.charBonus})` : ''}`;
    const lTxt = makeText(labelStr, 20, 0xffe99e, { bold: true });
    const vSp = new Sprite(getChunkyTexture(`+${reward.value}`, { scale: 3, outline: '#3b1d05', top: '#fffce0', mid: '#ffd966', bot: '#d48d28' }));
    const pw = lTxt.width + vSp.width + 68;
    const ph = 52;
    const pg = new Graphics();
    drawStonePanel(pg, -pw * 0.5, -ph * 0.5, pw, ph, { fill: 0x523410, border: 0xffd767, rivets: false });
    plaque.addChild(pg);
    lTxt.anchor.set(0, 0.5);
    lTxt.position.set(-pw * 0.5 + 18, 0);
    const coinSp = new Sprite(this.textures.bagua.coin);
    coinSp.anchor.set(0.5);
    fitSprite(coinSp, 30, 30);
    coinSp.position.set(lTxt.x + lTxt.width + 20, 0);
    vSp.anchor.set(0, 0.5);
    vSp.position.set(coinSp.x + 18, 0);
    plaque.addChild(lTxt, coinSp, vSp);
    this.fxLayer.addChild(plaque);
    if (this.formulaTextNode) this.formulaTextNode.visible = false;

    this.addSpring(plaque, 0.24, (q) => {
      const sc = q < 0.35 ? lerp(0.85, 1.16, q / 0.35) : lerp(1.16, 1.0, (q - 0.35) / 0.65);
      plaque.scale.set(sc);
    });

    // 逐颗点亮触发奖励的骰子金边 + 弹跳 + 金星 + 递增脆音
    for (let i = 0; i < hits.length; i++) {
      const h = hits[i];
      h.luckHalo.visible = true;
      if (!h.die.blinded || h.die.blindedMode === 'elem') h.shine.alpha = 1;
      const baseY = h.node.y;
      this.addSpring(h.node, 0.3, (q) => {
        const peak = Math.sin(q * Math.PI);
        h.node.y = baseY - peak * 8;
        h.node.scale.set(0.82 + peak * 0.18);
      });
      this.spawnStars(h.node.x, h.node.y, 0xffd966, 10);
      soundEngine.tick(i + 1, true);
      await delay(105);
    }
    await delay(200);

    // 生成飞行金徽 `+value` + 4 颗金色尾迹光球 (`coinTrail`) 弧线飞入左上角购买点！
    const sx = midCx;
    const sy = BELOW_CAST_Y;
    const ex = this.moneyCardCenter.x;
    const ey = this.moneyCardCenter.y;
    const mx = (sx + ex) * 0.5;
    const my = Math.min(sy, ey) - 68;

    const fly = new Container();
    const fg = new Graphics();
    drawStonePanel(fg, -52, -24, 104, 48, { fill: 0x3f260c, border: 0xffe07c, rivets: false });
    const fc = new Sprite(this.textures.bagua.coin);
    fc.anchor.set(0.5);
    fitSprite(fc, 30, 30);
    fc.position.set(-24, 0);
    const fv = new Sprite(getChunkyTexture(`+${reward.value}`, { scale: 3, outline: '#2e1505', top: '#fffce0', mid: '#ffe07c', bot: '#d48d28' }));
    fv.anchor.set(0.5);
    fv.position.set(14, 0);
    fly.addChild(fg, fc, fv);
    fly.position.set(sx, sy);
    this.fxLayer.addChild(fly);

    const trails: Graphics[] = [];
    for (let k = 0; k < 4; k++) {
      const orb = new Graphics();
      orb.rect(-6, -6, 12, 12).fill({ color: 0xffe483 });
      orb.rect(-3, -3, 6, 6).fill({ color: 0xffffff });
      orb.position.set(sx, sy);
      this.fxLayer.addChild(orb);
      trails.push(orb);
    }

    soundEngine.sound(660, 0.14, 0.045, 1.45);
    const bez = (p: number, offsetY = 0) => {
      const inv = 1 - p;
      return {
        x: inv * inv * sx + 2 * inv * p * mx + p * p * ex,
        y: inv * inv * sy + 2 * inv * p * (my + offsetY) + p * p * ey,
      };
    };

    await animateMs(540, (t) => {
      const p = clamp01(t / 0.9);
      const pe = easeInOutQuad(p);
      const pos = bez(pe);
      fly.position.set(pos.x, pos.y);
      fly.scale.set(p < 0.46 ? lerp(0.88, 1.24, p / 0.46) : lerp(1.24, 0.76, (p - 0.46) / 0.54));

      trails.forEach((orb, k) => {
        const tp = clamp01((t - (k + 1) * 0.06) / 0.8);
        if (tp <= 0 || tp >= 1) {
          orb.alpha = 0;
          return;
        }
        const tpos = bez(easeInOutQuad(tp), (k % 2 ? -1 : 1) * 11);
        orb.position.set(tpos.x, tpos.y);
        orb.scale.set(tp < 0.5 ? lerp(0.8, 1.15, tp * 2) : lerp(1.15, 0.25, (tp - 0.5) * 2));
        orb.alpha = tp < 0.7 ? 0.92 : (1 - tp) / 0.3;
      });
    });

    fly.destroy({ children: true });
    trails.forEach((o) => o.destroy());

    // 飞抵瞬间入账：购买点跳涨弹性放大 + 16 颗金星 + charm 音效！
    this.engine.creditLuckCoins(reward.value);
    if (this.moneyValueText) {
      this.moneyValueText.text = String(this.engine.run.coins);
      const mt = this.moneyValueText;
      this.addSpring(mt, 0.28, (q) => {
        const sc = q < 0.32 ? lerp(0.95, 1.48, q / 0.32) : lerp(1.48, 1.0, (q - 0.32) / 0.68);
        mt.scale.set(sc);
      });
    }
    this.spawnStars(ex, ey, 0xffd966, 16);
    soundEngine.sample('charm', 0.34, 1.22);
    soundEngine.tick(5, true);
    this.showToast(`${reward.names}  购买点 +${reward.value}`, 2.0);
    await delay(240);

    plaque.destroy({ children: true });
    if (this.formulaTextNode) this.formulaTextNode.visible = true;
    hits.forEach((h) => { h.luckHalo.visible = false; h.shine.alpha = 0; });
    quiet.forEach((b) => { b.node.alpha = 1; });
  }

  /**
   * 1:1 复刻 v14.2 完整符箓发动飞入演出 (`evoke`)：
   * 符箓卷轴从左侧栏对应符槽起飞 → 抛物线翻滚旋转 → 战场中央闪白放大 → 魔法阵展开 + 铭牌滑入！
   */
  private async evokeCharmAnimation(charmId: number, label: string, isXMult: boolean, order: number, customName?: string): Promise<void> {
    const q = CHARMS[charmId];
    const name = q?.name ?? customName ?? '觉醒技';
    const tier = q?.tier ?? 1;
    const colHex = isXMult ? '#ff9068' : SEAL_TIER_HEX[tier] ?? '#76f2be';
    const colNum = isXMult ? 0xff9068 : SEAL_TIER_NUM[tier] ?? 0x76f2be;
    const slotIdx = this.engine.run.charms.indexOf(charmId);
    const origin = slotIdx >= 0 && this.charmSlotCenters[slotIdx]
      ? this.charmSlotCenters[slotIdx]
      : { x: 140, y: 420 };

    const dstArtX = ZONES.arena.x + ZONES.arena.w * 0.36;
    const dstArtY = 200;
    const bannerX = dstArtX + 188;

    this.arenaEngine.proc = { at: performance.now(), duration: 800, col: colHex };
    soundEngine.duck(0.57, 0.62);
    soundEngine.sound(580, 0.17, 0.04, 2.6, 0, 'noise');
    soundEngine.sample('charm', 0.5, 1 + order * 0.1, 0.13);
    soundEngine.sound(166, 0.28, 0.08, 0.4, 0.17);
    this.spawnStars(origin.x, origin.y, colNum, 16);

    const flashGfx = new Graphics();
    flashGfx.circle(0, 0, 56).fill({ color: 0xfff8d6, alpha: 0.72 });
    flashGfx.visible = false;
    this.fxLayer.addChild(flashGfx);

    const art = charmId >= 0 && this.textures.charms[charmId]
      ? new Sprite(this.textures.charms[charmId])
      : new Sprite(this.textures.bagua.taijiSeal);
    art.anchor.set(0.5);
    const fullScale = charmId >= 0
      ? Math.min(130 / (art.texture.width || 1), 215 / (art.texture.height || 1))
      : 1.9;
    this.fxLayer.addChild(art);

    const banner = new Container();
    const bg = new Graphics();
    bg.rect(-140, -56, 280, 112).fill({ color: 0x081720, alpha: 0.92 });
    bg.rect(-140, -56, 280, 3).fill({ color: colNum });
    bg.rect(-140, 53, 280, 3).fill({ color: colNum });
    const n1 = makeText(name, 30, 0xfff0be, { bold: true, stroke: 0x123139 });
    n1.anchor.set(0.5);
    n1.position.set(0, -20);
    const n2 = makeText(label, label.length > 6 ? 22 : 28, colNum, { bold: true, stroke: 0x123139 });
    n2.anchor.set(0.5);
    n2.position.set(0, 22);
    banner.addChild(bg, n1, n2);
    banner.position.set(bannerX - 35, dstArtY);
    banner.alpha = 0;
    this.fxLayer.addChild(banner);

    const dx = origin.x - dstArtX;
    const dy = origin.y - dstArtY;
    await animateMs(780, (t) => {
      // 符箓起飞翻滚轨迹（1:1 v14.2 6 段关键帧）
      if (t < 0.14) {
        const p = t / 0.14;
        art.position.set(dstArtX + lerp(dx, dx * 0.46, p), dstArtY + lerp(dy, dy * 0.22 - 63, p));
        art.scale.set(fullScale * lerp(0.55, 0.95, p));
        art.rotation = (lerp(-20, 17, p) * Math.PI) / 180;
        art.alpha = 1;
      } else if (t < 0.27) {
        const p = (t - 0.14) / 0.13;
        art.position.set(dstArtX + dx * 0.46 * (1 - p), dstArtY + (dy * 0.22 - 63) * (1 - p));
        art.scale.set(fullScale * lerp(0.95, 1.32, p));
        art.rotation = (lerp(17, -8, p) * Math.PI) / 180;
        flashGfx.visible = true;
        flashGfx.position.set(art.x, art.y);
        flashGfx.alpha = Math.sin(p * Math.PI) * 0.85;
        flashGfx.scale.set(lerp(0.8, 1.4, p));
      } else if (t < 0.4) {
        const p = (t - 0.27) / 0.13;
        flashGfx.visible = false;
        art.position.set(dstArtX, dstArtY);
        art.scale.set(fullScale * lerp(1.32, 1.0, p));
        art.rotation = (lerp(-8, 0, p) * Math.PI) / 180;
      } else if (t < 0.84) {
        const p = (t - 0.4) / 0.44;
        art.position.set(dstArtX, dstArtY);
        art.scale.set(fullScale * lerp(1.0, 1.08, p));
        art.rotation = 0;
        art.alpha = 1;
      } else {
        const p = (t - 0.84) / 0.16;
        art.position.set(dstArtX, dstArtY - 23 * p);
        art.scale.set(fullScale * lerp(1.08, 0.7, p));
        art.alpha = 1 - p;
      }

      // 铭牌从左侧滑入并停顿淡出
      if (t > 0.16) {
        const bt = (t - 0.16) / 0.84;
        if (bt < 0.2) {
          const p = easeOutQuad(bt / 0.2);
          banner.x = bannerX - 35 * (1 - p);
          banner.alpha = p;
        } else if (bt < 0.84) {
          banner.x = bannerX;
          banner.alpha = 1;
        } else {
          banner.alpha = 1 - (bt - 0.84) / 0.16;
        }
      }
    });

    this.arenaEngine.proc = null;
    flashGfx.destroy();
    art.destroy();
    banner.destroy({ children: true });
  }

  /**
   * 1:1 复刻 v14.2 `collectKeep()`：
   * 每手结算后，未选中的新骰记住它们在八卦盘/存骰区的原始坐标，错峰高抛弧线飞入左下存骰槽！
   */
  private async collectKeepAnimated(prevPositions: Map<string, { x: number; y: number }>): Promise<void> {
    const keepList = this.engine.battle.keep;
    const movers: Array<{ die: Die; node: Container; sx: number; sy: number; ex: number; ey: number; fromTray: boolean }> = [];

    for (let i = 0; i < keepList.length; i++) {
      const die = keepList[i];
      const src = prevPositions.get(die.id);
      const dst = this.holdSlotRect(i);
      if (!src) continue;
      const dist = Math.hypot(src.x - dst.cx, src.y - dst.cy);
      if (dist < 4) continue;
      movers.push({
        die: this.engine.visibleDie(die),
        node: this.createDieNode(this.engine.visibleDie(die), 98, false, -1, false, false),
        sx: src.x,
        sy: src.y,
        ex: dst.cx,
        ey: dst.cy,
        fromTray: src.x - dst.cx > 200,
      });
    }

    if (!movers.length) return;

    this.hiddenDieIds = new Set(movers.map((m) => m.die.id));
    this.formulaOverride = '';
    this.noteOverride = '存骰归位';
    this.rebuild();

    for (const m of movers) {
      m.node.position.set(m.sx, m.sy);
      this.motionLayer.addChild(m.node);
    }

    await Promise.all(
      movers.map(
        (m, idx) =>
          new Promise<void>((resolve) => {
            window.setTimeout(() => {
              const dur = m.fromTray ? 540 : 350;
              const lift = m.fromTray ? 50 : 14;
              const tilt = m.fromTray ? -11 : 0;
              void animateMs(dur, (t) => {
                const e = easeInOutQuad(t);
                const q = 1 - e;
                const arcLift = lift * Math.sin(t * Math.PI);
                m.node.position.set(m.ex + (m.sx - m.ex) * q, m.ey + (m.sy - m.ey) * q - arcLift);
                m.node.rotation = ((tilt * Math.sin(t * Math.PI)) * Math.PI) / 180;
                const sc = t < 0.42 ? lerp(1, 1.07, t / 0.42) : lerp(1.07, 1, (t - 0.42) / 0.58);
                m.node.scale.set(sc);
              }).then(resolve);
            }, idx * 68);
          }),
      ),
    );

    soundEngine.sound(225, 0.09, 0.032, 0.45);
    this.clearMotionDice();
    this.hiddenDieIds.clear();
    this.formulaOverride = null;
    this.noteOverride = null;
  }

  /** 将盘面所有可见骰子（出骰区 / 存骰区 / 八卦新骰盘）逐波去色灰化、剥蚀裂纹并化作上升飞灰消散 */
  private setAshColorMatrix(cm: ColorMatrixFilter, p: number): void {
    const s = clamp01(p * 1.55); // 快速褪去五行彩光变为冷灰烬色
    const b = lerp(1, 0.56, clamp01(p));
    const inv = 1 - s;
    const r = 0.299 * s;
    const g = 0.587 * s;
    const bl = 0.114 * s;
    cm.matrix = [
      (r + inv) * b, g * b, bl * b, 0, 0,
      r * b, (g + inv) * b, bl * b, 0, 0,
      r * b, g * b, (bl + inv) * b, 0, 0,
      0, 0, 0, 1, 0,
    ];
  }

  private drawAshErosionOverlay(ov: Graphics, p: number, seed: number): void {
    ov.clear();
    if (p < 0.12) return;
    const q = clamp01((p - 0.12) / 0.88);
    // 顶部向右蔓延的灰烬剥蚀缺口与冷灰裂纹
    const specks = Math.floor(8 + q * 22);
    for (let i = 0; i < specks; i++) {
      const h1 = Math.sin((seed + i * 17) * 12.9898) * 43758.5453;
      const h2 = Math.sin((seed + i * 31) * 78.233) * 43758.5453;
      const fx = h1 - Math.floor(h1);
      const fy = h2 - Math.floor(h2);
      // 优先从右上角向左下蔓延风化
      const threshold = (1 - fx) * 0.45 + fy * 0.55;
      if (threshold > q * 1.18) continue;
      const rx = (fx - 0.5) * 86;
      const ry = (fy - 0.5) * 86;
      const sz = 4 + ((i * 7 + seed) % 6);
      const col = i % 3 === 0 ? 0x1a2229 : i % 3 === 1 ? 0x5c636b : 0xb8c0c8;
      ov.rect(rx, ry, sz, sz).fill({ color: col, alpha: 0.55 + q * 0.35 });
    }
  }

  private async disintegrateVisibleDiceToAsh(): Promise<void> {
    const allItems = [...this.castDiceNodes, ...this.holdDiceNodes, ...this.freshDiceNodes];
    if (this.activeBreakdownBar && !this.activeBreakdownBar.destroyed) {
      const hb = this.activeBreakdownBar;
      void animateMs(260, (q) => {
        if (!hb.destroyed) hb.alpha = 1 - q;
      });
    }
    if (!allItems.length) return;

    soundEngine.sound(460, 0.42, 0.045, 0.38, 0.04, 'noise');
    soundEngine.sound(1120, 0.36, 0.025, 0.65, 0.09, 'noise');

    await Promise.all(
      allItems.map(
        (item, idx) =>
          new Promise<void>((resolve) => {
            window.setTimeout(() => {
              const node = item.node;
              if (node.destroyed) {
                resolve();
                return;
              }
              const resin = node.getChildByLabel('resin') as Sprite | null;
              if (!resin) {
                // 源槽「✓ 已选」半透明占格同步悄然淡去
                const startAlpha = node.alpha;
                void animateMs(340, (q) => {
                  if (!node.destroyed) node.alpha = lerp(startAlpha, 0, easeOutQuad(q));
                }).then(resolve);
                return;
              }

              // 关闭残留高亮框与点数光晕
              const shine = node.getChildByLabel('shine');
              const elRing = node.getChildByLabel('elRing');
              if (shine) shine.visible = false;
              if (elRing) elRing.visible = false;

              const cm = new ColorMatrixFilter();
              node.filters = [cm];
              const ov = new Graphics();
              node.addChild(ov);

              const baseX = node.x;
              const baseY = node.y;
              const seed = this.dieAnimSeed(item.dieId);
              let lastBurstStep = -1;

              void animateMs(720, (rawQ) => {
                if (node.destroyed) return;
                const p = easeInOutQuad(rawQ);
                this.setAshColorMatrix(cm, rawQ);
                this.drawAshErosionOverlay(ov, rawQ, seed);

                // 化灰风化震颤 + 轻烟微升微缩
                const jitter = rawQ > 0.15 && rawQ < 0.85 ? (Math.sin(rawQ * 58 + seed) * 1.4 * (1 - rawQ)) : 0;
                node.position.set(baseX + p * 14 + jitter, baseY - p * 20);
                node.scale.set(lerp(1, 0.84, rawQ * rawQ));
                node.alpha = rawQ < 0.24 ? 1 : lerp(1, 0, easeInQuad((rawQ - 0.24) / 0.76));

                const step = Math.floor(rawQ * 6);
                if (step > lastBurstStep && step <= 5) {
                  lastBurstStep = step;
                  this.spawnAshDust(baseX + p * 10, baseY - p * 12, step >= 4 ? 7 : 5, 34);
                }
              }).then(() => {
                if (!node.destroyed) {
                  node.alpha = 0;
                  node.visible = false;
                  node.filters = [];
                }
                resolve();
              });
            }, idx * 38);
          }),
      ),
    );
  }

  /** 小关过关专属：仅覆盖上方对战区（ZONES.arena）的半透明黑幕 + 买点跳涨，下方盘面保持可见以呈现骰子化灰动画 */
  private async playArenaOnlyClearCurtain(coinsBefore: number, goShop: boolean): Promise<void> {
    const r = this.engine.battle.receipt;
    if (!r) return;
    const st = this.engine.currentStage();
    const run = this.engine.run;
    const nxt = stageAt(this.engine.battle.index + 1, run.realm);
    const gained = r.base + r.bonus + (r.bossBonus || 0);
    const nextNote = nxt.sceneId !== st.sceneId ? `将入新境 · ${nxt.sceneName}` : '';

    this.curtainLayer.removeChildren().forEach((c) => c.destroy({ children: true }));
    const a = ZONES.arena;
    const cx = a.x + a.w * 0.5;
    const cy = a.y + a.h * 0.5;

    const root = new Container();
    const bg = new Graphics();
    bg.rect(a.x, a.y, a.w, a.h).fill({ color: 0x050a11, alpha: 0.9 });
    // 上下金线饰边与底部对战区分割辉线
    bg.rect(cx - 250, a.y + 42, 500, 2).fill({ color: 0xe6b458, alpha: 0.75 });
    bg.rect(cx - 250, a.y + a.h - 46, 500, 2).fill({ color: 0xe6b458, alpha: 0.55 });
    bg.rect(a.x, a.y + a.h - 3, a.w, 3).fill({ color: 0x8a754c, alpha: 0.85 });
    bg.eventMode = 'static';
    bg.cursor = 'pointer';
    root.addChild(bg);

    const title = makeText(`第 ${st.stageNum} 局 · 驱邪破阵`, 34, 0xffe6a1, { bold: true, stroke: 0x3b1e0e });
    title.anchor.set(0.5);
    title.position.set(cx, a.y + 84);

    const sub = makeText(`已驱除 ${st.name}${nextNote ? `  ·  ${nextNote}` : ''}`, 17.5, 0x9ec8be, { bold: true });
    sub.anchor.set(0.5);
    sub.position.set(cx, a.y + 124);

    // 居中赏金与调息横幅
    const purse = new Container();
    purse.position.set(cx, cy + 16);
    const pg = new Graphics();
    drawStonePanel(pg, -280, -40, 560, 80, { fill: 0x131d24, border: 0xd9aa52, alpha: 0.95 });
    pg.rect(-12, -24, 1.5, 48).fill({ color: 0x3d515c });
    const coinSp = new Sprite(this.textures.bagua.coin);
    coinSp.anchor.set(0.5);
    fitSprite(coinSp, 44, 44);
    coinSp.position.set(-228, 0);
    const numSp = new Sprite(
      getChunkyTexture(String(coinsBefore), { scale: 3.5, outline: '#2e1905', top: '#fff6cf', mid: '#ffe082', bot: '#c4852b' }),
    );
    numSp.anchor.set(1, 0.5);
    numSp.position.set(-108, 0);
    const gainSp = new Sprite(
      getChunkyTexture(`+${gained}`, { scale: 2.8, outline: '#0c3526', top: '#e4fff0', mid: '#7cf2bb', bot: '#2ea67a' }),
    );
    gainSp.anchor.set(0, 0.5);
    gainSp.position.set(-94, 0);

    const rewardParts = [
      `过关 +${r.base}`,
      r.bonus ? `余血 +${r.bonus}` : '',
    ].filter(Boolean).join('   ·   ');
    const rLine1 = makeText(rewardParts, 16, 0xefe0ba, { bold: true });
    rLine1.position.set(12, -22);
    const rLine2 = makeText(`战后调息：气血 ${fmtHp(r.nextHpHalf)} / ${fmtHp(run.maxHpHalf)}`, 14.5, 0x89d6b8);
    rLine2.position.set(12, 6);
    purse.addChild(pg, coinSp, numSp, gainSp, rLine1, rLine2);

    const hint = makeText(
      `${goShop ? '即将自动前往山门黑市…' : '即将自动进入下一关…'}   （点击对战区可立即跳过）`,
      14.5,
      0xc7ba99,
    );
    hint.anchor.set(0.5);
    hint.position.set(cx, a.y + a.h - 24);

    root.addChild(title, sub, purse, hint);
    root.alpha = 0;
    this.curtainLayer.addChild(root);

    let skipped = false;
    let skipResolver: (() => void) | null = null;
    bg.on('pointerup', () => {
      skipped = true;
      soundEngine.tick(2);
      if (skipResolver) {
        const fn = skipResolver;
        skipResolver = null;
        fn();
      }
    });
    const waitInterruptible = (ms: number) =>
      new Promise<void>((resolve) => {
        if (skipped) { resolve(); return; }
        const id = window.setTimeout(() => {
          skipResolver = null;
          resolve();
        }, ms);
        skipResolver = () => {
          window.clearTimeout(id);
          resolve();
        };
      });

    await animateMs(200, (q) => { if (!root.destroyed) root.alpha = skipped ? 1 : q; });
    await waitInterruptible(110);

    const steps = Math.max(1, gained);
    const stepMs = Math.max(32, Math.floor(320 / steps));
    for (let i = 1; i <= steps; i++) {
      if (skipped) break;
      numSp.texture = getChunkyTexture(String(coinsBefore + i), {
        scale: 3.5, outline: '#2e1905', top: '#fff6cf', mid: '#ffe082', bot: '#c4852b',
      });
      if (this.moneyValueText && !this.moneyValueText.destroyed) {
        this.moneyValueText.text = String(coinsBefore + i);
      }
      if (i === 1 || i === steps || i % 2 === 0) {
        numSp.scale.set(1.18);
        this.addSpring(numSp, 0.13, (q) => { numSp.scale.set(lerp(1.18, 1.0, q)); });
        soundEngine.tick(Math.min(7, i), true);
      }
      await waitInterruptible(stepMs);
    }

    if (!numSp.destroyed) {
      numSp.texture = getChunkyTexture(String(coinsBefore + gained), {
        scale: 3.5, outline: '#2e1905', top: '#fff6cf', mid: '#ffe082', bot: '#c4852b',
      });
    }
    if (this.moneyValueText && !this.moneyValueText.destroyed) {
      this.moneyValueText.text = String(run.coins);
    }

    if (!skipped) {
      this.addSpring(purse, 0.22, (q) => {
        const sc = q < 0.35 ? lerp(1, 1.08, q / 0.35) : lerp(1.08, 1, (q - 0.35) / 0.65);
        purse.scale.set(sc);
      });
      this.spawnStars(cx - 120, cy + 16, 0xffd966, 16);
      soundEngine.sample('charm', 0.34, 1.15);
      await waitInterruptible(620);
    }

    if (goShop) {
      await animateMs(skipped ? 90 : 180, (q) => { if (!root.destroyed) root.alpha = 1 - q; });
      this.curtainLayer.removeChildren().forEach((c) => c.destroy({ children: true }));
    } else {
      // 直接进下一小关：先隐去文字与赏金栏、保持对战区纯黑幕衔接，由下一关的 triggerArenaFadeIn / triggerRealmCurtain 丝滑渐显新妖！
      await animateMs(skipped ? 80 : 150, (q) => {
        const a1 = 1 - q;
        if (!title.destroyed) title.alpha = a1;
        if (!sub.destroyed) sub.alpha = a1;
        if (!purse.destroyed) purse.alpha = a1;
        if (!hint.destroyed) hint.alpha = a1;
      });
    }
  }

  /**
   * 1:1 复刻 v14.2 完整战斗演出序列：
   * 1) 3 段分色牌型灯条（点数蓝 / 五行绿 / 复合金）逐项点亮弹跳
   * 2) 赭黄古金 × 绛砂灰红无底板直燃双焰 + 炉火呼吸声 + 火星迸发 + 弹性跳动
   * 3) 每颗计分骰带倾角弹性跳分 + `numGlow` 点数光罩 / `elGlow` 五行双光框 + 灵印触发
   * 4) 符箓卷轴从左侧栏真实起飞进场
   * 5) 左右双焰向中心飞撞合击 → 炸出 7 档鲜艳破框大数字 + 顶部招式横幅
   * 6) 4/5/6 档触发逐级 3 档时停星盘 + 10 妖专属反击与音效
   * 7) 回合末未选新骰高抛弧线飞回存骰槽 (`collectKeep`) / 过关购买点黑幕 (`stageClearCurtain`)
   */
  private async resolveHandAnimated(): Promise<void> {
    this.busy = true;
    this.cancelDrag();
    try {
    const motionReady = this.engine.run.characterId === 'xuanfu' ? prepareBattleMotion(this.engine.run.realm) : undefined;
    const handSnapshot = this.engine.selectedDice();
    const cursedCastIds = new Set(handSnapshot.filter((d) => d.blinded).map((d) => d.id));
    // 出手瞬间驱散所选 5 颗骰子上的黑焰诅咒，重绘时直接揭晓真身并爆出紫黑焰星！
    for (const d of [...this.engine.battle.keep, ...this.engine.battle.fresh]) {
      if (this.engine.battle.selected.includes(d.id)) {
        d.blinded = false;
        d.blindedMode = undefined;
      }
    }
    const stBefore = this.engine.currentStage();
    const enemyHpBefore = this.engine.battle.enemyHP;
    const playerHpBefore = this.engine.battle.hpHalf;
    const coinsBeforeCast = this.engine.run.coins;
    // 在技能真正打中怪物 / 怪物反击命中之前，锁定顶部血条显示为出手前数值，绝不提前扣血！
    this.hudEnemyHpOverride = enemyHpBefore;
    this.hudPlayerHpOverride = playerHpBefore;
    this.hudEnemyTrailHp = null;

    // 捕获出手前存骰与新骰的精确屏幕中心（供回合末 `collectKeep` 弧线飞回用！）
    const prevKeepPositions = new Map<string, { x: number; y: number }>();
    this.engine.battle.keep.forEach((d, i) => {
      const r = this.holdSlotRect(i);
      prevKeepPositions.set(d.id, { x: r.cx, y: r.cy });
    });
    this.engine.battle.fresh.forEach((d, i) => {
      const r = this.freshSlotRect(i);
      prevKeepPositions.set(d.id, { x: r.cx, y: r.cy });
    });

    this.tallyActive = true;
    this.tallyLayer.visible = true;
    this.finalWrap.visible = false;
    this.chipsFlame.target = 0; this.chipsFlame.cur = 0; this.chipsFlame.sparks = [];
    this.multFlame.target = 0; this.multFlame.cur = 0; this.multFlame.sparks = [];
    this.tallyShake = 0;
    this.flameSoundLvl = 0;
    this.chipsGrowScale = 1;
    this.multGrowScale = 1;
    const midCx = ZONES.middle.x + ZONES.middle.w * 0.5;
    this.chipsWrap.position.set(midCx - 30, TALLY_STAGE_Y);
    this.crossSp.position.set(midCx, TALLY_STAGE_Y);
    this.multWrap.position.set(midCx + 30, TALLY_STAGE_Y);
    this.chipsWrap.visible = true;
    this.multWrap.visible = true;
    this.crossSp.visible = true;
    this.chipsWrap.alpha = 1;
    this.multWrap.alpha = 1;
    this.crossSp.alpha = 1;
    this.chipsWrap.scale.set(1);
    this.multWrap.scale.set(1);
    this.crossSp.scale.set(1);
    this.rebuild();
    if (cursedCastIds.size > 0) {
      this.castDiceNodes.forEach((item) => {
        if (cursedCastIds.has(item.dieId)) {
          this.spawnStars(item.cx, item.cy, 0x9b6bff, 14);
        }
      });
    }

    // 调用无头核心引擎计算本手结果
    const outcome = this.engine.castSelectedHand(Date.now());
    this.lastCast = outcome;
    const r = outcome.score;

    // 1. 位于 5 颗出骰下方的 3 段独立分色牌型灯条（初始暗淡，随计分推进逐段点亮弹跳，终伤炸出后仍保留可见）
    const hb = this.buildHandBreakdownBar(
      r.pScore || r.pMult ? r.pName : '散点',
      r.eScore ? r.eName : '无',
      r.combo ? `+${r.bonus}倍` : '未达成',
      false,
    );
    const segP = hb.getChildByLabel('seg0') as Container;
    const segE = hb.getChildByLabel('seg1') as Container;
    const segC = hb.getChildByLabel('seg2') as Container;
    this.activeBreakdownBar = hb;
    this.tableLayer.addChild(hb);

    const lightSeg = (seg: Container, col: number) => {
      seg.alpha = 1;
      this.addSpring(seg, 0.24, (q) => {
        seg.scale.set(q < 0.35 ? lerp(0.92, 1.15, q / 0.35) : lerp(1.15, 1.0, (q - 0.35) / 0.65));
      });
      this.spawnStars(seg.x, seg.y, col, 9);
    };

    const drawChips = (v: number) => {
      const str = String(v);
      const numSc = str.length >= 5 ? 3 : 4;
      this.chipsFlame.cols = digitProfile(str);
      this.chipsNumSp.texture = getChunkyTexture(str, {
        scale: numSc, outline: '#2e1905', shadow: '#4d2b0b', depth: 3, top: '#fff6cf', mid: '#f2c65e', bot: '#c4852b',
      });
      this.chipsFlameSp.scale.set(numSc);
      this.chipsFlameSp.position.set(6 * numSc, 0);
      this.chipsGrowScale = 1 + 0.34 * clamp01(Math.pow(Math.max(0, v - 40) / 360, 0.72));
      this.chipsInner.scale.set(this.chipsGrowScale);
      this.chipsInner.position.set(0, 0);
      this.chipsInner.rotation = 0;
    };

    const drawMult = (v: number) => {
      const str = fmtMult(+v.toFixed(2));
      const numSc = str.length >= 5 ? 3 : 4;
      this.multFlame.cols = digitProfile(str);
      this.multNumSp.texture = getChunkyTexture(str, {
        scale: numSc, outline: '#330a0a', shadow: '#571414', depth: 3, top: '#ffe4d4', mid: '#e66855', bot: '#b0332e',
      });
      this.multFlameSp.scale.set(numSc);
      this.multFlameSp.position.set(-6 * numSc, 0);
      this.multGrowScale = 1 + 0.36 * clamp01(Math.pow(Math.max(0, v - 4) / 36, 0.72));
      this.multInner.scale.set(this.multGrowScale);
      this.multInner.position.set(0, 0);
      this.multInner.rotation = 0;
    };

    const bumpSlab = (which: 'chips' | 'mult', tiltDeg: number, big = false) => {
      const box = which === 'chips' ? this.chipsInner : this.multInner;
      const base = which === 'chips' ? this.chipsGrowScale : this.multGrowScale;
      const sx = big ? 1.44 : 1.28;
      const sy = big ? 1.5 : 1.34;
      const dy = big ? -10 : -7;
      const ang = ((big ? tiltDeg * 1.7 : tiltDeg * 1.3) * Math.PI) / 180;
      burstFlameSparks(which === 'chips' ? this.chipsFlame : this.multFlame, big ? 8 : 4);
      this.addSpring(box, big ? 0.31 : 0.25, (q) => {
        if (q < 0.28) {
          const p = q / 0.28;
          box.scale.set(base * lerp(1, sx, p), base * lerp(1, sy, p));
          box.y = dy * p;
          box.rotation = ang * p;
        } else if (q < 0.68) {
          const p = (q - 0.28) / 0.4;
          box.scale.set(base * lerp(sx, 0.93, p), base * lerp(sy, 0.95, p));
          box.y = lerp(dy, 2, p);
          box.rotation = lerp(ang, -ang * 0.35, p);
        } else {
          const p = (q - 0.68) / 0.32;
          box.scale.set(base * lerp(0.93, 1, p), base * lerp(0.95, 1, p));
          box.y = lerp(2, 0, p);
          box.rotation = lerp(-ang * 0.35, 0, p);
        }
      });
    };

    let curChips = 0;
    let curMult = 0;
    let seq = 0;
    const syncHeat = () => {
      const est = curChips * curMult;
      const byScore = est < 350 ? 0 : clamp01(0.22 + ((est - 350) / 1650) * 0.78);
      const byKill = enemyHpBefore > 0 && est >= enemyHpBefore * 0.65
        ? 0.52 + 0.48 * clamp01((est - enemyHpBefore * 0.65) / (enemyHpBefore * 0.4))
        : 0;
      const heat = clamp01(Math.max(byScore, byKill));
      this.chipsFlame.target = heat;
      this.multFlame.target = heat;
      const lvl = heat >= 0.85 ? 3 : heat >= 0.5 ? 2 : heat > 0.1 ? 1 : 0;
      if (lvl > this.flameSoundLvl) {
        this.flameSoundLvl = lvl;
        soundEngine.playFlameSfx(lvl);
      }
      soundEngine.syncFireLoop(heat);
      this.tallyShake = est >= 4500 ? 3 : est >= 1800 ? 2 : est >= 750 ? 1 : 0;
    };

    drawChips(0);
    drawMult(0);
    await delay(160);

    // 1. 牌型基础点数与倍率入框
    if (r.pScore || r.pMult) {
      lightSeg(segP, 0x9ce6fb);
      curChips += r.pScore; curMult += r.pMult;
      drawChips(curChips); drawMult(curMult);
      bumpSlab('chips', -5, r.pScore >= 40);
      bumpSlab('mult', 5, r.pMult >= 6);
      syncHeat();
      this.spawnStars(this.chipsWrap.x - 36, TALLY_STAGE_Y, 0xebd07c, 8);
      this.spawnStars(this.multWrap.x + 36, TALLY_STAGE_Y, 0xde8d59, 8);
      soundEngine.tick(seq++, false);
      await delay(290);
    }
    if (r.eScore || r.eMult) {
      lightSeg(segE, 0x95ecc1);
      curChips += r.eScore; curMult += r.eMult;
      drawChips(curChips); drawMult(curMult);
      bumpSlab('chips', -5, r.eScore >= 40);
      bumpSlab('mult', 5, r.eMult >= 6);
      syncHeat();
      this.spawnStars(this.chipsWrap.x - 36, TALLY_STAGE_Y, 0x8ff5bd, 8);
      this.spawnStars(this.multWrap.x + 36, TALLY_STAGE_Y, 0xde8d59, 8);
      soundEngine.tick(seq++, true);
      await delay(290);
    }
    if (r.bonus) {
      lightSeg(segC, 0xffe287);
      curMult += r.bonus;
      drawMult(curMult);
      bumpSlab('mult', 5, true);
      syncHeat();
      this.spawnStars(this.multWrap.x + 36, TALLY_STAGE_Y, 0xffe287, 14);
      soundEngine.tick(seq++, true);
      await delay(260);
    }

    // 2. 参与计分的骰子逐颗带倾角弹性跳分（点亮 numGlow / elGlow）
    const nCnt = (n: number) => handSnapshot.filter((o) => o.n === n).length;
    const eCnt = (el: ElementType) => handSnapshot.filter((o) => o.el === el).length;
    this.castDiceNodes.forEach((item, idx) => {
      item.node.alpha = r.pipIndices.includes(idx) ? 1 : 0.45;
    });
    await delay(90);

    for (const i of r.pipIndices) {
      const d = handSnapshot[i];
      const item = this.castDiceNodes[i];
      if (!d || !item) continue;
      const inP = r.pName === '顺子' ? true : r.pName === '散点' ? !r.eScore : nCnt(d.n) >= 2;
      const inE = r.eScore > 0 && (['五行齐全', '属性三带二'].includes(r.eName) || eCnt(d.el) >= 3);
      const tilt = ((seq % 2 ? 1 : -1) * (4 + Math.random() * 3) * Math.PI) / 180;

      const shine = item.node.getChildByLabel('shine');
      const resin = item.node.getChildByLabel('resin') as Sprite | null;
      const elRing = item.node.getChildByLabel('elRing');
      if (shine && (inP || !inE)) {
        shine.visible = true;
        shine.alpha = 1;
        if (resin) resin.tint = 0xccc4b4;
      }
      if (elRing && inE) elRing.visible = true;

      // 338ms 弹性倾斜跳跃动画
      const baseY = item.cy;
      this.addSpring(item.node, 0.34, (q) => {
        if (q < 0.26) {
          const p = q / 0.26;
          item.node.y = baseY - 16 * p;
          item.node.scale.set(lerp(1, 1.15, p));
          item.node.rotation = tilt * p;
        } else if (q < 0.64) {
          const p = (q - 0.26) / 0.38;
          item.node.y = baseY + lerp(-16, 3, p);
          item.node.scale.set(lerp(1.15, 0.97, p));
          item.node.rotation = tilt * (1 - p);
        } else {
          const p = (q - 0.64) / 0.36;
          item.node.y = baseY + lerp(3, 0, p);
          item.node.scale.set(lerp(0.97, 1, p));
          item.node.rotation = 0;
        }
      });

      curChips += d.n;
      drawChips(curChips);
      bumpSlab('chips', -3.5, false);
      syncHeat();

      const gemCol = ELEM_COLORS[d.el];
      const pop = new Container();
      const pSp = new Sprite(
        getChunkyTexture(
          `+${d.n}`,
          inE && !inP
            ? { scale: 3, outline: '#0a2420', shadow: '#143d36', top: '#ffffff', mid: gemCol.hex, bot: gemCol.hex }
            : { scale: 3, outline: '#331b05', shadow: '#59300a', top: '#fffbe0', mid: '#f7cf68', bot: '#c98828' },
        ),
      );
      pSp.anchor.set(0.5);
      pop.addChild(pSp);
      this.spawnPop(pop, item.cx, item.cy - 44, 0.54, -26, 1.2);
      this.spawnStars(item.cx, item.cy, inE && !inP ? gemCol.gem : 0xf5cc62, 9);
      soundEngine.tick(seq++, inE && !inP);
      await delay(Math.max(125, 200 - seq * 8));

      const mb = r.dieBonuses[i];
      if (mb) {
        if (mb.addChips) { curChips += mb.addChips; drawChips(curChips); bumpSlab('chips', -4, false); }
        if (mb.addMult) curMult = +(curMult + mb.addMult).toFixed(4);
        if (mb.xMult > 1) curMult = +(curMult * mb.xMult).toFixed(4);
        drawMult(curMult);
        bumpSlab('mult', mb.xMult > 1 ? 5.5 : 4, mb.xMult > 1);
        syncHeat();
        const mTxt = [mb.addChips ? `+${mb.addChips}` : '', mb.addMult ? `+${mb.addMult}` : '', mb.xMult > 1 ? `×${fmtMult(mb.xMult)}` : ''].filter(Boolean).join(' ');
        const mp = new Container();
        const mSp = new Sprite(getChunkyTexture(mTxt || '+2', { scale: 3, outline: '#3b0909', shadow: '#631212', top: '#fff5e8', mid: '#ff866b', bot: '#cc362b' }));
        mSp.anchor.set(0.5);
        mp.addChild(mSp);
        this.spawnPop(mp, item.cx, item.cy - 54, 0.56, -28, 1.22);
        this.spawnStars(item.cx, item.cy, 0xff7c63, mb.xMult > 1 ? 15 : 9);
        soundEngine.tick(seq++, true);
        await delay(180);
      }
    }

    await delay(150);
    this.castDiceNodes.forEach((item) => { item.node.alpha = 1; });

    // 3. 符箓按序从左侧栏真实起飞进场！
    for (let idx = 0; idx < r.effects.length; idx++) {
      const ef = r.effects[idx];
      const visual = this.evokeCharmAnimation(ef.id, ef.label, ef.xMult > 1, idx, ef.name);
      if (ef.addChips) {
        curChips += ef.addChips;
        drawChips(curChips);
        bumpSlab('chips', -5, ef.addChips >= 40);
      }
      if (ef.addMult || ef.xMult > 1) {
        if (ef.addMult) curMult = +(curMult + ef.addMult).toFixed(4);
        if (ef.xMult > 1) curMult = +(curMult * ef.xMult).toFixed(4);
        drawMult(curMult);
        bumpSlab('mult', ef.xMult > 1 ? 6 : 5, ef.xMult > 1 || ef.addMult >= 6);
        if (ef.xMult > 1) this.spawnStars(this.multWrap.x + 36, TALLY_STAGE_Y, 0xf0a46e, 16);
      }
      syncHeat();
      await visual;
    }

    // 4. 左右双焰向中央猛撞合体 → 双焰与乘号立即消散 → 同一主舞台原地炸出 7 档结算大数字（绝不同屏重复）！
    this.tallyShake = 0;
    const tier = powerOf(r.total);
    const tCfg = FINAL_TIERS[tier] || FINAL_TIERS[0];
    await animateMs(230, (q) => {
      const p = easeInQuad(q);
      this.chipsWrap.position.set(midCx - 30 + 68 * p, TALLY_STAGE_Y - 6 * p);
      this.multWrap.position.set(midCx + 30 - 68 * p, TALLY_STAGE_Y - 6 * p);
      this.chipsWrap.scale.set(lerp(1, 0.56, p));
      this.multWrap.scale.set(lerp(1, 0.56, p));
      this.chipsWrap.alpha = lerp(1, 0, p);
      this.multWrap.alpha = lerp(1, 0, p);
      this.crossSp.scale.set(lerp(1, 0.25, p));
      this.crossSp.alpha = lerp(1, 0, p);
    });
    // 撞击瞬间清空双焰与乘号（保留骰下三段牌型灯条清晰可读）
    this.chipsWrap.visible = false;
    this.multWrap.visible = false;
    this.crossSp.visible = false;
    this.chipsFlame.target = 0;
    this.chipsFlame.cur = 0;
    this.multFlame.target = 0;
    this.multFlame.cur = 0;
    this.chipsWrap.position.set(midCx - 30, TALLY_STAGE_Y);
    this.multWrap.position.set(midCx + 30, TALLY_STAGE_Y);
    this.chipsWrap.scale.set(1);
    this.multWrap.scale.set(1);
    this.chipsWrap.alpha = 1;
    this.multWrap.alpha = 1;
    this.crossSp.scale.set(1);
    this.crossSp.alpha = 1;

    this.spawnStars(midCx, TALLY_STAGE_Y, tCfg.pBd, 20);
    this.showFinalDamageBanner(r.total, tier);
    if (tier < 4) this.showCastBanner(tier, false);
    this.buildArenaHudOnly();
    soundEngine.sound(216, 0.28, 0.091, 0.32);
    soundEngine.sound(1380, 0.38, 0.032, 0.92);
    soundEngine.sound(2400, 0.12, 0.085, 0.8, 0, 'noise');
    if (tCfg.flame > 0) {
      soundEngine.playFlameSfx(Math.min(3, Math.max(1, tier - 1)));
      soundEngine.syncFireLoop(tCfg.flame);
      if (tier >= 2) {
        soundEngine.sound(390 + tier * 35, 0.18, 0.18, 0.23, 0, 'noise');
        soundEngine.sound(147 + tier * 12, 0.31, 0.09, 0.28);
      }
    }
    await delay(315);

    await motionReady;
    // 5. 后 3 档逐级太虚止时 / 九天剑域 / 万剑归墟时停（时停期间大招铭文居中亮相于对战区正中央！）
    if (tier >= 4) {
      const dur = [1150, 1360, 1580][tier - 4] ?? 1150;
      this.showCastBanner(tier, true);
      this.arenaEngine.still = { start: performance.now(), duration: dur, tier };
      soundEngine.playStillStart(tier, dur);
      await delay(dur);
      this.arenaEngine.pausedMs += dur;
      this.arenaEngine.still = null;
      this.showCastBanner(tier, false);
    }

    // 6. 发动 7 档剑阵攻击与怪物受击大数字 + 10 妖各自专属反击与音效
    this.arenaEngine.action = {
      start: performance.now(),
      counter: !outcome.enemyKilled,
      tier,
      foeId: stBefore.foeId,
    };
    const start = this.arenaEngine.action.start;
    const waitUntil = (ms: number) => delay(Math.max(0, start + ms - performance.now()));
    const xuanfu = this.engine.run.characterId === 'xuanfu';
    await waitUntil(xuanfu ? HIT_MS : 469);

    soundEngine.sound(180, 0.2, 0.07, 0.26);
    soundEngine.sound(980, 0.15, 0.12, 1, 0, 'noise');
    // 技能真正命中的这一帧：正式扣减怪物血条 + 亮白残影回缩 + 受击震动！
    this.hudEnemyHpOverride = null;
    this.hudEnemyTrailHp = enemyHpBefore;
    this.syncArenaMeta();
    this.buildArenaHudOnly();
    this.triggerEnemyHpHitImpact(enemyHpBefore, this.engine.battle.enemyHP, tier);
    this.showHitDamageNumber(r.total, tier);
    this.spawnStars(ZONES.arena.x + ZONES.arena.w * 0.8, 220, tCfg.pBd, 22 + tier * 6);

    if (outcome.score.bossReduced) this.showToast(`⚠ ${outcome.score.bossReduced}`, 2.5);
    else if (outcome.events.length) this.showToast(outcome.events[0], 2.5);

    // 怪物存活也必须演完玩家施法，反击弹道到达主角时才更新气血。
    if (!outcome.enemyKilled) {
      await waitUntil(xuanfu ? COUNTER_HIT_MS : 1160);
      this.castBanner.removeChildren().forEach((c) => c.destroy({ children: true }));
      soundEngine.counterSfx(stBefore.foeId);
      // 怪物反击命中的这一帧再扣道士血条并震动
      this.hudPlayerHpOverride = null;
      this.buildArenaHudOnly();
      this.triggerPlayerHpHitShake();
      this.showCounterText(`${stBefore.move}  −${fmtHp(outcome.playerDamageHalf)} 血`);
      await delay(495);
    } else {
      await waitUntil(xuanfu ? ATTACK_MS : 1250);
    }

    // 收尾复位火焰与横幅
    this.arenaEngine.action = null;
    this.castBanner.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.hitBanner.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.tallyActive = false;
    this.tallyLayer.visible = false;
    this.finalWrap.visible = false;
    this.tallyShake = 0;
    this.chipsFlame.target = 0;
    this.multFlame.target = 0;
    this.finalFlame.target = 0;
    soundEngine.stopFireLoop();

    // 7. 未结束则播「未选新骰高抛弧线飞回存骰槽」(`collectKeep`)；
    //    普通小关过关：仅对战区降黑幕 + 下方可见骰子化灰消散，零弹窗直接衔接下一关或黑市；
    //    BOSS 战 / 终极鬼王 / 落败：骰子化灰消散后进入全屏透明黑幕图表化结算页！
    if (!outcome.enemyKilled && !outcome.playerLost) {
      await this.collectKeepAnimated(prevKeepPositions);
    } else if (outcome.enemyKilled) {
      const isBossOrFinal = stBefore.boss || stBefore.finalBoss || stBefore.stageNum === CLEAR_STAGE;
      soundEngine.sample('charm', 0.32, 0.75);
      soundEngine.sound(900, 0.14, 0.05, 0.82, 0, 'noise');
      if (isBossOrFinal) {
        await this.disintegrateVisibleDiceToAsh();
        this.modal = 'result';
      } else {
        const goShop = this.engine.shouldOpenShopAfterClear();
        await Promise.all([
          this.disintegrateVisibleDiceToAsh(),
          this.playArenaOnlyClearCurtain(coinsBeforeCast, goShop),
        ]);
        if (goShop) {
          this.engine.openShop();
          this.modal = 'shop';
        } else {
          this.advanceStageWithCurtain();
        }
      }
    } else {
      soundEngine.sound(128, 0.46, 0.13, 0.21);
      soundEngine.sound(220, 0.17, 0.19, 0.45, 0.07, 'noise');
      await this.disintegrateVisibleDiceToAsh();
      this.modal = 'result';
    }
    } finally {
      this.curtainLayer.removeChildren().forEach((c) => c.destroy({ children: true }));
      this.arenaEngine.action = null;
      this.arenaEngine.still = null;
      this.hudEnemyHpOverride = null;
      this.hudEnemyTrailHp = null;
      this.hudPlayerHpOverride = null;
      this.tallyActive = false;
      this.tallyLayer.visible = false;
      this.finalWrap.visible = false;
      this.tallyShake = 0;
      this.chipsFlame.target = 0;
      this.multFlame.target = 0;
      this.finalFlame.target = 0;
      soundEngine.stopFireLoop(true);
      this.busy = false;
      this.rebuild();
    }
  }

  private buildHandBreakdownBar(pText: string, eText: string, cText: string, allLit: boolean): Container {
    const hb = new Container();
    const m = ZONES.middle;
    const hbH = 40;
    const hbY = BELOW_CAST_Y - hbH * 0.5;
    const hbG = new Graphics();
    drawStonePanel(hbG, m.x + 34, hbY, m.w - 68, hbH, { fill: 0x121b21, border: 0x4b5e67, rivets: false, alpha: 0.92 });
    const segW = (m.w - 68) / 3;
    hbG.rect(m.x + 34 + segW, hbY + 10, 1.5, 20).fill({ color: 0x3c4e57 });
    hbG.rect(m.x + 34 + segW * 2, hbY + 10, 1.5, 20).fill({ color: 0x3c4e57 });
    hb.addChild(hbG);

    const makeSeg = (idx: number, tag: string, val: string, litColor: number) => {
      const box = new Container();
      box.label = `seg${idx}`;
      box.position.set(m.x + 34 + segW * (idx + 0.5), hbY + hbH * 0.5);
      const t1 = makeText(tag, 14, 0x8ba8a8);
      const t2 = makeText(val, 18, litColor, { bold: true });
      const segGap = 10;
      const tw = t1.width + segGap + t2.width;
      t1.anchor.set(0, 0.5); t1.position.set(-tw * 0.5, 0);
      t2.anchor.set(0, 0.5); t2.position.set(-tw * 0.5 + t1.width + segGap, 0);
      box.addChild(t1, t2);
      box.alpha = allLit ? 1 : 0.34;
      hb.addChild(box);
      return box;
    };
    makeSeg(0, '点数', pText, 0x9ce6fb);
    makeSeg(1, '五行', eText, 0x95ecc1);
    makeSeg(2, '复合', cText, 0xf5d57d);
    return hb;
  }

  private buildArenaHudOnly(): void {
    this.bossInfoGlowGfx = null;
    this.enemyHpBox = null;
    this.enemyHpTrailGfx = null;
    this.enemyHpFlashGfx = null;
    this.playerHpBox = null;
    this.arenaHudLayer.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.buildArenaHud();
  }

  /** 怪物血条受击瞬间：高频衰减震动 + 边框白金一闪 + 扣血残影急速回缩 */
  private triggerEnemyHpHitImpact(fromHp: number, toHp: number, tier: number): void {
    const box = this.enemyHpBox;
    const trailG = this.enemyHpTrailGfx;
    const flashG = this.enemyHpFlashGfx;
    if (!box) return;
    const baseX = box.x;
    const baseY = box.y;
    const amp = 5.5 + Math.min(6, tier) * 1.45;
    const maxHp = Math.max(1, this.engine.battle.enemyMaxHP);
    const eW = 346;
    const innerW = eW - 30;
    const toRatio = Math.max(0, Math.min(1, toHp / maxHp));
    const fromRatio = Math.max(toRatio, Math.min(1, fromHp / maxHp));

    this.addSpring(box, 0.36, (q) => {
      // 前 80% 剧烈高频衰减震动，最后精准归位
      if (q < 0.82) {
        const decay = 1 - q / 0.82;
        const dx = Math.sin(q * Math.PI * 10) * amp * decay;
        const dy = Math.cos(q * Math.PI * 7) * amp * 0.42 * decay;
        box.position.set(baseX + dx, baseY + dy);
      } else {
        box.position.set(baseX, baseY);
      }

      if (flashG && !flashG.destroyed) {
        flashG.alpha = q < 0.24 ? (1 - q / 0.24) * 0.85 : 0;
      }

      if (trailG && !trailG.destroyed) {
        trailG.clear();
        if (fromRatio > toRatio) {
          // 前 28% 停留定格亮金白提示暴扣幅度，后 72% 顺滑回缩到当前血线
          const drainP = q < 0.28 ? 0 : easeOutQuad((q - 0.28) / 0.72);
          const curTrail = lerp(fromRatio, toRatio, drainP);
          const sx = 15 + innerW * toRatio;
          const tw = Math.max(0, innerW * (curTrail - toRatio));
          if (tw > 0.5) {
            const col = q < 0.22 ? 0xfff7d6 : 0xffaa52;
            trailG.rect(sx, 38, tw, 13).fill({ color: col, alpha: 0.94 * (1 - drainP * 0.25) });
          }
        }
      }
    }, () => {
      if (!box.destroyed) box.position.set(baseX, baseY);
      this.hudEnemyTrailHp = null;
    });
  }

  /** 道士血条遭怪物反击命中时的轻微受击震动 */
  private triggerPlayerHpHitShake(): void {
    const box = this.playerHpBox;
    if (!box) return;
    const baseX = box.x;
    const baseY = box.y;
    const amp = 6.5;
    this.addSpring(box, 0.26, (q) => {
      const decay = 1 - q;
      box.position.set(
        baseX + Math.sin(q * Math.PI * 8) * amp * decay,
        baseY + Math.cos(q * Math.PI * 6) * amp * 0.35 * decay,
      );
    }, () => {
      if (!box.destroyed) box.position.set(baseX, baseY);
    });
  }

  private showFinalDamageBanner(total: number, tier: number): void {
    const cfg = FINAL_TIERS[tier] || FINAL_TIERS[0];
    this.finalWrap.removeChildren().forEach((c) => {
      if (c !== this.finalFlameSp) c.destroy({ children: true });
    });

    // 结算终伤大数字（6px 协调巨字，7 位+ 5px）+ 放大 19px 招式铭牌，比例饱满匀称
    const formatted = Math.round(total).toLocaleString('en-US');
    const sc = formatted.length >= 7 ? 5 : 6;
    this.finalFlame.pal = cfg.pal;
    this.finalFlame.cols = digitProfile(formatted);
    this.finalFlame.target = cfg.flame;
    this.finalFlame.cur = cfg.flame * 0.78;
    this.finalFlameSp.scale.set(sc);
    this.finalFlameSp.position.set(0, -14);
    this.finalFlameSp.visible = cfg.flame > 0;
    this.finalWrap.addChild(this.finalFlameSp);

    const numSp = new Sprite(
      getChunkyTexture(formatted, { scale: sc, gap: 1, outline: cfg.out, shadow: cfg.sh, depth: 3, top: cfg.top, mid: cfg.mid, bot: cfg.bot }),
    );
    numSp.anchor.set(0.5);
    numSp.position.set(0, -14);
    this.finalWrap.addChild(numSp);

    const pt = makeText(`◆  ${spellNameFor(this.engine.run.characterId, tier)}  ◆`, 19, cfg.pFg, { bold: true });
    pt.anchor.set(0.5);
    const pillW = Math.max(182, Math.round(pt.width + 40));
    const pillH = 34;
    const pillY = 34;
    const pg = new Graphics();
    pg.rect(-pillW * 0.5, pillY, pillW, pillH).fill({ color: cfg.pBg });
    pg.rect(-pillW * 0.5, pillY, pillW, pillH).stroke({ color: cfg.pBd, width: 2.5 });
    pg.rect(-pillW * 0.5 + 2, pillY + 2, pillW - 4, 2).fill({ color: 0xffffff, alpha: 0.22 });
    pt.position.set(0, pillY + pillH * 0.5);
    this.finalWrap.addChild(pg, pt);

    this.finalWrap.visible = true;
    this.finalWrap.alpha = 0;
    this.addSpring(this.finalWrap, 0.52, (q) => {
      if (q < 0.2) {
        const p = q / 0.2;
        this.finalWrap.alpha = p;
        this.finalWrap.scale.set(lerp(1.62, 0.94, p));
        this.finalWrap.rotation = (lerp(-4.5, 1.8, p) * Math.PI) / 180;
      } else if (q < 0.6) {
        const p = (q - 0.2) / 0.4;
        this.finalWrap.alpha = 1;
        this.finalWrap.scale.set(lerp(0.94, 1.07, p));
        this.finalWrap.rotation = (lerp(1.8, -0.8, p) * Math.PI) / 180;
      } else {
        const p = (q - 0.6) / 0.4;
        this.finalWrap.scale.set(lerp(1.07, 1.0, p));
        this.finalWrap.rotation = (lerp(-0.8, 0, p) * Math.PI) / 180;
      }
    });
  }

  /**
   * 展示招式横幅：
   * - centered = true（4/5/6 档时停专用）：出现在对战区正中央，电影级墨金/玄色大号招式铭文亮相，克制高级、聚焦张力；
   * - centered = false（攻击释放期间）：退回对战区顶栏紧凑铭牌，把整个对战区中心完全让给爆发特效！
   */
  private showCastBanner(tier: number, centered = false): void {
    const cfg = FINAL_TIERS[tier] || FINAL_TIERS[0];
    const a = ZONES.arena;
    this.castBanner.removeChildren().forEach((c) => c.destroy({ children: true }));
    const cx = a.x + a.w * 0.5;
    const rawName = spellNameFor(this.engine.run.characterId, tier);
    const killTag = KILL_TAGS[tier];

    if (centered && tier >= 4) {
      const cy = a.y + a.h * 0.5;
      const wrap = new Container();
      wrap.position.set(cx, cy);

      // 横贯对战区中部的墨黑渐隐幕带 + 极细双道流光边线
      const bandW = 660;
      const bandH = 112;
      const bg = new Graphics();
      bg.rect(-bandW * 0.5, -bandH * 0.5, bandW, bandH).fill({ color: 0x050911, alpha: 0.72 });
      bg.rect(-bandW * 0.64, -bandH * 0.5, bandW * 0.14, bandH).fill({ color: 0x050911, alpha: 0.34 });
      bg.rect(bandW * 0.5, -bandH * 0.5, bandW * 0.14, bandH).fill({ color: 0x050911, alpha: 0.34 });
      bg.rect(-bandW * 0.56, -bandH * 0.5, bandW * 1.12, 2).fill({ color: cfg.pBd, alpha: 0.92 });
      bg.rect(-bandW * 0.56, bandH * 0.5 - 2, bandW * 1.12, 2).fill({ color: cfg.pBd, alpha: 0.92 });
      bg.rect(-bandW * 0.36, -bandH * 0.5 + 6, bandW * 0.72, 1).fill({ color: 0xfff8d6, alpha: 0.35 });
      bg.rect(-bandW * 0.36, bandH * 0.5 - 7, bandW * 0.72, 1).fill({ color: 0xfff8d6, alpha: 0.35 });
      wrap.addChild(bg);

      // 上方小巧必杀/超必杀朱金印签（加深底衬保证在黑日日冕/时钟高光前依然清晰锐利）
      if (killTag) {
        const tagSpaced = [...killTag].join(' ');
        const tagTxt = makeText(`◆  ${tagSpaced}  ◆`, 15, cfg.pBd, { bold: true, stroke: 0x04070d });
        tagTxt.anchor.set(0.5);
        tagTxt.position.set(0, -32);
        const tagPillW = Math.round(tagTxt.width + 26);
        const tagBg = new Graphics();
        tagBg.rect(-tagPillW * 0.5, -44, tagPillW, 24).fill({ color: 0x050911, alpha: 0.86 });
        wrap.addChild(tagBg, tagTxt);
      }

      // 居中大号拉间距招式名（如「太 虚 镇 符」「九 宫 封 魔 阵」「万 符 归 墟」）
      const spacedTitle = [...rawName].join(' ');
      const titleTxt = makeText(spacedTitle, 44, cfg.top, { bold: true, stroke: 0x05080f });
      titleTxt.anchor.set(0.5);
      titleTxt.position.set(0, killTag ? 12 : 0);
      wrap.addChild(titleTxt);

      // 左右细长星芒装饰短线
      const titleHalf = titleTxt.width * 0.5 + 26;
      const deco = new Graphics();
      deco.rect(-titleHalf - 56, (killTag ? 12 : 0) - 1, 44, 2).fill({ color: cfg.pBd, alpha: 0.85 });
      deco.rect(titleHalf + 12, (killTag ? 12 : 0) - 1, 44, 2).fill({ color: cfg.pBd, alpha: 0.85 });
      deco.rect(-titleHalf - 6, (killTag ? 12 : 0) - 3, 6, 6).fill({ color: 0xfff6cf });
      deco.rect(titleHalf, (killTag ? 12 : 0) - 3, 6, 6).fill({ color: 0xfff6cf });
      wrap.addChild(deco);

      this.castBanner.addChild(wrap);
      this.buildArenaHudOnly();
      this.addSpring(wrap, 0.26, (q) => {
        wrap.alpha = Math.min(1, q * 2.4);
        wrap.scale.set(q < 0.58 ? lerp(1.26, 0.98, q / 0.58) : lerp(0.98, 1.0, (q - 0.58) / 0.42));
      });
      return;
    }

    const cy = a.y + 42;
    const wrap = new Container();
    wrap.position.set(cx, cy);

    const nameTxt = makeText(rawName, 24, cfg.top, { bold: true, stroke: 0x091015 });
    nameTxt.anchor.set(0, 0.5);
    const lDia = makeText('◆', 18, cfg.pBd, { bold: true });
    lDia.anchor.set(0, 0.5);
    const rDia = makeText('◆', 18, cfg.pBd, { bold: true });
    rDia.anchor.set(0, 0.5);

    const tagTxt = killTag ? makeText(killTag, 14, cfg.pBd, { bold: true }) : null;
    const tagBoxW = tagTxt ? Math.round(tagTxt.width + 18) : 0;
    const innerW = lDia.width + 14 + nameTxt.width + (tagTxt ? 12 + tagBoxW : 0) + 14 + rDia.width;
    const bw = Math.max(236, Math.round(innerW + 52));
    const bh = 50;

    const bg = new Graphics();
    bg.rect(-bw * 0.5, -bh * 0.5, bw, bh).fill({ color: cfg.pBg, alpha: 0.94 });
    bg.rect(-bw * 0.5, -bh * 0.5, bw, 2).fill({ color: cfg.pBd });
    bg.rect(-bw * 0.5, bh * 0.5 - 3, bw, 3).fill({ color: cfg.pBd });
    wrap.addChild(bg);

    let ox = -innerW * 0.5;
    lDia.position.set(ox, 0);
    ox += lDia.width + 14;
    nameTxt.position.set(ox, 0);
    ox += nameTxt.width;
    wrap.addChild(lDia, nameTxt);

    if (tagTxt) {
      ox += 12;
      const tb = new Graphics();
      tb.rect(ox, -13, tagBoxW, 26).fill({ color: 0x08131c, alpha: 0.9 });
      tb.rect(ox, -13, tagBoxW, 26).stroke({ color: cfg.pBd, width: 2 });
      tagTxt.anchor.set(0.5);
      tagTxt.position.set(ox + tagBoxW * 0.5, 0);
      wrap.addChild(tb, tagTxt);
      ox += tagBoxW;
    }

    rDia.position.set(ox + 14, 0);
    wrap.addChild(rDia);
    this.castBanner.addChild(wrap);
    this.buildArenaHudOnly();

    this.addSpring(wrap, 0.22, (q) => {
      wrap.alpha = Math.min(1, q * 2);
      wrap.scale.set(q < 0.62 ? lerp(0.72, 1.1, q / 0.62) : lerp(1.1, 1.0, (q - 0.62) / 0.38));
    });
  }

  /** 战场怪物身侧专属 RPG 扣血跳字（清爽干脆、不与下方结算巨字雷同，把视觉重心留给剑阵特效） */
  private showHitDamageNumber(total: number, tier: number): void {
    const a = ZONES.arena;
    this.hitBanner.removeChildren().forEach((c) => c.destroy({ children: true }));
    const str = '-' + Math.round(total).toLocaleString('en-US');
    const isHeavy = tier >= 4;
    const fontSize = tier >= 5 ? 42 : isHeavy ? 38 : tier >= 2 ? 35 : 32;
    const fillCol = isHeavy ? 0xffcb5c : 0xff5a4f;

    const wrap = new Container();
    // 紧贴怪物（x≈1363）左肩上方跳出，既明确归属怪物受击，又不挡中央战斗大招特效、不撞右上血条
    const baseX = a.x + a.w * 0.765;
    const baseY = a.y + 198;
    wrap.position.set(baseX, baseY);

    const sh = makeText(str, fontSize, 0x160406, { bold: true, stroke: 0x160406 });
    sh.anchor.set(0.5);
    sh.position.set(2, 4);
    sh.alpha = 0.88;

    const txt = makeText(str, fontSize, fillCol, { bold: true, stroke: 0x26070a });
    txt.anchor.set(0.5);

    wrap.addChild(sh, txt);
    this.hitBanner.addChild(wrap);

    this.addSpring(wrap, 0.62, (q) => {
      if (q < 0.22) {
        const p = easeOutQuad(q / 0.22);
        wrap.alpha = Math.min(1, p * 1.6);
        wrap.scale.set(lerp(0.65, 1.32, p));
        wrap.position.set(baseX - 10 * p, baseY - 26 * p);
      } else if (q < 0.55) {
        const p = (q - 0.22) / 0.33;
        wrap.alpha = 1;
        wrap.scale.set(lerp(1.32, 1.0, easeOutQuad(p)));
        wrap.position.set(baseX - lerp(10, 20, p), baseY - lerp(26, 40, easeOutQuad(p)));
      } else {
        const p = (q - 0.55) / 0.45;
        wrap.scale.set(1.0);
        wrap.position.set(baseX - lerp(20, 26, p), baseY - lerp(40, 52, p));
        wrap.alpha = lerp(1, 0.92, p);
      }
    });
  }

  private showCounterText(msg: string): void {
    const a = ZONES.arena;
    this.hitBanner.removeChildren().forEach((c) => c.destroy({ children: true }));
    const t = makeText(msg, 30, 0xffab83, { bold: true, stroke: 0x2b0c0c });
    t.anchor.set(0.5);
    t.position.set(a.x + a.w * 0.5, a.y + 186);
    this.hitBanner.addChild(t);
  }
}
