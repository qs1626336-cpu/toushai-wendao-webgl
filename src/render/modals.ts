import { art, corners, stonePlate, stoneHeader } from './stoneArt';
import { Container, Graphics, Sprite, type Texture } from 'pixi.js';
import type { CastOutcome, GameEngine } from '../core/engine';
import type { GameTextures } from './assets';
import { dieKey } from './assets';
import {
  CHARMS,
  CLEAR_STAGE,
  ELEMENTS,
  ELEM,
  GRADES,
  POINT,
  PSEUDO_GRADES,
  RELICS,
  SCROLLS,
  ascendRitualSpec,
  boosted,
  charmDisplayDesc,
  charmGradeLabel,
  charmSellValue,
  chengshengMult,
  fmtHp,
  fmtMult,
  healCost,
  isCharmAscended,
  nextCharmSlotCost,
  nextSlotCost,
  powerOf,
  resolveOfferAscendEl,
  runPool,
  sellValue,
  spellNameFor,
  stageAt,
  transformDice,
} from '../core/rules';
import { getCharacter } from '../core/characters';
import { getDifficulty } from '../core/difficulties';
import { saveProfile } from '../core/save';
import type { BossAffixDef, Die, ElementType } from '../core/types';
import { STAGE_H, STAGE_W, ZONES } from './layout';
import { ELEM_COLORS, PALETTE, attachImmortalSheen, createButton, drawHalfHpBars, drawStonePanel, fitSprite, makeText } from './theme';
import { FINAL_TIERS, getChunkyTexture } from './pixelArt';
import { soundEngine } from '../audio/sound';

export type BattleModalType =
  | null
  | 'opening'
  | 'boss_brief'
  | 'shop'
  | 'shop_info'
  | 'shop_pool'
  | 'guide'
  | 'details'
  | 'charm_info'
  | 'bag_info'
  | 'wash_confirm'
  | 'low_pool'
  | 'tutorial'
  | 'settings'
  | 'result'
  | 'relic_cast'
  | 'refine_pick';

export type DetailsTab = 'log' | 'table' | 'items' | 'rules';
export type ShopRefTab = 'hands' | 'pool';

export interface ShopInspectTarget {
  kind: 'charm' | 'scroll' | 'relic';
  offerIndex?: number;
  ownedSlot?: number | 'owned';
}

export interface ModalHost {
  engine: GameEngine;
  textures: GameTextures;
  heroPortraitTexture: Texture;
  lastCast: CastOutcome | null;
  detailsTab: DetailsTab;
  shopRefTab: ShopRefTab;
  tutorialStep: number;
  inspectCharmId: number | null;
  shopInspect: ShopInspectTarget | null;
  pendingRefineIdx: number | null;
  pendingRefineN: number | null;
  pendingReplaceOfferIdx: number | null;
  relicTargets: string[];
  relicParam: number | ElementType | undefined;
  setModal: (m: BattleModalType) => void;
  setDetailsTab: (tab: DetailsTab) => void;
  setShopRefTab: (tab: ShopRefTab) => void;
  setTutorialStep: (step: number) => void;
  onTutorialDone: () => void;
  setInspectCharmId: (id: number | null) => void;
  setShopInspect: (t: ShopInspectTarget | null) => void;
  setPendingRefineIdx: (idx: number | null) => void;
  setPendingRefineN: (n: number | null) => void;
  setPendingReplaceOfferIdx: (idx: number | null) => void;
  setRelicTargets: (ids: string[]) => void;
  setRelicParam: (p: number | ElementType | undefined) => void;
  showToast: (msg: string, sec?: number) => void;
  rebuild: () => void;
  onAdvanceStage: () => void;
  onConfirmWash: () => void;
  onStartCharmAscend: (offerIndex: number) => void;
  onBackHall: () => void;
}

const TUT_KEY = 'toushai_webgl_tut_v1';
export function hasSeenTutorial(): boolean {
  try {
    return window.localStorage.getItem(TUT_KEY) === '1';
  } catch {
    return false;
  }
}
export function markTutorialSeen(): void {
  try {
    window.localStorage.setItem(TUT_KEY, '1');
  } catch {
    // ignore storage errors
  }
}

/** 1:1 复刻 v14.2 13 种牌型真实像素骰面样本（散点 5 颗全参与！） */
const EXAMPLES: Record<string, { dice: Array<[ElementType, number]>; activeCount: number; isPoint: boolean }> = {
  五同点: { dice: [['金', 4], ['木', 4], ['水', 4], ['火', 4], ['土', 4]], activeCount: 5, isPoint: true },
  四同点: { dice: [['金', 6], ['木', 6], ['水', 6], ['火', 6], ['土', 2]], activeCount: 4, isPoint: true },
  三带二: { dice: [['金', 3], ['水', 3], ['土', 3], ['木', 5], ['火', 5]], activeCount: 5, isPoint: true },
  顺子: { dice: [['水', 1], ['土', 2], ['木', 3], ['金', 4], ['火', 5]], activeCount: 5, isPoint: true },
  三同点: { dice: [['金', 2], ['火', 2], ['土', 2], ['木', 4], ['水', 6]], activeCount: 3, isPoint: true },
  两对: { dice: [['木', 1], ['土', 1], ['水', 5], ['金', 5], ['火', 3]], activeCount: 4, isPoint: true },
  一对: { dice: [['火', 6], ['水', 6], ['土', 1], ['木', 3], ['金', 4]], activeCount: 2, isPoint: true },
  散点: { dice: [['金', 1], ['金', 2], ['木', 3], ['木', 5], ['水', 6]], activeCount: 5, isPoint: true },
  五同属性: { dice: [['水', 1], ['水', 2], ['水', 3], ['水', 4], ['水', 5]], activeCount: 5, isPoint: false },
  四同属性: { dice: [['木', 1], ['木', 3], ['木', 4], ['木', 6], ['金', 1]], activeCount: 4, isPoint: false },
  属性三带二: { dice: [['土', 1], ['土', 2], ['土', 5], ['火', 2], ['火', 4]], activeCount: 5, isPoint: false },
  五行齐全: { dice: [['金', 5], ['木', 3], ['水', 6], ['火', 2], ['土', 5]], activeCount: 5, isPoint: false },
  三同属性: { dice: [['火', 1], ['火', 4], ['火', 6], ['金', 2], ['木', 2]], activeCount: 3, isPoint: false },
};

const POINT_ORDER = ['五同点', '四同点', '三带二', '顺子', '三同点', '两对', '一对', '散点'];
const ELEM_ORDER = ['五同属性', '四同属性', '属性三带二', '五行齐全', '三同属性'];

/** 构造真实像素小骰（支持 3 种原版视觉态：color 彩色 / plain 真灰阶去色 / muted 暗灰不参与 + 灵印角标） */
export function makeMiniDie(
  textures: GameTextures,
  el: ElementType,
  n: number,
  opts?: { tone?: 'color' | 'plain' | 'muted'; size?: number; mark?: string },
): Container {
  const tone = opts?.tone ?? 'color';
  const size = opts?.size ?? 38;
  const k = dieKey(el, n);
  const tex = tone === 'muted' ? textures.diceMuted[k] : tone === 'plain' ? textures.dicePlain[k] : textures.dice[k];

  const c = new Container();
  const sh = new Graphics();
  sh.rect(0, 3, size, Math.round(size * 1.04)).fill({ color: 0x07151e, alpha: tone === 'muted' ? 0.25 : 0.6 });
  c.addChild(sh);

  const sp = new Sprite(tex);
  sp.scale.set(size / Math.max(1, tex.width));
  c.addChild(sp);

  if (opts?.mark) {
    const mk = opts.mark === '强术' ? '术' : opts.mark;
    const bgCol = mk === '仙' ? 0x8c2818 : mk === '玄' ? 0x12594a : 0x583b77;
    const bdCol = mk === '仙' ? 0xffd966 : mk === '玄' ? 0x7cf5bc : 0xf5ce81;
    const mg = new Graphics();
    mg.rect(size - 16, -5, 19, 17).fill({ color: bgCol });
    mg.rect(size - 16, -5, 19, 17).stroke({ color: bdCol, width: 1.5 });
    const mt = makeText(mk, 11, 0xfff4c4, { bold: true });
    mt.anchor.set(0.5);
    mt.position.set(size - 6.5, 3.5);
    c.addChild(mg, mt);
  }
  return c;
}

/** 符箓品阶与伪升阶配色（凡→绿 / 灵→紫 / 仙→金；伪紫→幻紫 / 伪金→锻金 / 伪神→赤红金） */
export function charmVisualTheme(tier: 0 | 1 | 2, ascended: boolean): { border: number; title: number; fill: number; badgeBg: number; badgeTxt: number } {
  if (!ascended) {
    const col = [PALETTE.jade, PALETTE.violet, PALETTE.goldBright][tier];
    return { border: col, title: col, fill: 0x151f26, badgeBg: 0x1d2b34, badgeTxt: col };
  }
  if (tier === 0) {
    return { border: 0xd09cff, title: 0xe2bdff, fill: 0x1c172b, badgeBg: 0x45276b, badgeTxt: 0xf1ddff };
  }
  if (tier === 1) {
    return { border: 0xffd25e, title: 0xffe99c, fill: 0x241d11, badgeBg: 0x6b4a14, badgeTxt: 0xfff2c2 };
  }
  return { border: 0xff5a66, title: 0xff9299, fill: 0x2b1218, badgeBg: 0x7c1926, badgeTxt: 0xffe4b5 };
}

/** 构造一条水平居中对齐的牌型/法术示例行（1:1 复刻 v14.2 `handDemoHTML` / `charmDemoHTML` / `relicSpellDemoHTML`） */
function makeDemoRow(
  textures: GameTextures,
  tag: string,
  items: Array<
    | { type: 'die'; el: ElementType; n: number; tone?: 'color' | 'plain' | 'muted'; mark?: string }
    | { type: 'arrow'; text: string }
  >,
  dieSize = 36,
): Container {
  const row = new Container();
  let x = 0;

  const tgTxt = makeText(tag, 15, 0xffe09c, { bold: true });
  const tgW = tgTxt.width + 18;
  const tgG = new Graphics();
  tgG.rect(0, 4, tgW, 28).fill({ color: 0x16313c });
  tgG.rect(0, 4, tgW, 28).stroke({ color: 0x6b5b3d, width: 1.5 });
  tgTxt.position.set(9, 8);
  row.addChild(tgG, tgTxt);
  x += tgW + 12;

  for (const it of items) {
    if (it.type === 'arrow') {
      const ar = makeText(it.text, 19, 0xffd978, { bold: true });
      ar.position.set(x + 2, 6);
      row.addChild(ar);
      x += ar.width + 10;
    } else {
      const d = makeMiniDie(textures, it.el, it.n, { tone: it.tone, size: dieSize, mark: it.mark });
      d.position.set(x, 0);
      row.addChild(d);
      x += dieSize + 7;
    }
  }
  return row;
}

function makeHandDemoRow(textures: GameTextures, handKey: string, dieSize = 36): Container | null {
  const ex = EXAMPLES[handKey];
  if (!ex) return null;
  const items = ex.dice.map(([el, n], i) => ({
    type: 'die' as const,
    el,
    n,
    tone: (i >= ex.activeCount ? 'muted' : ex.isPoint ? 'plain' : 'color') as 'color' | 'plain' | 'muted',
  }));
  return makeDemoRow(textures, handKey, items, dieSize);
}

function buildCharmDemoRows(textures: GameTextures, charmId: number): Container[] {
  const rows: Container[] = [];
  const pushHand = (k: string) => { const r = makeHandDemoRow(textures, k); if (r) rows.push(r); };
  switch (charmId) {
    case 0: pushHand('一对'); pushHand('两对'); break;
    case 1: pushHand('三同点'); pushHand('四同点'); break;
    case 2: pushHand('五行齐全'); break;
    case 4:
      pushHand('顺子');
      rows.push(makeDemoRow(textures, '顺子+五行', [
        { type: 'die', el: '金', n: 1 }, { type: 'die', el: '木', n: 2 }, { type: 'die', el: '水', n: 3 }, { type: 'die', el: '火', n: 4 }, { type: 'die', el: '土', n: 5 },
      ]));
      break;
    case 5: pushHand('五同属性'); break;
    case 8:
      rows.push(makeDemoRow(textures, '五点互异', [
        { type: 'die', el: '金', n: 1, tone: 'plain' }, { type: 'die', el: '木', n: 2, tone: 'plain' },
        { type: 'die', el: '水', n: 3, tone: 'plain' }, { type: 'die', el: '火', n: 4, tone: 'plain' },
        { type: 'die', el: '土', n: 6, tone: 'plain' }, { type: 'arrow', text: '➔ 顺子' },
      ]));
      break;
    case 10:
      rows.push(makeDemoRow(textures, '高点加伤', [
        { type: 'die', el: '金', n: 5, tone: 'plain' }, { type: 'die', el: '火', n: 6, tone: 'plain' },
        { type: 'die', el: '水', n: 5, tone: 'plain' }, { type: 'die', el: '木', n: 6, tone: 'plain' },
      ]));
      break;
    case 12: pushHand('两对'); break;
    case 13:
      rows.push(makeDemoRow(textures, '全奇 / 全偶', [
        { type: 'die', el: '金', n: 1, tone: 'plain' }, { type: 'die', el: '木', n: 3, tone: 'plain' },
        { type: 'die', el: '水', n: 5, tone: 'plain' }, { type: 'die', el: '火', n: 1, tone: 'plain' }, { type: 'die', el: '土', n: 3, tone: 'plain' },
      ]));
      break;
    case 14: pushHand('属性三带二'); pushHand('四同属性'); break;
    case 15: pushHand('三带二'); pushHand('四同点'); break;
    case 16:
      rows.push(makeDemoRow(textures, '两对转化', [
        { type: 'die', el: '木', n: 1, tone: 'plain' }, { type: 'die', el: '土', n: 1, tone: 'plain' },
        { type: 'die', el: '水', n: 5, tone: 'plain' }, { type: 'die', el: '金', n: 5, tone: 'plain' },
        { type: 'die', el: '火', n: 3, tone: 'muted' }, { type: 'arrow', text: '➔ 三带二' },
      ]));
      break;
    case 17:
      rows.push(makeDemoRow(textures, '三同转化', [
        { type: 'die', el: '木', n: 1 }, { type: 'die', el: '木', n: 3 }, { type: 'die', el: '木', n: 5 },
        { type: 'die', el: '金', n: 2, tone: 'muted' }, { type: 'die', el: '水', n: 4, tone: 'muted' }, { type: 'arrow', text: '➔ 四同属性' },
      ]));
      rows.push(makeDemoRow(textures, '四同转化', [
        { type: 'die', el: '木', n: 1 }, { type: 'die', el: '木', n: 3 }, { type: 'die', el: '木', n: 4 }, { type: 'die', el: '木', n: 6 },
        { type: 'die', el: '金', n: 1, tone: 'muted' }, { type: 'arrow', text: '➔ 五同 ×1.5' },
      ]));
      break;
    default: break;
  }
  return rows;
}

function buildRelicDemoRow(textures: GameTextures, relicId: number): Container | null {
  switch (relicId) {
    case 0:
      return makeDemoRow(textures, '复制点数', [
        { type: 'die', el: '金', n: 2, tone: 'plain' }, { type: 'die', el: '火', n: 6, tone: 'plain' },
        { type: 'arrow', text: '➔' },
        { type: 'die', el: '金', n: 6, tone: 'plain', mark: '玄' }, { type: 'die', el: '火', n: 6, tone: 'plain' },
      ]);
    case 1:
      return makeDemoRow(textures, '翻转点数', [
        { type: 'die', el: '金', n: 1, tone: 'plain' }, { type: 'arrow', text: '↔' }, { type: 'die', el: '金', n: 6, tone: 'plain', mark: '术' },
        { type: 'die', el: '木', n: 2, tone: 'plain' }, { type: 'arrow', text: '↔' }, { type: 'die', el: '木', n: 5, tone: 'plain', mark: '术' },
      ]);
    case 2:
      return makeDemoRow(textures, '互换(五行不变)', [
        { type: 'die', el: '金', n: 2 }, { type: 'die', el: '水', n: 6 },
        { type: 'arrow', text: '➔' },
        { type: 'die', el: '金', n: 6, mark: '术' }, { type: 'die', el: '水', n: 2, mark: '术' },
      ]);
    case 3:
      return makeDemoRow(textures, '点数 ±1', [
        { type: 'die', el: '木', n: 4, tone: 'plain' }, { type: 'arrow', text: '➔' },
        { type: 'die', el: '木', n: 3, tone: 'plain', mark: '术' }, { type: 'arrow', text: '/' }, { type: 'die', el: '木', n: 5, tone: 'plain', mark: '术' },
      ]);
    case 4:
      return makeDemoRow(textures, '改五行', [
        { type: 'die', el: '金', n: 5 }, { type: 'die', el: '木', n: 4 },
        { type: 'arrow', text: '➔' },
        { type: 'die', el: '火', n: 5, mark: '术' }, { type: 'die', el: '火', n: 4, mark: '术' },
      ]);
    case 5:
      return makeDemoRow(textures, '归元', [
        { type: 'die', el: '金', n: 2 }, { type: 'die', el: '木', n: 4 }, { type: 'die', el: '火', n: 6 },
        { type: 'arrow', text: '➔' },
        { type: 'die', el: '火', n: 6, mark: '术' }, { type: 'die', el: '火', n: 4, mark: '术' }, { type: 'die', el: '火', n: 6 },
      ]);
    default:
      return null;
  }
}

/** 关闭次级弹窗时自动回到应处的必选弹窗（择符/黑市/结算），彻底杜绝误跳过开局择符！ */
function closeOverlay(host: ModalHost): void {
  const run = host.engine.run;
  const phase = host.engine.battle.phase;
  if (!run.pickedOpening) host.setModal('opening');
  else if (run.shop) host.setModal('shop');
  else if (phase === 'cleared' || phase === 'lost') host.setModal('result');
  else host.setModal(null);
  host.rebuild();
}

export function renderBattleModal(layer: Container, modal: BattleModalType, host: ModalHost): void {
  if (!modal) return;

  if (modal === 'opening') {
    buildOpeningOffer(layer, host);
    return;
  }

  if (modal === 'result') {
    buildResultModal(layer, host);
    return;
  }

  const mask = new Graphics();
  mask.rect(0, 0, STAGE_W, STAGE_H).fill({ color: 0x05090d, alpha: modal === 'shop' ? 0.69 : 0.8 });
  mask.eventMode = 'static';
  if (['boss_brief', 'guide', 'details', 'settings', 'charm_info', 'bag_info', 'wash_confirm', 'low_pool'].includes(modal)) {
    mask.on('pointerup', () => { closeOverlay(host); });
  } else if (['shop_info', 'shop_pool', 'refine_pick'].includes(modal)) {
    mask.on('pointerup', () => {
      host.setShopInspect(null);
      host.setPendingRefineIdx(null);
      host.setPendingRefineN(null);
      host.setModal('shop');
      host.rebuild();
    });
  }
  layer.addChild(mask);

  if (modal === 'boss_brief') buildBossBriefModal(layer, host);
  else if (modal === 'shop') buildDualColumnShop(layer, host);
  else if (modal === 'shop_info') buildShopInfoModal(layer, host);
  else if (modal === 'shop_pool') buildShopPoolModal(layer, host);
  else if (modal === 'guide' || modal === 'details') buildDetailsTabbedModal(layer, host, modal === 'guide' ? 'table' : host.detailsTab);
  else if (modal === 'charm_info') buildCharmInspectModal(layer, host);
  else if (modal === 'bag_info') buildBagInspectModal(layer, host);
  else if (modal === 'wash_confirm') buildWashConfirmModal(layer, host);
  else if (modal === 'low_pool') buildLowPoolModal(layer, host);
  else if (modal === 'tutorial') buildTutorialModal(layer, host);
  else if (modal === 'settings') buildSettingsModal(layer, host);
  else if (modal === 'relic_cast') buildRelicCastModal(layer, host);
  else if (modal === 'refine_pick') buildRefinePickModal(layer, host);
}

function buildOpeningOffer(layer: Container, host: ModalHost): void {
  const t = ZONES.table;
  const panel = new Graphics();
  panel.rect(t.x, t.y, t.w, t.h).fill({ color: PALETTE.ironBg, alpha: 0.99 });
  panel.moveTo(t.x, t.y).lineTo(t.x + t.w, t.y).stroke({ color: PALETTE.ironEdgeHi, width: 3 });
  panel.rect(t.x, t.y + 3, t.w, 4).fill({ color: 0x0b1115 });
  corners(panel, 'corner', t.x, t.y, t.w, t.h, 38);
  panel.eventMode = 'static';
  layer.addChild(panel);

  const cx = t.x + t.w * 0.5;
  const head = makeText('开局择符 · 免费三选一', 26, PALETTE.goldBright, { bold: true });
  head.anchor.set(0.5, 0);
  head.position.set(cx, t.y + 18);
  const sub = makeText('免费三选一 · 本次试炼仅赠此符，后续每过 3 局可在黑市购买', 15, PALETTE.textMuted);
  sub.anchor.set(0.5, 0);
  sub.position.set(cx, t.y + 52);
  layer.addChild(head, sub);

  const deco = new Graphics();
  deco.rect(cx - 320, t.y + 32, 130, 3).fill({ color: PALETTE.ironEdge });
  deco.rect(cx - 190, t.y + 32, 10, 3).fill({ color: PALETTE.goldMid });
  deco.rect(cx + 190, t.y + 32, 130, 3).fill({ color: PALETTE.ironEdge });
  deco.rect(cx + 180, t.y + 32, 10, 3).fill({ color: PALETTE.goldMid });
  layer.addChild(deco);

  const choices = host.engine.run.openingChoices;
  const gap = 24;
  const cw = 394;
  const ch = 314;
  const sx = cx - (cw * 3 + gap * 2) * 0.5;
  const cy = t.y + 92;

  choices.forEach((cid, i) => {
    const def = CHARMS[cid];
    const x = sx + i * (cw + gap);
    const tierCol = [PALETTE.jade, PALETTE.violet, PALETTE.goldBright][def.tier];
    const shadeCol = [0x143331, 0x28233f, 0x3b2a22][def.tier];

    const card = new Container();
    card.position.set(x, cy);
    const cg = new Graphics();
    stonePlate(cg, 'card', 0, 0, cw, ch, 26);
    if (def.tier > 0) cg.rect(2, 2, cw - 4, ch - 4).stroke({ color: tierCol, width: 2 });
    // 左侧柔和品阶底晕，让高清竖符呼吸悬浮而非硬塞实心框
    cg.ellipse(82, 126, 56, 86).fill({ color: shadeCol, alpha: 0.55 });
    card.addChild(cg);

    const sp = new Sprite(host.textures.charms[cid]);
    sp.anchor.set(0.5);
    fitSprite(sp, 114, 196);
    sp.position.set(82, 126);
    card.addChild(sp);
    if (def.tier === 2) attachImmortalSheen(card, sp, { phaseOffset: i * 0.85 });

    const gLbl = makeText(`◆ ${GRADES[def.tier]}符箓`, 15, tierCol, { bold: true });
    gLbl.position.set(162, 26);
    const nm = makeText(def.name, 26, PALETTE.goldBright, { bold: true });
    nm.position.set(162, 54);
    const ds = makeText(def.desc, 16, PALETTE.textCream, { wordWrapWidth: cw - 180 });
    ds.position.set(162, 98);
    card.addChild(gLbl, nm, ds);

    const btn = createButton({
      w: cw - 36,
      h: 48,
      label: `收下【${def.name}】 ▸`,
      gold: true,
      fontSize: 18,
      onClick: () => {
        soundEngine.unlock();
        soundEngine.sample('charm', 0.65, 1.05);
        host.engine.pickOpeningCharm(cid);
        host.setModal(null);
        host.rebuild();
      },
    });
    btn.position.set(18, ch - 64);
    card.addChild(btn);
    layer.addChild(card);
  });
}

/** 1:1 复刻 v14.2 全屏双栏玄铁黑市（左：行囊/查看骰池/半价出售/回春丹；右：双红灯笼 + 3 符货架 + 5 槽奇珍 + 点击看大字详情与骰面演示） */
function shelfRule(layer: Container, label: Container, left: number, gap: number) {
  const rules = new Graphics();
  const end = label.x - label.width / 2 - gap;
  const y = label.y + 11;
  rules.rect(left, y, end - left, 2).fill(0x50606a);
  rules.rect(2 * label.x - end, y, end - left, 2).fill(0x50606a);
  layer.addChild(rules);
}

function inspectHint(card: Container, width: number, height: number) {
  const label = makeText('点看详情 ·', 12.5, 0xa9bdc5, { align: 'center' });
  label.anchor.set(0.5);
  label.position.set(width / 2, height - 69);
  const lines = new Graphics();
  const len = (width - label.width) / 2 - 25;
  lines.rect(16, label.y, len, 1.5).fill(0x53646b);
  lines.rect(width - 16 - len, label.y, len, 1.5).fill(0x53646b);
  card.addChild(lines, label);
}

function buildDualColumnShop(layer: Container, host: ModalHost): void {
  const run = host.engine.run;
  const shop = run.shop ?? host.engine.openShop();
  const mw = 1520;
  const mh = 760;
  const mx = (STAGE_W - mw) * 0.5;
  const my = (STAGE_H - mh) * 0.5;

  const box = new Graphics();
  stonePlate(box, 'sealed', mx, my, mw, mh, 24);
  box.rect(mx+10, my+60, mw-20, mh-74).fill(0x1e2931);
  corners(box, 'corner', mx, my, mw, mh, 42);
  box.texture(art('shopBar'), 0xffffff, mx-1, my, mw+2, 65);
  box.eventMode = 'static';
  layer.addChild(box);

  const title = makeText(`黑市 · 第 ${host.engine.battle.index + 1} 局后`, 26, PALETTE.goldBright, { bold: true });
  title.position.set(mx + 29, my + 15);
  if (title.width > 188) title.scale.set(188 / title.width);
  layer.addChild(title);

  const refreshBtn = createButton({
    w: 174,
    h: 42,
    label: `刷新黑市 ${shop.refreshCost}`,
    icon: art('coin'),
    iconSize: 23,
    disabled: run.coins < shop.refreshCost,
    fontSize: 16.5,
    onClick: () => {
      host.setPendingReplaceOfferIdx(null);
      const r = host.engine.refreshShop();
      host.showToast(r.msg);
      if (r.ok) soundEngine.clatter();
      host.rebuild();
    },
  });
  refreshBtn.position.set(mx + mw - 384, my + 10);

  const leaveBtn = createButton({
    w: 186,
    h: 42,
    label: '离开黑市 · 下一局 →',
    gold: true,
    fontSize: 17.5,
    onClick: () => {
      soundEngine.tick(4, true);
      host.setPendingReplaceOfferIdx(null);
      host.onAdvanceStage();
    },
  });
  leaveBtn.position.set(mx + mw - 198, my + 10);
  layer.addChild(refreshBtn, leaveBtn);

  // ===== 左栏（自身行囊 366px） =====
  const lx = mx + 18;
  const ly = my + 74;
  const lw = 366;
  const lh = mh - 88;
  const lg = new Graphics();
  stonePlate(lg, 'row', lx-4, ly-2, lw+5, lh+3, 19);
  corners(lg, 'corner', lx-7, ly-5, lw+11, lh+10, 33);
  layer.addChild(lg);

  // ===== 顶部大人物信息展窗（吃掉法器下方多余空白，将人物展示区由 114px 扩大至 206px！） =====
  const heroBoxH = 206;
  const heroBox = new Graphics();
  drawStonePanel(heroBox, lx + 12, ly + 10, lw - 24, heroBoxH, { fill: 0x18232b, border: PALETTE.ironEdge, rivets: false });
  drawHalfHpBars(heroBox, lx + 162, ly + 82, lw - 186, 13, run.hpHalf, run.maxHpHalf, 0x42ca9b);
  layer.addChild(heroBox);

  // 左侧大号实时四阶高清动态待机立绘（高 164px+，清晰锐利、灵动大气）
  const plinth = new Graphics();
  plinth.ellipse(lx+85, ly+202, 66, 10).fill(0x18222a).stroke({ color: 0x46545a, width: 2 });
  plinth.ellipse(lx+85, ly+199, 58, 8).fill(0x39464a).stroke({ color: 0x586268, width: 1.5 });
  layer.addChild(plinth);
  const heroMask = new Graphics();
  heroMask.rect(lx + 14, ly + 12, 144, heroBoxH - 4).fill({ color: 0xffffff });
  const heroSp = new Sprite(host.heroPortraitTexture);
  heroSp.anchor.set(0.47, 0.87);
  heroSp.scale.set(run.realm === 0 ? 0.66 : 0.56);
  heroSp.position.set(lx + 84, ly + 200);
  heroSp.mask = heroMask;
  layer.addChild(heroMask, heroSp);

  const realmInfo = getDifficulty(run.realm);
  const realmCol = [PALETTE.jade, 0x6ecbff, 0xd8a8ff, PALETTE.goldBright][run.realm] ?? PALETTE.jade;
  const hName = makeText(getCharacter(run.characterId).name, 21, PALETTE.goldBright, { bold: true });
  hName.position.set(lx + 162, ly + 20);
  const hRealm = makeText(`· ${realmInfo.name}`, 14.5, realmCol, { bold: true });
  hRealm.position.set(lx + 162 + hName.width + 6, ly + 25);
  const hHpLbl = makeText('气血', 13.5, PALETTE.textMuted);
  hHpLbl.position.set(lx + 162, ly + 56);
  const hHp = makeText(`${fmtHp(run.hpHalf)} / ${fmtHp(run.maxHpHalf)}`, 15.5, 0x7df2c3, { bold: true });
  hHp.anchor.set(1, 0);
  hHp.position.set(lx + lw - 24, ly + 54);
  layer.addChild(hName, hRealm, hHpLbl, hHp);

  const coinSp = new Sprite(art('coin'));
  fitSprite(coinSp, 26, 26);
  coinSp.position.set(lx + 162, ly + 109);
  const cVal = makeText(`${run.coins} 购买点`, 21, PALETTE.goldBright, { bold: true });
  cVal.position.set(lx + 194, ly + 110);
  layer.addChild(coinSp, cVal);

  const extraN = run.extraDice.length;
  const deckT = makeText(`骰池 ${runPool(run).length} 颗${extraN ? ` (+${extraN})` : ''}`, 13.5, 0x9bc4bc);
  deckT.position.set(lx + 162, ly + 146);
  const poolBtn = createButton({
    w: lw - 186,
    h: 32,
    label: '查看牌型 / 骰池',
    accent: 0x3b8c74,
    fontSize: 14.5,
    rivets: false,
    onClick: () => {
      soundEngine.tick(2, true);
      host.setModal('shop_pool');
      host.rebuild();
    },
  });
  poolBtn.position.set(lx + 162, ly + 172);
  layer.addChild(deckT, poolBtn);

  // 已装符箓 3 槽（紧接大人物区，点击看详情，右侧售出/折抵）
  const cHead = makeText(
    host.pendingReplaceOfferIdx !== null ? '▼ 点击下方旧符折抵替换' : `已装符箓 (${run.charms.length}/3) · 点看详情或半价出售`,
    15.5,
    host.pendingReplaceOfferIdx !== null ? PALETTE.amber : PALETTE.goldBright,
    { bold: true },
  );
  cHead.position.set(lx + 14, ly + 228);
  layer.addChild(cHead);

  for (let i = 0; i < 3; i++) {
    const cid = run.charms[i];
    const sy = ly + 252 + i * 74;
    const row = new Container();
    row.position.set(lx + 12, sy);
    const sg = new Graphics();
    drawStonePanel(sg, 0, 0, lw - 24, 68, {
      fill: cid !== undefined ? 0x172128 : 0x10171c,
      border: host.pendingReplaceOfferIdx !== null && cid !== undefined ? PALETTE.amber : 0x4b5e67,
      rivets: false,
    });
    row.addChild(sg);

    if (cid !== undefined) {
      const def = CHARMS[cid];
      const asc = isCharmAscended(run, cid);
      const vis = charmVisualTheme(def.tier, asc);
      const refund = charmSellValue(cid, asc);
      if (host.pendingReplaceOfferIdx === null) {
        const baseFill = asc ? vis.fill : [0x12221e, 0x1a1829, 0x221c12][def.tier];
        sg.clear();
        if (!asc && def.tier === 0) stonePlate(sg, 'owned', 0, 0, lw - 24, 68, 19);
        else drawStonePanel(sg, 0, 0, lw - 24, 68, { fill: baseFill, border: vis.border, rivets: false });
      }
      const sp = new Sprite(host.textures.charms[cid]);
      sp.anchor.set(0.5);
      fitSprite(sp, 32, 54);
      sp.position.set(28, 34);
      row.addChild(sp);
      if (def.tier === 2) attachImmortalSheen(row, sp, { pseudoGod: asc, intensity: 0.88, phaseOffset: i * 0.7 });

      const gradeTag = charmGradeLabel(def.tier, asc);
      const nm = makeText(asc ? `${def.name} [${gradeTag}]` : def.name, 16.5, asc ? vis.title : PALETTE.goldBright, { bold: true });
      if (nm.width > 186) nm.scale.set(186 / nm.width);
      nm.position.set(54, 9);
      const ds = makeText(`${gradeTag}符箓 · 点看详情`, 13, asc ? vis.title : 0xa8c8c0);
      if (ds.width > 186) ds.scale.set(186 / ds.width);
      ds.position.set(54, 34);
      row.addChild(nm, ds);

      // 点击卡片区看大字详情
      const hitArea = new Graphics();
      hitArea.rect(0, 0, lw - 114, 68).fill({ color: 0xffffff, alpha: 0.001 });
      hitArea.eventMode = 'static';
      hitArea.cursor = 'pointer';
      hitArea.on('pointerup', () => {
        soundEngine.tick(1);
        host.setShopInspect({ kind: 'charm', ownedSlot: i });
        host.setModal('shop_info');
        host.rebuild();
      });
      row.addChild(hitArea);

      const sellB = createButton({
        w: 82,
        h: 34,
        label: host.pendingReplaceOfferIdx !== null ? '折抵换' : `售 +${refund}`,
        accent: host.pendingReplaceOfferIdx !== null ? PALETTE.amber : 0xb87e3b,
        fontSize: 14.5,
        rivets: false,
        onClick: () => {
          if (host.pendingReplaceOfferIdx !== null) {
            const r = host.engine.buyShopCharm(host.pendingReplaceOfferIdx, cid);
            host.setPendingReplaceOfferIdx(null);
            host.showToast(r.msg);
          } else {
            const r = host.engine.sellCharm(cid);
            host.showToast(r.msg);
          }
          host.rebuild();
        },
      });
      sellB.position.set(lw - 112, 17);
      row.addChild(sellB);
    } else {
      sg.texture(art('well'), 0xffffff, 12, 10, 48, 48);
      const et = makeText('空符槽', 14, 0xa0b2be);
      et.anchor.set(0.5);
      et.position.set((lw - 24) * 0.5, 34);
      row.addChild(et);
    }
    layer.addChild(row);
  }

  // 随身法器栏（支持点看详情 + 半价出售）
  const relY = ly + 482;
  const relRow = new Container();
  relRow.position.set(lx + 12, relY);
  const relG = new Graphics();
  drawStonePanel(relG, 0, 0, lw - 24, 68, { fill: 0x162129, border: 0x4b5e67, rivets: false });
  relRow.addChild(relG);
  if (run.bag !== null) {
    const rel = RELICS[run.bag];
    const relBorder = [PALETTE.jade, PALETTE.violet, PALETTE.goldBright][rel.tier];
    const relFill = [0x12221e, 0x1a1829, 0x221c12][rel.tier];
    relG.clear();
    drawStonePanel(relG, 0, 0, lw - 24, 68, { fill: relFill, border: relBorder, rivets: false });
    const sp = new Sprite(host.textures.relics[rel.id]);
    sp.anchor.set(0.5);
    fitSprite(sp, 48, 48);
    sp.position.set(32, 34);
    relRow.addChild(sp);
    if (rel.tier === 2) attachImmortalSheen(relRow, sp, { intensity: 0.9, phaseOffset: 1.5 });
    const rt = makeText(rel.name, 16, relBorder, { bold: true });
    if (rt.width > 176) rt.scale.set(176 / rt.width);
    rt.position.set(64, 10);
    const rd = makeText('每局免费施法 1 次 · 点看详情', 12.5, 0xa8c8c0);
    if (rd.width > 176) rd.scale.set(176 / rd.width);
    rd.position.set(64, 34);
    relRow.addChild(rt, rd);

    const hitArea = new Graphics();
    hitArea.rect(0, 0, lw - 114, 68).fill({ color: 0xffffff, alpha: 0.001 });
    hitArea.eventMode = 'static';
    hitArea.cursor = 'pointer';
    hitArea.on('pointerup', () => {
      soundEngine.tick(1);
      host.setShopInspect({ kind: 'relic', ownedSlot: 'owned' });
      host.setModal('shop_info');
      host.rebuild();
    });
    relRow.addChild(hitArea);

    const sRel = createButton({
      w: 82,
      h: 34,
      label: `售 +${sellValue(rel.cost)}`,
      accent: 0xb87e3b,
      fontSize: 14.5,
      rivets: false,
      onClick: () => {
        const r = host.engine.sellRelic();
        host.showToast(r.msg);
        soundEngine.tick(4, true);
        host.rebuild();
      },
    });
    sRel.position.set(lw - 112, 17);
    relRow.addChild(sRel);
  } else {
    relG.texture(art('well'), 0xffffff, 12, 10, 48, 48);
    const et = makeText('法器位空闲 · 装备后每局施法 1 次', 13.5, 0xa0b2be);
    et.anchor.set(0.5);
    et.position.set((lw + 20) * 0.5, 34);
    relRow.addChild(et);
  }
  layer.addChild(relRow);

  // 底部回春丹行
  const hY = ly + lh - 86;
  const hg = new Graphics();
  stonePlate(hg, 'owned', lx + 12, hY, lw - 24, 74, 19);
  layer.addChild(hg);
  const pillSp = new Sprite(art('potion'));
  fitSprite(pillSp, 53, 53);
  pillSp.position.set(lx + 22, hY + 10);
  layer.addChild(pillSp);

  const ht1 = makeText('回春丹 +2.0 血', 17, PALETTE.jade, { bold: true });
  ht1.position.set(lx + 78, hY + 14);
  const ht2 = makeText(`限购 1 次 · 购后 +3（现价 ${healCost(run)}）`, 12.5, PALETTE.textMuted);
  ht2.position.set(lx + 78, hY + 40);
  layer.addChild(ht1, ht2);

  const hBtn = createButton({
    w: 94,
    h: 40,
    label: shop.healedThisShop ? '已购' : run.hpHalf >= run.maxHpHalf ? '满血' : `${healCost(run)}`,
    icon: !shop.healedThisShop && run.hpHalf < run.maxHpHalf ? art('coin') : undefined,
    iconSize: 21,
    disabled: shop.healedThisShop || run.hpHalf >= run.maxHpHalf || run.coins < healCost(run),
    accent: PALETTE.jade,
    fontSize: 15.5,
    rivets: false,
    onClick: () => {
      const r = host.engine.buyHeal();
      host.showToast(r.msg);
      if (r.ok) {
        soundEngine.sample('charm', 0.42, 1.18);
        soundEngine.tick(4, true);
      }
      host.rebuild();
    },
  });
  hBtn.position.set(lx + lw - 114, hY + 17);
  layer.addChild(hBtn);

  // ===== 右栏货架（双红灯笼 + 3 列符箓架 + 5 列奇珍架） =====
  const rx = lx + lw + 18;
  const rw = mw - lw - 54;

  // 货架标题随解锁进度更新，灯笼跟随文字宽度。
  const openedCharmSlots = run.shopCharmSlots || 3;
  const s1Head = makeText(
    `符箓货架（已开 ${openedCharmSlots} / 4 槽 · 同名重逢摇骰升阶 · 极低概率直出稀世伪阶）`,
    17.5,
    0xf7dea5,
    { bold: true },
  );
  s1Head.anchor.set(0.5, 0);
  s1Head.position.set(rx + rw * 0.5, ly + 4);
  const lampL = new Sprite(art('lantern'));
  lampL.anchor.set(0.5);
  fitSprite(lampL, 35, 39);
  lampL.position.set(s1Head.x - s1Head.width * 0.5 - 24, ly + 15);
  const lampR = new Sprite(art('lantern'));
  lampR.anchor.set(0.5);
  fitSprite(lampR, 35, 39);
  lampR.position.set(s1Head.x + s1Head.width * 0.5 + 24, ly + 15);
  shelfRule(layer, s1Head, rx, 48);
  layer.addChild(s1Head, lampL, lampR);

  // 4 列符箓货架（左超大竖符 + 右精简必要信息与短简介，点击进入二级详情菜单）
  const cTop = ly + 36;
  const cH = 274;
  const cGap = 12;
  const cW = (rw - cGap * 3) / 4;
  for (let idx = 0; idx < 4; idx++) {
    const cx = rx + idx * (cW + cGap);
    const offer = shop.charms[idx];
    if (!offer) {
      const unlockCost = idx === openedCharmSlots ? nextCharmSlotCost(run) : null;
      const g = new Graphics();
      g.texture(art('sealed'), 0xffffff, cx, cTop, cW, cH);
      g.texture(art('chains'), 0xffffff, cx, cTop, cW, 145);
      layer.addChild(g);

      const hint = makeText('秘符封槽\n永久扩充至 4 格符架\n提高重逢升品与稀世机遇', 13.5, PALETTE.textMuted, { align: 'center' });
      hint.anchor.set(0.5, 0);
      hint.position.set(cx + cW * 0.5, cTop + 150);
      layer.addChild(hint);

      if (unlockCost !== null) {
        const ub = createButton({
          w: cW - 24,
          h: 42,
          label: `${unlockCost} 解锁`,
          icon: art('coin'),
          iconSize: 22,
          disabled: run.coins < unlockCost,
          gold: false,
          fontSize: 16.5,
          onClick: () => {
            const r = host.engine.unlockShopCharmSlot();
            host.showToast(r.msg);
            if (r.ok) soundEngine.sample('charm', 0.45, 1.25);
            host.rebuild();
          },
        });
        ub.position.set(cx + 12, cTop + cH - 54);
        layer.addChild(ub);
      }
      continue;
    }

    const def = CHARMS[offer.id];
    const ownedBase = run.charms.includes(offer.id) && !isCharmAscended(run, offer.id);
    const isDirectPseudo = Boolean(offer.ascended);
    const isGambleAscend = !isDirectPseudo && ownedBase;
    const targetPseudoName = PSEUDO_GRADES[def.tier];
    const targetEl = resolveOfferAscendEl(offer);
    const vis = charmVisualTheme(def.tier, isDirectPseudo || isGambleAscend);

    const card = new Container();
    card.position.set(cx, cTop);
    const g = new Graphics();
    g.texture(art('card'), offer.sold ? 0x838a92 : 0xffffff, 0, 0, cW, cH);
    if (!offer.sold && vis.border !== PALETTE.jade) {
      g.rect(2, 2, cW-4, cH-4).stroke({ color: vis.border, width: 2.5, alpha: 0.74 });
    }
    if ((isDirectPseudo || isGambleAscend) && !offer.sold) {
      g.ellipse(60, 108, 48, 84).fill({ color: vis.border, alpha: 0.14 });
      if (def.tier === 2) {
        g.rect(4, 4, cW - 8, cH - 8).stroke({ color: 0xffd269, width: 1, alpha: 0.45 });
      }
    }
    card.addChild(g);

    // 左侧：超大高清竖符本体（无多余内框，直接悬浮展示）
    const sp = new Sprite(host.textures.charms[offer.id]);
    sp.anchor.set(0.5);
    fitSprite(sp, 98, 184);
    sp.position.set(58, 106);
    sp.alpha = offer.sold ? 0.25 : 1;
    card.addChild(sp);
    if (def.tier === 2 && !offer.sold) {
      attachImmortalSheen(card, sp, { pseudoGod: isDirectPseudo || isGambleAscend, phaseOffset: idx * 0.75 });
    }

    // 右侧：流式垂直排版（严格防堆叠：自动钳宽单行标题 + 动态顺延纵坐标）
    const infoX = 114;
    const infoW = cW - infoX - 10;

    let curY = 18;
    if ((isDirectPseudo || isGambleAscend) && !offer.sold) {
      const tagLabel = isDirectPseudo ? `稀世·${targetPseudoName}` : `摇骰升${targetPseudoName}`;
      const pill = makeText(tagLabel, 11.5, vis.badgeTxt, { bold: true });
      if (pill.width > infoW - 12) pill.scale.set((infoW - 12) / pill.width);
      const pw = Math.min(infoW, Math.ceil(pill.width) + 12);
      const bg = new Graphics();
      bg.rect(infoX, curY, pw, 20).fill({ color: vis.badgeBg });
      bg.rect(infoX, curY, pw, 20).stroke({ color: vis.border, width: 1 });
      pill.position.set(infoX + 6, curY + 3);
      card.addChild(bg, pill);
      curY += 25;
    } else {
      const gTag = makeText(`• ${GRADES[def.tier]}符箓`, 13, offer.sold ? 0x677982 : vis.title, { bold: true });
      gTag.position.set(infoX, curY);
      card.addChild(gTag);
      curY += 24;
    }

    const nm = makeText(def.name, 20.5, offer.sold ? 0x778991 : vis.title, { bold: true });
    if (nm.width > infoW) nm.scale.set(infoW / nm.width);
    nm.position.set(infoX, curY);
    card.addChild(nm);
    curY += Math.ceil(nm.height) + 4;

    if (offer.sticker === 'eternal' || offer.sticker === 'fleeting') {
      const stLbl = offer.sticker === 'eternal' ? '◆ 心魔印 · 不可售' : '◆ 易逝印 · 限 5 局';
      const stCol = offer.sticker === 'eternal' ? 0xff7c8a : 0x9ec5d6;
      const stTxt = makeText(stLbl, 11.5, offer.sold ? 0x667880 : stCol, { bold: true });
      if (stTxt.width > infoW) stTxt.scale.set(infoW / stTxt.width);
      stTxt.position.set(infoX, curY);
      card.addChild(stTxt);
      curY += Math.ceil(stTxt.height) + 3;
    }

    if (isGambleAscend && !offer.sold) {
      const sub = makeText(`凑3颗【${targetEl}】升阶`, 12.5, ELEM_COLORS[targetEl].gem, { bold: true });
      if (sub.width > infoW) sub.scale.set(infoW / sub.width);
      sub.position.set(infoX, curY);
      card.addChild(sub);
      curY += Math.ceil(sub.height) + 4;
    } else if (isDirectPseudo && !offer.sold) {
      const sub = makeText(ownedBase ? '买即稳升伪阶' : '2倍直购伪阶', 12, vis.title, { bold: true });
      if (sub.width > infoW) sub.scale.set(infoW / sub.width);
      sub.position.set(infoX, curY);
      card.addChild(sub);
      curY += Math.ceil(sub.height) + 4;
    }

    const briefStr = shopCharmBrief(offer.id, isDirectPseudo || isGambleAscend);
    const maxDescH = Math.max(36, cH - 82 - curY);
    let ds = makeText(briefStr, 14.5, offer.sold ? 0x6e8088 : PALETTE.textCream, { wordWrapWidth: infoW });
    if (ds.height > maxDescH) {
      ds.destroy();
      ds = makeText(briefStr, 12, offer.sold ? 0x6e8088 : PALETTE.textCream, { wordWrapWidth: infoW });
    }
    ds.position.set(infoX, curY);
    card.addChild(ds);

    inspectHint(card, cW, cH);

    // 点击卡片弹出二级详情菜单（完整规则 + 真实像素骰面演示 + 快捷操作）
    const clickZone = new Graphics();
    clickZone.rect(0, 0, cW, cH - 58).fill({ color: 0xffffff, alpha: 0.001 });
    clickZone.eventMode = 'static';
    clickZone.cursor = 'pointer';
    clickZone.on('pointerup', () => {
      soundEngine.tick(1);
      host.setShopInspect({ kind: 'charm', offerIndex: idx });
      host.setModal('shop_info');
      host.rebuild();
    });
    card.addChild(clickZone);

    const maxTradeIn = !ownedBase && run.charms.length >= 3
      ? Math.max(...run.charms.map((id) => charmSellValue(id, isCharmAscended(run, id))))
      : 0;
    const canAffordCharm = ownedBase
      ? run.coins >= offer.price
      : run.charms.length >= 3
        ? run.coins + maxTradeIn >= offer.price
        : run.coins >= offer.price;

    const btnLabel = offer.sold
      ? (offer.failedAscend ? '升阶失败' : '已售出')
      : isGambleAscend
        ? `${offer.price} 升级${targetPseudoName}`
        : isDirectPseudo && ownedBase
          ? `${offer.price} 稳升${targetPseudoName}`
          : `${offer.price} ${run.charms.length >= 3 ? '折抵替换' : '购买'}`;

    const buyB = createButton({
      w: cW - 24,
      h: 42,
      label: btnLabel,
      icon: offer.sold ? undefined : art('coin'),
      iconSize: 22,
      disabled: offer.sold || !canAffordCharm,
      gold: !offer.sold && canAffordCharm && !isGambleAscend,
      accent: isGambleAscend ? vis.border : isDirectPseudo ? vis.border : undefined,
      fontSize: 16,
      onClick: () => {
        if (isGambleAscend) {
          // 同名重逢升阶：先打开升级规则与摇骰说明确认弹窗，玩家明确规则后再进摇骰仪式！
          soundEngine.tick(1);
          host.setShopInspect({ kind: 'charm', offerIndex: idx });
          host.setModal('shop_info');
          host.rebuild();
        } else if (!ownedBase && run.charms.length >= 3) {
          host.setPendingReplaceOfferIdx(idx);
          host.showToast('符槽已满，请点左侧任意旧符折抵替换！', 2.8);
          host.rebuild();
        } else {
          const r = host.engine.buyShopCharm(idx);
          host.showToast(r.msg, 2.8);
          if (r.ok) {
            if (r.ascendedHit === false) soundEngine.sound(180, 0.22, 0.06, 0.35);
            else soundEngine.sample('charm', 0.6, r.ascendedHit ? 1.25 : 1.1);
          }
          host.rebuild();
        }
      },
    });
    buyB.position.set(12, cH - 54);
    card.addChild(buyB);
    layer.addChild(card);
  }

  // 右下：5 格奇珍货架（超大原画悬浮主角 + 极简去框简介，点击进二级详情菜单）
  const s2Y = cTop + cH + 14;
  const s2Head = makeText(`奇珍货架 · 悟道卷与法器混池（已开 ${run.shopSlots} / 5 槽 · 点击卡片看详情）`, 17.5, 0xf7dea5, { bold: true });
  s2Head.anchor.set(0.5, 0);
  s2Head.position.set(rx + rw * 0.5, s2Y);
  shelfRule(layer, s2Head, rx, 16);
  layer.addChild(s2Head);

  const wTop = s2Y + 30;
  const wH = ly + lh - wTop;
  const wGap = 12;
  const wCardW = (rw - wGap * 4) / 5;

  for (let idx = 0; idx < 5; idx++) {
    const wx = rx + idx * (wCardW + wGap);
    const cur = shop.curios[idx];
    if (!cur) {
      const unlockCost = idx === run.shopSlots ? nextSlotCost(run) : null;
      const g = new Graphics();
      g.texture(art('sealed'), 0xffffff, wx, wTop, wCardW, wH);
      layer.addChild(g);
      const lk = new Sprite(art('lockLarge'));
      lk.anchor.set(0.5);
      fitSprite(lk, 45, 54);
      lk.position.set(wx + wCardW * 0.5, wTop + 92);
      layer.addChild(lk);

      const hint = makeText(unlockCost !== null ? '秘宝封槽\n永久扩容新货位' : '需先解锁前槽', 14, PALETTE.textMuted, { align: 'center' });
      hint.anchor.set(0.5, 0);
      hint.position.set(wx + wCardW * 0.5, wTop + 144);
      layer.addChild(hint);

      if (unlockCost !== null) {
        const ub = createButton({
          w: wCardW - 22,
          h: 40,
          label: `${unlockCost} 解锁`,
          icon: art('coin'),
          iconSize: 22,
          disabled: run.coins < unlockCost,
          fontSize: 16.5,
          onClick: () => {
            const r = host.engine.unlockShopSlot();
            host.showToast(r.msg);
            if (r.ok) soundEngine.sample('charm', 0.4, 1.25);
            host.rebuild();
          },
        });
        ub.position.set(wx + 11, wTop + wH - 52);
        layer.addChild(ub);
      }
      continue;
    }

    const isScroll = cur.kind === 'scroll';
    const sc = isScroll ? SCROLLS[cur.id] : null;
    const rel = !isScroll ? RELICS[cur.id] : null;
    const col = isScroll ? 0x95dfbf : [0x95dfbf, PALETTE.violet, PALETTE.goldBright][rel!.tier];

    const card = new Container();
    card.position.set(wx, wTop);
    const g = new Graphics();
    g.texture(art('subcard'), cur.sold ? 0x848690 : 0xffffff, 0, 0, wCardW, wH);
    if (!cur.sold && !isScroll && rel!.tier > 0) {
      g.rect(2, 2, wCardW-4, wH-4).stroke({ color: col, width: 2, alpha: 0.66 });
    }
    card.addChild(g);

    // 上半区：超大法器 / 悟道卷本体直接悬浮，无多余小框
    const sp = new Sprite(isScroll ? host.textures.scrolls[cur.id] : host.textures.relics[cur.id]);
    sp.anchor.set(0.5);
    if (isScroll) fitSprite(sp, 158, 128);
    else fitSprite(sp, 126, 126);
    sp.position.set(wCardW * 0.5, 76);
    sp.alpha = cur.sold ? 0.28 : 1;
    card.addChild(sp);
    if (!isScroll && rel!.tier === 2 && !cur.sold) {
      attachImmortalSheen(card, sp, { phaseOffset: idx * 0.8 + 0.4 });
    }

    const maxTxtW = wCardW - 18;
    const scrollLv = isScroll ? (run.levels[sc!.id] || 0) : 0;
    const nmText = isScroll
      ? (scrollLv > 0 ? `${sc!.name} Lv.${scrollLv}` : sc!.name)
      : rel!.name;
    const nm = makeText(nmText, scrollLv > 0 ? 17.5 : 19.5, cur.sold ? 0x6f818a : col, { bold: true });
    if (nm.width > maxTxtW) nm.scale.set(maxTxtW / nm.width);
    nm.anchor.set(0.5, 0);
    nm.position.set(wCardW * 0.5, 146);
    card.addChild(nm);

    const line1Y = 146 + Math.ceil(nm.height) + 6;
    if (isScroll) {
      const entries = Object.entries(sc!.boost);
      const targetNames = shopScrollTargetsBrief(sc!.id, entries);
      const [firstC, firstM] = entries[0][1];
      const maxC = Math.max(...entries.map(([, [c]]) => c));
      const maxM = Math.max(...entries.map(([, [, m]]) => m));
      const deltaStr = firstC === maxC && firstM === maxM
        ? `永久 +${firstC}点 +${firstM}倍`
        : `永久 +${firstC}~${maxC}点 +${firstM}~${maxM}倍`;

      const l1 = makeText(targetNames, 14.5, cur.sold ? 0x6a7c84 : PALETTE.textCream, { bold: true, align: 'center' });
      if (l1.width > maxTxtW) l1.scale.set(maxTxtW / l1.width);
      l1.anchor.set(0.5, 0);
      l1.position.set(wCardW * 0.5, line1Y);

      const l2 = makeText(deltaStr, 13.5, scrollLv > 0 ? 0x7ef0be : PALETTE.goldBright, { bold: true });
      if (l2.width > maxTxtW) l2.scale.set(maxTxtW / l2.width);
      l2.anchor.set(0.5, 0);
      l2.position.set(wCardW * 0.5, line1Y + Math.ceil(l1.height) + 5);
      card.addChild(l1, l2);
    } else {
      const spSpec = rel!.refineSpec;
      const b1 = makeText(shopRelicBrief(rel!.id), 14.5, cur.sold ? 0x6a7c84 : PALETTE.textCream, { bold: true, align: 'center' });
      if (b1.width > maxTxtW) b1.scale.set(maxTxtW / b1.width);
      b1.anchor.set(0.5, 0);
      b1.position.set(wCardW * 0.5, line1Y);

      const b2 = makeText(`${GRADES[rel!.tier]}法器 · 炼【${spSpec.mark}】灵骰`, 13.5, col);
      if (b2.width > maxTxtW) b2.scale.set(maxTxtW / b2.width);
      b2.anchor.set(0.5, 0);
      b2.position.set(wCardW * 0.5, line1Y + Math.ceil(b1.height) + 5);
      card.addChild(b1, b2);
    }

    inspectHint(card, wCardW, wH);

    // 点击卡片区打开二级详情菜单（完整说明 + 真实像素骰面演示）
    const hitZone = new Graphics();
    hitZone.rect(0, 0, wCardW, wH - 56).fill({ color: 0xffffff, alpha: 0.001 });
    hitZone.eventMode = 'static';
    hitZone.cursor = 'pointer';
    hitZone.on('pointerup', () => {
      soundEngine.tick(1);
      host.setShopInspect({ kind: isScroll ? 'scroll' : 'relic', offerIndex: idx });
      host.setModal('shop_info');
      host.rebuild();
    });
    card.addChild(hitZone);

    if (isScroll) {
      const b1 = createButton({
        w: wCardW - 20,
        h: 40,
        gold: true,
        label: cur.sold ? '已售出' : `${sc!.cost} 悟道`,
        icon: cur.sold ? undefined : art('coin'),
        iconSize: 21,
        disabled: cur.sold || run.coins < sc!.cost,
        fontSize: 15.5,
        rivets: false,
        onClick: () => {
          const r = host.engine.buyShopCurio(idx);
          host.showToast(r.msg);
          if (r.ok) soundEngine.tick(4, true);
          host.rebuild();
        },
      });
      b1.position.set(10, wH - 52);
      card.addChild(b1);
    } else {
      const bw = (wCardW - 26) * 0.5;
      const oldRef = run.bag !== null ? sellValue(RELICS[run.bag].cost) : 0;
      const eqCost = Math.max(0, rel!.cost - oldRef);
      const bEq = createButton({
        w: bw,
        h: 40,
        gold: true,
        label: cur.sold ? '已售' : `${eqCost} ${run.bag !== null ? '换' : '装'}`,
        disabled: cur.sold || run.bag === rel!.id || run.coins < eqCost,
        fontSize: 14.5,
        rivets: false,
        onClick: () => {
          const r = host.engine.buyShopCurio(idx, 'equip');
          host.showToast(r.msg);
          if (r.ok) soundEngine.tick(4, true);
          host.rebuild();
        },
      });
      bEq.position.set(10, wH - 52);

      const bRef = createButton({
        w: bw,
        h: 40,
        gold: true,
        label: cur.sold ? '—' : `${rel!.cost} 炼`,
        disabled: cur.sold || run.coins < rel!.cost,
        accent: PALETTE.jade,
        fontSize: 14.5,
        rivets: false,
        onClick: () => {
          host.setPendingRefineIdx(idx);
          const spSpec = rel!.refineSpec;
          host.setPendingRefineN(Array.isArray(spSpec.n) ? spSpec.n[0] : spSpec.n);
          host.setModal('refine_pick');
          host.rebuild();
        },
      });
      bRef.position.set(16 + bw, wH - 52);
      card.addChild(bEq, bRef);
    }
    layer.addChild(card);
  }
}

/** 黑市符箓精炼短简介（主货架仅展示核心，详情见二级菜单） */
function shopCharmBrief(id: number, ascended: boolean): string {
  switch (id) {
    case 0: return ascended ? '一对/两对\n+30~45点 +2~3倍' : '一对/两对\n+20~30点 +1~2倍';
    case 1: return ascended ? '三同/三带二 +4倍\n四五同点 +7倍' : '三同/三带二 +3倍\n四五同点 +5倍';
    case 2: return ascended ? '五行齐全时\n+45点 +4倍' : '五行齐全时\n+30点 +3倍';
    case 3: return ascended ? '每局重摇次数\n额外 +2 次' : '每局重摇次数\n额外 +1 次';
    case 4: return ascended ? '顺子+45点+5倍\n复合五行 ×1.55' : '顺子+30点+4倍\n复合五行 ×1.4';
    case 5: return ascended ? '3/4/5 同五行\n阶梯大幅加点倍' : '3/4/5 同五行\n阶梯加点加倍';
    case 6: return ascended ? '剩余3存骰有对\n本手倍率 ×1.6' : '剩余3存骰有对\n本手倍率 ×1.4';
    case 7: return ascended ? '连打必杀叠独立\n倍率（上限×2.25）' : '连打必杀叠独立\n倍率（上限×2）';
    case 8: return ascended ? '5异点即算顺子\n顺子倍率 ×2.35' : '5异点即算顺子\n顺子倍率 ×2';
    case 9: return ascended ? '触发复合牌型\n总倍率 ×1.75' : '触发复合牌型\n总倍率 ×1.5';
    case 10: return ascended ? '计分骰每含5/6\n+25点 +1倍' : '计分骰每含5/6\n+15点 +1倍';
    case 11: return ascended ? '每10持币 +2倍\n最高 +14倍率' : '每10持币 +2倍\n最高 +10倍率';
    case 12: return ascended ? '打两对永久叠倍\n额外再 +4倍' : '打两对永久叠倍\n他牌型叠层减半';
    case 13: return ascended ? '5骰全奇或全偶\n+70点 +11倍' : '5骰全奇或全偶\n+50点 +8倍';
    case 14: return ascended ? '属三带二/四五同\n总倍率 ×1.7' : '属三带二/四五同\n总倍率 ×1.5';
    case 15: return ascended ? '三带二 ×1.7\n四五同点 ×2.3' : '三带二 ×1.5\n四五同点 ×2';
    case 16: return ascended ? '两对按三带二算\n再 ×1.25倍率' : '两对直接按\n三带二结算';
    case 17: return ascended ? '同五行升档结算\n五同属性 ×1.8' : '同五行升档结算\n五同属性 ×1.5';
    case 18: return ascended ? '全局气运 +2\n大幅提升机缘' : '全局气运 +1\n提升正向机缘';
    case 19: return ascended ? '1/3 触发天雷绝杀\n总倍率 ×3.6' : '1/3 触发天雷绝杀\n总倍率 ×3';
    case 20: return ascended ? '抗性+40% 反赚\n满血 +35点+3倍' : '抗性+30% 反赚\n满血 +25点+2倍';
    default: return CHARMS[id]?.desc.slice(0, 18) ?? '';
  }
}

/** 黑市悟道卷强化目标精炼单行名称（防归元卷/聚星卷长目标名换行堆叠） */
function shopScrollTargetsBrief(id: number, entries: Array<[string, [number, number]]>): string {
  switch (id) {
    case 0: return '一对 / 两对';
    case 1: return '顺子';
    case 2: return '五行齐全';
    case 3: return '三 / 四 / 五同点';
    case 4: return '三带二 / 属三带二';
    case 5: return '三 / 四 / 五同属性';
    default: return entries.map(([k]) => (k === '属性三带二' ? '属三带二' : k)).join(' / ');
  }
}

/** 黑市法器精炼短简介 */
function shopRelicBrief(id: number): string {
  switch (id) {
    case 0: return '复制点数 · 附【玄】';
    case 1: return '翻转1~3骰 · 【强术】';
    case 2: return '交换2骰点数 · 【术】';
    case 3: return '单骰点数 ±1 · 【术】';
    case 4: return '改1~2骰五行 · 【术】';
    case 5: return '前2骰五行点数归元';
    default: return '每局施法 / 炼化灵骰';
  }
}

/** 1:1 复刻 v14.2 `inspectShopItem()`：黑市点击任意符箓/悟道卷/法器弹出大字详情与素色/彩色像素骰面演示 */
function buildShopInfoModal(layer: Container, host: ModalHost): void {
  const target = host.shopInspect;
  const run = host.engine.run;
  const shop = run.shop;
  if (!target || !shop) { host.setModal('shop'); return; }

  const previewOffer = target.kind === 'charm' && target.offerIndex !== undefined ? shop.charms[target.offerIndex] : null;
  const previewIsAscend = Boolean(
    target.kind === 'charm' &&
      typeof target.ownedSlot !== 'number' &&
      previewOffer &&
      !previewOffer.ascended &&
      run.charms.includes(previewOffer.id) &&
      !isCharmAscended(run, previewOffer.id),
  );

  const mw = 840;
  const mh = target.kind === 'relic' ? 560 : previewIsAscend ? 530 : 450;
  const mx = (STAGE_W - mw) * 0.5;
  const my = (STAGE_H - mh) * 0.5;

  const box = new Graphics();
  drawStonePanel(box, mx, my, mw, mh, { fill: PALETTE.ironBg, border: PALETTE.ironEdgeHi });
  stoneHeader(box, mx, my, mw, 60);
  box.moveTo(mx, my + 62).lineTo(mx + mw, my + 62).stroke({ color: PALETTE.ironEdge, width: 2 });
  box.eventMode = 'static';
  layer.addChild(box);

  const backShop = () => {
    host.setShopInspect(null);
    host.setModal('shop');
    host.rebuild();
  };

  if (target.kind === 'charm') {
    const isOwned = typeof target.ownedSlot === 'number';
    const offer = target.offerIndex !== undefined ? shop.charms[target.offerIndex] : null;
    const cid = isOwned ? run.charms[target.ownedSlot as number] : offer?.id;
    if (cid === undefined) { backShop(); return; }
    const def = CHARMS[cid];
    const ownedAsc = isCharmAscended(run, cid);
    const ownedBase = !isOwned && run.charms.includes(cid) && !ownedAsc;
    const isDirectPseudo = Boolean(offer?.ascended);
    const isGambleAscend = !isOwned && !isDirectPseudo && ownedBase;
    const showAscended = isOwned ? ownedAsc : (isDirectPseudo || isGambleAscend);
    const vis = charmVisualTheme(def.tier, showAscended);
    const gradeTag = charmGradeLabel(def.tier, showAscended);
    const targetEl = offer ? resolveOfferAscendEl(offer) : '火';
    const ritualSpec = isGambleAscend ? ascendRitualSpec(def.tier, targetEl, run) : null;

    const h = makeText(
      isGambleAscend ? `${def.name} · 摇骰升阶【${PSEUDO_GRADES[def.tier]}】` : showAscended ? `${def.name} · ${gradeTag}` : def.name,
      25,
      vis.title,
      { bold: true },
    );
    h.position.set(mx + 26, my + 16);
    layer.addChild(h);

    const sp = new Sprite(host.textures.charms[cid]);
    sp.anchor.set(0.5);
    fitSprite(sp, 86, 148);
    sp.position.set(mx + 92, my + 152);
    layer.addChild(sp);
    if (def.tier === 2) attachImmortalSheen(layer, sp, { pseudoGod: showAscended });

    const infoHead = isGambleAscend
      ? `同名重逢升阶：${GRADES[def.tier]} → ${PSEUDO_GRADES[def.tier]} · 消耗 ${offer!.price} 点（失败不退点）`
      : isDirectPseudo
        ? `稀世${gradeTag}成品 · 售价 ${offer!.price} 点（直接稳升，无需摇骰）`
        : `${gradeTag}符箓 · ${isOwned ? `回收 +${charmSellValue(cid, ownedAsc)} 点` : `${offer?.price ?? def.cost} 点（回收 +${charmSellValue(cid, false)} 点）`}`;
    const g1 = makeText(infoHead, 16, vis.title, { bold: true, wordWrapWidth: mw - 200 });
    g1.position.set(mx + 168, my + 84);

    const bodyText = isGambleAscend
      ? `升阶后效果：${charmDisplayDesc(cid, true)}\n当前效果：${def.desc}`
      : charmDisplayDesc(cid, showAscended);
    const d1 = makeText(bodyText, 17.5, PALETTE.textCream, { wordWrapWidth: mw - 200 });
    d1.position.set(mx + 168, my + 84 + Math.ceil(g1.height) + 10);
    layer.addChild(g1, d1);

    if (isGambleAscend && ritualSpec) {
      // 摇骰炼符规则专框（清晰告知目标五行、锁定重摇机制、基础次数与气运加赠，绝不展示抽象百分比）
      const elCol = ELEM_COLORS[ritualSpec.targetEl];
      const rx = mx + 36;
      const ry = my + 244;
      const rw = mw - 72;
      const rh = 196;
      const rg = new Graphics();
      drawStonePanel(rg, rx, ry, rw, rh, { fill: 0x0f1921, border: elCol.gem, rivets: false });
      rg.rect(rx + 2, ry + 2, rw - 4, 38).fill({ color: 0x16242f });
      layer.addChild(rg);

      const rTitle = makeText(`摇骰升阶规则 · 仅判定五行属性（不计点数）`, 16.5, 0xffdf80, { bold: true });
      rTitle.position.set(rx + 18, ry + 10);
      layer.addChild(rTitle);

      // 左侧展示 3 枚纯五行色块图示（仅写五行字、绝不画点数，杜绝误以为要凑点数）
      for (let k = 0; k < 3; k++) {
        const tx = rx + 48 + k * 48;
        const ty = ry + 104;
        const tile = new Graphics();
        tile.roundRect(tx - 19, ty - 19, 38, 38, 5).fill({ color: elCol.deep, alpha: 0.72 });
        tile.roundRect(tx - 19, ty - 19, 38, 38, 5).stroke({ color: elCol.gem, width: 1.5, alpha: 0.85 });
        const ch = makeText(ritualSpec.targetEl, 20, elCol.gem, { bold: true });
        ch.anchor.set(0.5);
        ch.position.set(tx, ty);
        layer.addChild(tile, ch);
      }
      const elTag = makeText(`目标：凑齐 3 颗【${ritualSpec.targetEl}】`, 15.5, elCol.gem, { bold: true });
      elTag.anchor.set(0.5, 0);
      elTag.position.set(rx + 96, ry + 144);
      layer.addChild(elTag);

      // 右侧大白话逐条说明
      const luckLine = ritualSpec.luckBonusRolls > 0
        ? `摇骰机会：基础 ${ritualSpec.baseRolls} 次 + 【气运加赠 1 次】＝ 共 ${ritualSpec.totalRolls} 次！`
        : `摇骰机会：共 ${ritualSpec.baseRolls} 次（提升气运可额外获赠 +1 次机会）`;
      const rulesTxt = makeText(
        `① 投入 ${ritualSpec.diceCount} 颗纯净五行灵骰，点击骰盅亲手摇骰。\n` +
        `② 每次摇出的【${ritualSpec.targetEl}】行骰自动锁住发金光，未中杂骰继续重摇。\n` +
        `③ 在次数用尽前凑齐 3 颗【${ritualSpec.targetEl}】即升阶成功，否则炼化失败。`,
        15,
        PALETTE.textCream,
        { wordWrapWidth: rw - 216 },
      );
      rulesTxt.position.set(rx + 198, ry + 54);

      const rollsTxt = makeText(
        luckLine,
        15.5,
        ritualSpec.luckBonusRolls > 0 ? 0xffde6a : 0x9bd7c6,
        { bold: true, wordWrapWidth: rw - 216 },
      );
      rollsTxt.position.set(rx + 198, ry + 148);
      layer.addChild(rulesTxt, rollsTxt);
    } else {
      const demos = buildCharmDemoRows(host.textures, cid);
      if (demos.length) {
        const dg = new Graphics();
        drawStonePanel(dg, mx + 36, my + 256, mw - 72, 108, { fill: 0x101a22, border: 0x35545e, rivets: false });
        layer.addChild(dg);
        demos.forEach((row, i) => {
          row.position.set(mx + 60, my + 268 + i * 48);
          layer.addChild(row);
        });
      }
    }

    if (isOwned) {
      const sBtn = createButton({
        w: 156,
        h: 46,
        label: `出售 +${charmSellValue(cid, ownedAsc)} 点`,
        accent: 0xb87e3b,
        fontSize: 16,
        onClick: () => {
          const r = host.engine.sellCharm(cid);
          host.showToast(r.msg);
          backShop();
        },
      });
      sBtn.position.set(mx + 36, my + mh - 66);
      layer.addChild(sBtn);
    }

    const bBack = createButton({ w: 144, h: 46, label: '返回黑市', fontSize: 16, onClick: backShop });
    bBack.position.set(mx + mw - (offer && !offer.sold ? 386 : 180), my + mh - 66);
    layer.addChild(bBack);

    if (offer && !offer.sold) {
      const full = !ownedBase && run.charms.length >= 3;
      const buyTxt = isGambleAscend
        ? `确认摇骰升级 (${offer.price}点)`
        : isDirectPseudo && ownedBase
          ? `稳升${PSEUDO_GRADES[def.tier]} (${offer.price}点)`
          : full
            ? `折抵替换 (${offer.price}点)`
            : `购买 (${offer.price}点)`;
      const bBuy = createButton({
        w: 218,
        h: 46,
        label: buyTxt,
        gold: !isGambleAscend,
        accent: isGambleAscend ? vis.border : undefined,
        disabled: ownedBase && run.coins < offer.price,
        fontSize: 15,
        onClick: () => {
          if (isGambleAscend) {
            host.onStartCharmAscend(target.offerIndex!);
          } else if (full) {
            host.setPendingReplaceOfferIdx(target.offerIndex!);
            host.showToast('符槽已满，请点左侧任意旧符折抵替换！', 2.8);
            backShop();
          } else {
            const r = host.engine.buyShopCharm(target.offerIndex!);
            host.showToast(r.msg, 2.8);
            if (r.ok) {
              if (r.ascendedHit === false) soundEngine.sound(180, 0.22, 0.06, 0.35);
              else soundEngine.sample('charm', 0.55, r.ascendedHit ? 1.25 : 1.1);
            }
            backShop();
          }
        },
      });
      bBuy.position.set(mx + mw - 234, my + mh - 66);
      layer.addChild(bBuy);
    }
  } else if (target.kind === 'scroll') {
    const cur = target.offerIndex !== undefined ? shop.curios[target.offerIndex] : null;
    if (!cur || cur.kind !== 'scroll') { backShop(); return; }
    const sc = SCROLLS[cur.id];
    const lv = run.levels[sc.id] || 0;

    const h = makeText(lv > 0 ? `${sc.name}  Lv.${lv}` : sc.name, 26, 0x79efb6, { bold: true });
    h.position.set(mx + 26, my + 16);
    layer.addChild(h);

    const sp = new Sprite(host.textures.scrolls[sc.id]);
    sp.anchor.set(0.5);
    fitSprite(sp, 118, 102);
    sp.position.set(mx + 96, my + 144);
    layer.addChild(sp);

    const g1 = makeText(`悟道卷 · 消耗品 · ${sc.cost} 点（当前强化等级 Lv.${lv}）`, 17, 0x79efb6, { bold: true });
    g1.position.set(mx + 168, my + 96);
    const d1 = makeText(`购入后立即永久升级对应牌型：\n${sc.summary}`, 20, PALETTE.textCream, { wordWrapWidth: mw - 200 });
    d1.position.set(mx + 168, my + 132);
    layer.addChild(g1, d1);

    const boostEntries = Object.entries(sc.boost);
    const dg = new Graphics();
    drawStonePanel(dg, mx + 36, my + 220, mw - 72, Math.max(84, boostEntries.length * 48 + 20), { fill: 0x101a22, border: 0x35545e, rivets: false });
    layer.addChild(dg);
    boostEntries.forEach(([k, [dc, dm]], i) => {
      const row = makeHandDemoRow(host.textures, k);
      const ry = my + 232 + i * 48;
      if (row) {
        row.position.set(mx + 56, ry);
        layer.addChild(row);
      }
      const live = getHandLiveStats(k, run);
      const nextStr = live.isElem ? `+${live.score + dc}/+${live.mult + dm}` : `${live.score + dc}×${live.mult + dm}`;
      const statT = makeText(`现 ${live.text}  →  ${nextStr}`, 17, lv > 0 ? PALETTE.jade : PALETTE.goldBright, { bold: true });
      statT.anchor.set(1, 0);
      statT.position.set(mx + mw - 56, ry + 8);
      layer.addChild(statT);
    });

    const bBack = createButton({ w: 144, h: 46, label: '返回黑市', fontSize: 16, onClick: backShop });
    bBack.position.set(mx + mw - (cur.sold ? 180 : 344), my + mh - 66);
    layer.addChild(bBack);

    if (!cur.sold) {
      const bBuy = createButton({
        w: 176,
        h: 46,
        label: `悟道 · ${sc.cost} 点`,
        gold: true,
        disabled: run.coins < sc.cost,
        fontSize: 16,
        onClick: () => {
          const r = host.engine.buyShopCurio(target.offerIndex!);
          host.showToast(r.msg);
          if (r.ok) soundEngine.tick(4, true);
          backShop();
        },
      });
      bBuy.position.set(mx + mw - 196, my + mh - 66);
      layer.addChild(bBuy);
    }
  } else {
    const isOwned = target.ownedSlot === 'owned';
    const cur = target.offerIndex !== undefined ? shop.curios[target.offerIndex] : null;
    const rid = isOwned ? run.bag : cur?.id;
    if (rid === null || rid === undefined) { backShop(); return; }
    const rel = RELICS[rid];
    const spSpec = rel.refineSpec;
    const sampleN = Array.isArray(spSpec.n) ? spSpec.n[0] : spSpec.n;

    const h = makeText(rel.name, 26, [PALETTE.jade, PALETTE.violet, PALETTE.goldBright][rel.tier], { bold: true });
    h.position.set(mx + 26, my + 16);
    layer.addChild(h);

    const sp = new Sprite(host.textures.relics[rel.id]);
    sp.anchor.set(0.5);
    fitSprite(sp, 98, 98);
    sp.position.set(mx + 88, my + 130);
    layer.addChild(sp);
    if (rel.tier === 2) attachImmortalSheen(layer, sp);

    const g1 = makeText(`${GRADES[rel.tier]}法器 · ${rel.cost} 点（回收 +${sellValue(rel.cost)} 点）`, 17, PALETTE.goldBright, { bold: true });
    g1.position.set(mx + 150, my + 90);
    const d1 = makeText('购入时在「装备」与「炼化入池」中二选一。', 18, PALETTE.textCream);
    d1.position.set(mx + 150, my + 124);
    layer.addChild(g1, d1);

    // 卡片 1：装备为随身法器 + 真实素色/彩色施法演示
    const c1 = new Graphics();
    drawStonePanel(c1, mx + 30, my + 190, mw - 60, 146, { fill: 0x0e1c24, border: 0x41626c, rivets: false });
    layer.addChild(c1);
    const c1h = makeText('✦ 装备为随身法器（每局免费施法 1 次，下局恢复）', 17, 0xffe299, { bold: true });
    c1h.position.set(mx + 48, my + 202);
    const c1p = makeText(`法术：${rel.spell}`, 16, PALETTE.textCream, { wordWrapWidth: mw - 96 });
    c1p.position.set(mx + 48, my + 230);
    layer.addChild(c1h, c1p);
    const demoRow = buildRelicDemoRow(host.textures, rel.id);
    if (demoRow) {
      demoRow.position.set(mx + 48, my + 278);
      layer.addChild(demoRow);
    }

    // 卡片 2：直接炼化入池
    const c2 = new Graphics();
    drawStonePanel(c2, mx + 30, my + 350, mw - 60, 126, { fill: 0x0b2423, border: 0x448a72, rivets: false });
    layer.addChild(c2);
    const c2h = makeText('✦ 直接炼化入池（不占法器位 · 永久加入灵骰）', 17, 0x7cf0be, { bold: true });
    c2h.position.set(mx + 48, my + 362);
    const sampleDie = makeMiniDie(host.textures, '火', sampleN, { size: 50, mark: spSpec.mark });
    sampleDie.position.set(mx + 50, my + 398);
    const c2p = makeText(`${rel.refineDesc}\n灵骰将永久加入试炼骰池，打出计分自动触发灵印加成。`, 15, PALETTE.textCream, { wordWrapWidth: mw - 180 });
    c2p.position.set(mx + 118, my + 396);
    layer.addChild(c2h, sampleDie, c2p);

    if (isOwned) {
      const sBtn = createButton({
        w: 156,
        h: 46,
        label: `出售 +${sellValue(rel.cost)} 点`,
        accent: 0xb87e3b,
        fontSize: 16,
        onClick: () => {
          const r = host.engine.sellRelic();
          host.showToast(r.msg);
          backShop();
        },
      });
      sBtn.position.set(mx + 30, my + mh - 66);
      layer.addChild(sBtn);
    }

    const bBack = createButton({ w: 136, h: 46, label: '返回黑市', fontSize: 16, onClick: backShop });
    bBack.position.set(mx + mw - (cur && !cur.sold ? 496 : 166), my + mh - 66);
    layer.addChild(bBack);

    if (cur && !cur.sold) {
      const oldRef = run.bag !== null ? sellValue(RELICS[run.bag].cost) : 0;
      const eqCost = Math.max(0, rel.cost - oldRef);
      const bEq = createButton({
        w: 168,
        h: 46,
        label: `${run.bag !== null ? '折抵换装' : '装备'} · ${eqCost}点`,
        gold: true,
        disabled: run.bag === rel.id || run.coins < eqCost,
        fontSize: 16,
        onClick: () => {
          const r = host.engine.buyShopCurio(target.offerIndex!, 'equip');
          host.showToast(r.msg);
          if (r.ok) soundEngine.tick(1, true);
          backShop();
        },
      });
      bEq.position.set(mx + mw - 348, my + mh - 66);

      const bRef = createButton({
        w: 160,
        h: 46,
        label: `炼化入池 · ${rel.cost}点`,
        accent: PALETTE.jade,
        disabled: run.coins < rel.cost,
        fontSize: 16,
        onClick: () => {
          host.setShopInspect(null);
          host.setPendingRefineIdx(target.offerIndex!);
          host.setPendingRefineN(sampleN);
          host.setModal('refine_pick');
          host.rebuild();
        },
      });
      bRef.position.set(mx + mw - 172, my + mh - 66);
      layer.addChild(bEq, bRef);
    }
  }
}

function getHandUpgradeLevel(handKey: string, run: ModalHost['engine']['run']): number {
  let lv = 0;
  for (const sc of SCROLLS) {
    if (sc.boost[handKey]) lv += run.levels[sc.id] || 0;
  }
  return lv;
}

function getHandLiveStats(handKey: string, run: ModalHost['engine']['run']): {
  isElem: boolean;
  score: number;
  mult: number;
  level: number;
  text: string;
} {
  const pDef = Object.values(POINT).find((v) => v[0] === handKey);
  const eDef = Object.values(ELEM).find((v) => v[0] === handKey);
  const [bc, bm] = boosted(handKey, run);
  const level = getHandUpgradeLevel(handKey, run);
  if (eDef) {
    const score = eDef[1] + bc;
    const mult = eDef[2] + bm;
    return { isElem: true, score, mult, level, text: `+${score}/+${mult}` };
  }
  const score = (pDef?.[1] ?? 0) + bc;
  const mult = (pDef?.[2] ?? 0) + bm;
  return { isElem: false, score, mult, level, text: `${score}×${mult}` };
}

/** 共享牌型分值与实时倍率表（供黑市「牌型 / 骰池」左标签与对局「牌型规则」共用，带 Lv.X 强化等级标签） */
function renderHandTableContent(
  layer: Container,
  host: ModalHost,
  bodyX: number,
  bodyY: number,
  bodyW: number,
  rowStep = 56,
): void {
  const run = host.engine.run;
  const colW = (bodyW - 34) * 0.5;
  const drawCol = (
    title: string,
    order: string[],
    source: Record<string, readonly [string, number, number]>,
    isElem: boolean,
    colX: number,
  ) => {
    const th = makeText(title, 18.5, PALETTE.goldBright, { bold: true });
    th.position.set(colX, bodyY);
    const sep = new Graphics();
    sep.rect(colX, bodyY + 26, colW, 2.5).fill({ color: PALETTE.ironEdge });
    layer.addChild(th, sep);

    const byName = new Map(Object.values(source).map((v) => [v[0], v]));
    order.forEach((key, idx) => {
      const def = byName.get(key);
      const ex = EXAMPLES[key];
      if (!def || !ex) return;
      const [bc, bm] = boosted(key, run);
      const lv = getHandUpgradeLevel(key, run);
      const y = bodyY + 36 + idx * rowStep;
      const lineG = new Graphics();
      lineG.moveTo(colX, y + rowStep - 4).lineTo(colX + colW, y + rowStep - 4).stroke({ color: 0x2f3f48, width: 1.5 });
      layer.addChild(lineG);

      const nm = makeText(key, 17.5, lv > 0 ? 0xaaf7d4 : PALETTE.textCream, { bold: true });
      nm.position.set(colX + 4, y + 13);
      layer.addChild(nm);

      if (lv > 0) {
        const lvTxt = makeText(`Lv.${lv}`, 12, 0x0b221a, { bold: true });
        const bw = lvTxt.width + 10;
        const bx = colX + 8 + nm.width;
        const bg = new Graphics();
        bg.rect(bx, y + 15, bw, 20).fill({ color: PALETTE.jade });
        lvTxt.position.set(bx + 5, y + 17);
        layer.addChild(bg, lvTxt);
      }

      // 5 颗像素骰面示例：左列素色去色 (`plain`)，右列彩色 (`color`)，未参与暗灰 (`muted`)
      ex.dice.forEach(([el, n], di) => {
        const tone = di >= ex.activeCount ? 'muted' : isElem ? 'color' : 'plain';
        const md = makeMiniDie(host.textures, el, n, { tone, size: 36 });
        md.position.set(colX + 164 + di * 44, y + 7);
        layer.addChild(md);
      });

      const valStr = isElem
        ? `+${def[1] + bc}/+${def[2] + bm}`
        : `${def[1] + bc}×${def[2] + bm}`;
      const val = makeText(valStr, 18.5, bc || bm ? PALETTE.jade : PALETTE.goldBright, { bold: true });
      val.anchor.set(1, 0);
      val.position.set(colX + colW - 6, y + 13);
      layer.addChild(val);
    });
  };

  drawCol('点数牌型（当前基础点×倍率）', POINT_ORDER, POINT, false, bodyX);
  drawCol('五行牌型（当前 +点 / +倍）', ELEM_ORDER, ELEM, true, bodyX + colW + 34);

  const legendY = bodyY + 36 + 5 * rowStep + 14;
  const legendH = Math.max(146, 3 * rowStep - 20);
  const legendBox = new Graphics();
  drawStonePanel(legendBox, bodyX + colW + 34, legendY, colW, legendH, { fill: 0x111a21, border: 0x3b4f5a, rivets: false });
  layer.addChild(legendBox);
  const legend = makeText(
    '左列素色仅看点数，右列彩色看五行，暗灰不参与；绿色 Lv.X 为悟道卷已叠加的实时倍率。\n' +
    '•计分骰将自身点数(1~6)加进左框；灵印【术】+2倍、【玄】+25点+3倍、【仙】×1.5。\n' +
    `•点数成型且五行有效触发复合：+2倍${run.charms.includes(9) ? '（天地共鸣 ×1.5 已生效）' : ''}。\n` +
    `•纯散点 5 颗皆计点；散点遇有效五行只计五行。${run.charms.includes(8) ? '缩地成寸已生效。' : ''}`,
    14.5,
    0xcbdbd5,
    { wordWrapWidth: colW - 28 },
  );
  legend.position.set(bodyX + 14 + colW + 34, legendY + 12);
  layer.addChild(legend);
}

/** 构造每条 BOSS 负面词条的真实像素图文示意（直观传达机制，无需硬啃纯文字） */
function buildBossAffixVisual(
  textures: GameTextures,
  affix: BossAffixDef,
  boxW: number,
  boxH: number,
): Container {
  const c = new Container();
  const bg = new Graphics();
  drawStonePanel(bg, 0, 0, boxW, boxH, { fill: 0x0d151c, border: 0x5c363a, rivets: false });
  c.addChild(bg);

  const cy = boxH * 0.5;
  switch (affix.id) {
    case 'elem_suppress': {
      const el = affix.suppressedEl ?? '火';
      const d1 = makeMiniDie(textures, el, 5, { size: 40 });
      const d2 = makeMiniDie(textures, el, 6, { size: 40 });
      d1.position.set(16, cy - 30);
      d2.position.set(62, cy - 30);
      const slash = new Graphics();
      slash.rect(12, cy - 34, 94, 48).stroke({ color: 0xe65345, width: 2.5 });
      slash.moveTo(14, cy + 12).lineTo(104, cy - 32).stroke({ color: 0xff6b5c, width: 3 });
      const ar = makeText('➔', 20, PALETTE.amber, { bold: true });
      ar.position.set(114, cy - 22);
      const pen = makeText('点 75%\n倍 ×0.5', 15, 0xff8a7a, { bold: true, align: 'center' });
      pen.position.set(144, cy - 28);
      const cap = makeText(`一手含 ≥2 颗「${el}」触发压制`, 12.5, 0xf2b59b, { bold: true });
      cap.anchor.set(0.5, 0);
      cap.position.set(boxW * 0.5, boxH - 24);
      c.addChild(d1, d2, slash, ar, pen, cap);
      break;
    }
    case 'dark_mist': {
      const els: ElementType[] = ['火', '水'];
      for (let i = 0; i < 2; i++) {
        const cx = 38 + i * 50;
        const cy2 = cy - 8;
        const fl = new Sprite(textures.blackFlame.mosaic[i * 4]);
        fl.anchor.set(0.5);
        fl.scale.set(42 / 18);
        fl.position.set(cx, cy2 - 6);
        const sp = new Sprite(textures.diceMosaic[els[i]][i * 3]);
        sp.anchor.set(0.5);
        sp.scale.set(36 / 15);
        sp.position.set(cx, cy2);
        c.addChild(fl, sp);
      }
      const ar = makeText('重摇➔', 13.5, 0x9cf0d4, { bold: true });
      ar.position.set(118, cy - 16);
      const rev = makeMiniDie(textures, '火', 6, { size: 40 });
      rev.position.set(174, cy - 28);
      const cap = makeText('留五行框 · 点数化作跳动马赛克', 12.5, 0xd8b8ff, { bold: true });
      cap.anchor.set(0.5, 0);
      cap.position.set(boxW * 0.5, boxH - 22);
      c.addChild(ar, rev, cap);
      break;
    }
    case 'ink_veil': {
      const ns = [5, 6];
      for (let i = 0; i < 2; i++) {
        const cx = 38 + i * 50;
        const cy2 = cy - 8;
        const fl = new Sprite(textures.blackFlame.ink[i * 4]);
        fl.anchor.set(0.5);
        fl.scale.set(42 / 18);
        fl.position.set(cx, cy2 - 6);
        const sp = new Sprite(textures.diceInk[ns[i]]);
        sp.anchor.set(0.5);
        sp.scale.set(36 / 15);
        sp.position.set(cx, cy2);
        c.addChild(fl, sp);
      }
      const ar = makeText('重摇➔', 13.5, 0x9cf0d4, { bold: true });
      ar.position.set(118, cy - 16);
      const rev = makeMiniDie(textures, '金', 6, { size: 40 });
      rev.position.set(174, cy - 28);
      const cap = makeText('留纯白点数 · 隐去所有五行色彩', 12.5, 0xc9d6e8, { bold: true });
      cap.anchor.set(0.5, 0);
      cap.position.set(boxW * 0.5, boxH - 22);
      c.addChild(ar, rev, cap);
      break;
    }
    case 'heavy_strike': {
      const hg = new Graphics();
      drawHalfHpBars(hg, 20, cy - 26, boxW - 40, 20, 7, 10, 0x42ca9b);
      // 高亮末尾被斩掉的 1.5 格（3 半格）
      const slotW = (boxW - 40 - 16) / 5;
      hg.rect(20 + 3 * (slotW + 4) + slotW * 0.5, cy - 29, slotW * 1.5 + 6, 26).stroke({ color: 0xff5a4f, width: 2.5 });
      const tag = makeText('反击重伤  -1.5 格血！', 16, 0xff8a7a, { bold: true });
      tag.anchor.set(0.5, 0);
      tag.position.set(boxW * 0.5, cy + 4);
      const cap = makeText('速杀或堆道心抗性可减回 1.0 格', 12, 0xc9d6d8);
      cap.anchor.set(0.5, 0);
      cap.position.set(boxW * 0.5, boxH - 22);
      c.addChild(hg, tag, cap);
      break;
    }
    case 'lock_hold': {
      const d1 = makeMiniDie(textures, '金', 4, { size: 40 });
      const d2 = makeMiniDie(textures, '木', 5, { size: 40 });
      const d3 = makeMiniDie(textures, '水', 6, { size: 40, tone: 'muted' });
      d1.position.set(22, cy - 30);
      d2.position.set(76, cy - 30);
      d3.position.set(130, cy - 30);
      const ice = new Graphics();
      ice.rect(126, cy - 34, 48, 48).fill({ color: 0x3ba6d9, alpha: 0.28 });
      ice.rect(126, cy - 34, 48, 48).stroke({ color: 0x7ee0ff, width: 2.5 });
      const lk = new Sprite(textures.bagua.lock);
      lk.anchor.set(0.5);
      lk.scale.set(1.1);
      lk.position.set(150, cy - 10);
      const cap = makeText('每回合可能冰封最右 1 颗存骰', 12.5, 0x9ce6fb, { bold: true });
      cap.anchor.set(0.5, 0);
      cap.position.set(boxW * 0.5, boxH - 24);
      c.addChild(d1, d2, d3, ice, lk, cap);
      break;
    }
    case 'no_repeat': {
      const d1 = makeMiniDie(textures, '金', 4, { tone: 'plain', size: 34 });
      const d2 = makeMiniDie(textures, '木', 4, { tone: 'plain', size: 34 });
      d1.position.set(14, cy - 26);
      d2.position.set(52, cy - 26);
      const ar = makeText('连打➔', 13, PALETTE.amber, { bold: true });
      ar.position.set(92, cy - 16);
      const d3 = makeMiniDie(textures, '水', 6, { tone: 'plain', size: 34 });
      const d4 = makeMiniDie(textures, '火', 6, { tone: 'plain', size: 34 });
      d3.position.set(138, cy - 26);
      d4.position.set(176, cy - 26);
      const stamp = makeText('×0.5', 22, 0xff6b5c, { bold: true, stroke: 0x260808 });
      stamp.anchor.set(0.5);
      stamp.position.set(174, cy - 8);
      const cap = makeText('连续两手同点数牌型 → 伤害减半', 12.5, 0xffb39c, { bold: true });
      cap.anchor.set(0.5, 0);
      cap.position.set(boxW * 0.5, boxH - 24);
      c.addChild(d1, d2, ar, d3, d4, stamp, cap);
      break;
    }
    case 'coin_thief': {
      const c1 = new Sprite(art('coin'));
      fitSprite(c1, 36, 36);
      c1.position.set(16, cy - 30);
      const t1 = makeText('-2', 20, 0xff7c6e, { bold: true });
      t1.position.set(56, cy - 24);
      const ar = makeText('击杀➔', 14, PALETTE.goldBright, { bold: true });
      ar.position.set(92, cy - 20);
      const c2 = new Sprite(art('coin'));
      fitSprite(c2, 36, 36);
      c2.position.set(140, cy - 30);
      const t2 = makeText('×2', 20, PALETTE.jade, { bold: true });
      t2.position.set(182, cy - 24);
      const cap = makeText('反击劫走 2 点 · 击杀双倍吐回！', 12.5, 0xffe29c, { bold: true });
      cap.anchor.set(0.5, 0);
      cap.position.set(boxW * 0.5, boxH - 24);
      c.addChild(c1, t1, ar, c2, t2, cap);
      break;
    }
    case 'seal_charm': {
      [0, 4, 9].forEach((cid, i) => {
        const sp = new Sprite(textures.charms[cid]);
        sp.anchor.set(0.5);
        fitSprite(sp, 34, 62);
        sp.position.set(44 + i * 68, cy - 10);
        if (i === 2) sp.alpha = 0.35;
        c.addChild(sp);
      });
      const xG = new Graphics();
      xG.rect(158, cy - 36, 44, 52).stroke({ color: 0xe65345, width: 2.5 });
      xG.moveTo(162, cy - 32).lineTo(198, cy + 12).stroke({ color: 0xff6b5c, width: 3 });
      xG.moveTo(198, cy - 32).lineTo(162, cy + 12).stroke({ color: 0xff6b5c, width: 3 });
      const cap = makeText('最右侧符箓本回合暂时失效', 12.5, 0xffa69c, { bold: true });
      cap.anchor.set(0.5, 0);
      cap.position.set(boxW * 0.5, boxH - 24);
      c.addChild(xG, cap);
      break;
    }
    case 'heavenly_phase2': {
      const hg = new Graphics();
      hg.rect(20, cy - 26, boxW - 40, 16).fill({ color: 0x202c34 });
      hg.rect(20, cy - 26, (boxW - 40) * 0.5, 16).fill({ color: 0xdc4941 });
      hg.rect(20 + (boxW - 40) * 0.5, cy - 26, (boxW - 40) * 0.25, 16).fill({ color: 0x8f6bff });
      hg.rect(20, cy - 26, boxW - 40, 16).stroke({ color: 0xffe49e, width: 2 });
      const tag = makeText('半血触发 · +25% 护盾 & 黑气', 13.5, 0xd8b8ff, { bold: true });
      tag.anchor.set(0.5, 0);
      tag.position.set(boxW * 0.5, cy);
      const cap = makeText('留足高爆大招争取斩杀线！', 12, 0xc9d6d8);
      cap.anchor.set(0.5, 0);
      cap.position.set(boxW * 0.5, boxH - 22);
      c.addChild(hg, tag, cap);
      break;
    }
  }
  return c;
}

function bossAffixMeta(affix: BossAffixDef): { badge: string; tip: string } {
  const ch = affix.baseChance ? `${affix.baseChance[0]}/${affix.baseChance[1]}` : '';
  switch (affix.id) {
    case 'elem_suppress':
      return {
        badge: `常驻压制 · 克制【${affix.suppressedEl ?? '火'}】行`,
        tip: `尽量凑其他四行牌型，或控制每手最多只放 1 颗「${affix.suppressedEl ?? '火'}」骰即可完全避开压制。`,
      };
    case 'dark_mist':
      return {
        badge: `每回合触发 · 单颗概率 ${ch}`,
        tip: '保留彩色五行框！可按五行凑五同/五行齐全，或点「重摇」洗去黑焰马赛克；直接打出会在结算瞬间揭晓点数。',
      };
    case 'ink_veil':
      return {
        badge: `每回合触发 · 单颗概率 ${ch}`,
        tip: '保留清晰白点数！可稳打顺子/三带二等点数牌型，或点「重摇」洗去黑焰；直接打出会在结算瞬间揭晓五行。',
      };
    case 'heavy_strike':
      return {
        badge: `反击触发 · 概率 ${ch}`,
        tip: '优先在前几手倾泻高倍大招快速斩杀；携带「清心铃」等道心抗性可把重伤减回 1.0 格。',
      };
    case 'lock_hold':
      return {
        badge: `每回合触发 · 概率 ${ch}`,
        tip: '未选新骰会按序排入存骰，尽量把关键高点骰留在左侧前 2 槽，避免核心骰落在最右侧。',
      };
    case 'no_repeat':
      return {
        badge: '常驻生效 · 不可连同点数牌型',
        tip: '交替打出不同点数牌型（例如「顺子」与「两对/三同点」轮换），纯「散点」不受连打限制。',
      };
    case 'coin_thief':
      return {
        badge: `反击触发 · 概率 ${ch}`,
        tip: '不用心疼被偷走的购买点！只要本局成功击杀妖王，所有被劫走的购买点会双倍吐还！',
      };
    case 'seal_charm':
      return {
        badge: `每回合触发 · 概率 ${ch}`,
        tip: '最右侧的符箓最易被封，遇到封符回合可优先凑不依赖该符的稳健牌型过渡。',
      };
    case 'heavenly_phase2':
      return {
        badge: '血量首次 ≤50% 触发',
        tip: '终极鬼王半血会套 25% 护盾并缠绕黑气，建议先压血接近半血，再蓄一手高倍大招直接灌伤！',
      };
  }
}

/** 妖王进场 / 血条左侧「！」按钮重看：图文详解本局 BOSS 特殊技能与负面 Debuff */
function buildBossBriefModal(layer: Container, host: ModalHost): void {
  const st = host.engine.currentStage();
  const b = host.engine.battle;
  const diff = getDifficulty(host.engine.run.realm);
  const affixes = st.affixes;
  const count = Math.max(1, affixes.length);

  const mw = 1040;
  const cardH = count === 1 ? 168 : count === 2 ? 140 : 128;
  const cardGap = 12;
  const mh = Math.min(744, 294 + count * cardH + (count - 1) * cardGap);
  const mx = (STAGE_W - mw) * 0.5;
  const my = (STAGE_H - mh) * 0.5;

  const box = new Graphics();
  drawStonePanel(box, mx, my, mw, mh, { fill: 0x151820, border: PALETTE.crimson });
  stoneHeader(box, mx, my, mw, 58, true);
  box.moveTo(mx, my + 60).lineTo(mx + mw, my + 60).stroke({ color: 0x8f3932, width: 2 });
  box.eventMode = 'static';
  layer.addChild(box);

  const head = makeText(
    `⚠  第 ${st.stageNum} 关 · ${st.finalBoss ? '终极鬼王降临' : '镇境妖王现身'}`,
    24,
    0xffc785,
    { bold: true },
  );
  head.position.set(mx + 24, my + 15);
  const closeBtn = createButton({
    w: 84,
    h: 36,
    label: '关闭',
    fontSize: 15,
    onClick: () => { closeOverlay(host); },
  });
  closeBtn.position.set(mx + mw - 104, my + 11);
  layer.addChild(head, closeBtn);

  // 顶部妖王立绘档案条
  const profY = my + 74;
  const profH = 112;
  const profG = new Graphics();
  drawStonePanel(profG, mx + 26, profY, mw - 52, profH, { fill: 0x1a151d, border: 0x6b3a3a, rivets: false });
  drawStonePanel(profG, mx + 38, profY + 8, 112, 96, { fill: 0x100c12, border: 0x8f4c44, rivets: false });
  layer.addChild(profG);

  const foeTex = host.textures.foes[st.foeId];
  if (foeTex) {
    const foeSp = new Sprite(foeTex);
    foeSp.anchor.set(0.5);
    const fit = Math.min(92 / Math.max(1, foeTex.width), 82 / Math.max(1, foeTex.height));
    foeSp.scale.set(fit);
    foeSp.position.set(mx + 94, profY + 56);
    layer.addChild(foeSp);
  }

  const nm = makeText(`${st.name} · ${st.finalBoss ? '终极鬼王' : '阶段 BOSS'}`, 24, 0xffb370, { bold: true });
  nm.position.set(mx + 168, profY + 12);
  const meta1 = makeText(
    `${st.sceneName}（${diff.name}）   ·   血量 ${b.enemyHP} / ${b.enemyMaxHP}   ·   专属反击【${st.move}】`,
    15.5,
    PALETTE.goldBright,
    { bold: true },
  );
  meta1.position.set(mx + 168, profY + 48);
  const meta2 = makeText('本局妖王自带以下特殊能力 / 负面效果，请先看清再布局出骰：', 15, 0xcad6d8);
  meta2.position.set(mx + 168, profY + 78);
  layer.addChild(nm, meta1, meta2);

  // 每条词条的图文卡片
  const listY = profY + profH + 16;
  affixes.forEach((af, idx) => {
    const cy = listY + idx * (cardH + cardGap);
    const cg = new Graphics();
    drawStonePanel(cg, mx + 26, cy, mw - 52, cardH, { fill: 0x141c24, border: 0x6b4744, rivets: false });
    layer.addChild(cg);

    const visW = 236;
    const visH = cardH - 20;
    const vis = buildBossAffixVisual(host.textures, af, visW, visH);
    vis.position.set(mx + 38, cy + 10);
    layer.addChild(vis);

    const info = bossAffixMeta(af);
    const tx = mx + 38 + visW + 20;
    const tw = mw - 78 - visW - 24;

    const aTitle = makeText(`【${af.name}】`, 20, 0xffcf7a, { bold: true });
    aTitle.position.set(tx, cy + 14);
    const bTxt = makeText(info.badge, 13, 0xffd7c2, { bold: true });
    const bW = bTxt.width + 18;
    const bG = new Graphics();
    bG.rect(tx + aTitle.width + 10, cy + 14, bW, 24).fill({ color: 0x3b181b });
    bG.rect(tx + aTitle.width + 10, cy + 14, bW, 24).stroke({ color: 0xb54b43, width: 1.5 });
    bTxt.position.set(tx + aTitle.width + 19, cy + 18);
    layer.addChild(aTitle, bG, bTxt);

    const eff = makeText(`效果：${af.desc}`, count >= 3 ? 14.5 : 15.5, PALETTE.textCream, { wordWrapWidth: tw });
    eff.position.set(tx, cy + 44);
    const tip = makeText(`应对：${info.tip}`, count >= 3 ? 14 : 14.5, 0x7ef0be, { wordWrapWidth: tw });
    tip.position.set(tx, eff.y + eff.height + (count >= 3 ? 6 : 10));
    layer.addChild(eff, tip);
  });

  // 底部提示 + 确认按钮
  const hint = makeText('提示：收起后可随时点击 BOSS 血条左侧发光的「！」按钮再次打开查看', 14.5, 0xa8c2c6);
  hint.position.set(mx + 28, my + mh - 50);
  const okBtn = createButton({
    w: 184,
    h: 46,
    label: b.used === 0 && b.phase === 'seed' ? '迎战妖王 ▸' : '知道了',
    gold: true,
    fontSize: 18,
    onClick: () => {
      soundEngine.tick(3, true);
      closeOverlay(host);
    },
  });
  okBtn.position.set(mx + mw - 210, my + mh - 62);
  layer.addChild(hint, okBtn);
}

/** 黑市合并二级菜单：左侧「牌型规则与当前倍率」 / 右侧「当前试炼骰池」双标签切换 */
function buildShopPoolModal(layer: Container, host: ModalHost): void {
  const run = host.engine.run;
  const pool = runPool(run);
  const activeTab = host.shopRefTab;
  const mw = 1260;
  const mh = 720;
  const mx = (STAGE_W - mw) * 0.5;
  const my = (STAGE_H - mh) * 0.5;

  const box = new Graphics();
  drawStonePanel(box, mx, my, mw, mh, { fill: PALETTE.ironBg, border: PALETTE.ironEdgeHi });
  stoneHeader(box, mx, my, mw, 58);
  box.moveTo(mx, my + 60).lineTo(mx + mw, my + 60).stroke({ color: PALETTE.ironEdge, width: 2 });
  box.eventMode = 'static';
  layer.addChild(box);

  const head = makeText(
    activeTab === 'hands'
      ? '黑市参考 · 牌型规则与当前实时倍率'
      : `黑市参考 · 当前试炼骰池（共 ${pool.length} 颗 · 基础 30 ＋ ${run.extraDice.length} 颗灵骰）`,
    22,
    PALETTE.goldBright,
    { bold: true },
  );
  head.position.set(mx + 24, my + 16);
  const topClose = createButton({
    w: 112,
    h: 36,
    label: '返回黑市',
    fontSize: 15,
    onClick: () => { host.setModal('shop'); host.rebuild(); },
  });
  topClose.position.set(mx + mw - 134, my + 11);
  layer.addChild(head, topClose);

  // 左右两大标签按钮（牌型倍率 vs 试炼骰池）
  const tabGap = 16;
  const tabW = (mw - 52 - tabGap) * 0.5;
  const tabHands = createButton({
    w: tabW,
    h: 42,
    label: '牌型规则 · 当前实时倍率',
    gold: activeTab === 'hands',
    fontSize: 17,
    onClick: () => {
      soundEngine.tick(1);
      host.setShopRefTab('hands');
      host.rebuild();
    },
  });
  tabHands.position.set(mx + 26, my + 72);

  const tabPool = createButton({
    w: tabW,
    h: 42,
    label: `当前试炼骰池（${pool.length} 颗${run.extraDice.length ? ` · +${run.extraDice.length}灵` : ''}）`,
    gold: activeTab === 'pool',
    fontSize: 17,
    onClick: () => {
      soundEngine.tick(1);
      host.setShopRefTab('pool');
      host.rebuild();
    },
  });
  tabPool.position.set(mx + 26 + tabW + tabGap, my + 72);
  layer.addChild(tabHands, tabPool);

  const bodyY = my + 128;
  const bodyW = mw - 52;

  if (activeTab === 'hands') {
    renderHandTableContent(layer, host, mx + 26, bodyY, bodyW, 56);
  } else {
    // 上区：已新加灵骰
    const s1 = makeText(`✦ 已炼入灵骰（${run.extraDice.length} 颗）`, 18, 0xf2c979, { bold: true });
    s1.position.set(mx + 26, bodyY);
    layer.addChild(s1);

    if (run.extraDice.length === 0) {
      const empty = makeText('暂未炼化新灵骰 · 可在黑市炼化法器，向骰池永久加入带【术 / 玄 / 仙】灵印的专属灵骰。', 15, 0x9ab6b4);
      empty.position.set(mx + 26, bodyY + 34);
      layer.addChild(empty);
    } else {
      run.extraDice.slice(0, 6).forEach((d, i) => {
        const cx = mx + 26 + i * 200;
        const cy = bodyY + 30;
        const cg = new Graphics();
        drawStonePanel(cg, cx, cy, 190, 56, { fill: 0x10242d, border: d.mark === '仙' ? 0xf0b84c : d.mark === '玄' ? 0x53c496 : 0x6b5696, rivets: false });
        layer.addChild(cg);
        const md = makeMiniDie(host.textures, d.el, d.n, { size: 36, mark: d.mark });
        md.position.set(cx + 10, cy + 9);
        const t1 = makeText(`${d.el}${d.n}【${d.mark}】`, 15, PALETTE.goldBright, { bold: true });
        t1.position.set(cx + 56, cy + 8);
        const desc = d.mark === '仙' ? '独立 ×1.5' : d.mark === '玄' ? '+25点 +3倍' : '+2倍';
        const t2 = makeText(desc, 12.5, 0xcde4dc);
        t2.position.set(cx + 56, cy + 30);
        layer.addChild(md, t1, t2);
      });
    }

    // 下区：按五行分 5 行展示全部骰池
    const s2 = makeText('✦ 完整试炼骰池分布', 18, 0xf2c979, { bold: true });
    s2.position.set(mx + 26, bodyY + 102);
    layer.addChild(s2);

    ELEMENTS.forEach((el, rIdx) => {
      const ry = bodyY + 134 + rIdx * 74;
      const list = pool.filter((d) => d.el === el).sort((a, b) => a.n - b.n || (a.mark ? 1 : 0) - (b.mark ? 1 : 0));
      const extraCnt = list.filter((d) => d.mark).length;
      const rg = new Graphics();
      drawStonePanel(rg, mx + 26, ry, bodyW, 64, { fill: 0x0f1a22, border: 0x354d58, rivets: false });
      rg.rect(mx + 34, ry + 8, 98, 48).fill({ color: 0x142630 });
      rg.rect(mx + 34, ry + 8, 98, 48).stroke({ color: ELEM_COLORS[el].deep, width: 2 });
      layer.addChild(rg);

      const et = makeText(el, 20, ELEM_COLORS[el].gem, { bold: true });
      et.anchor.set(0.5, 0);
      et.position.set(mx + 83, ry + 11);
      const ec = makeText(`${list.length} 颗${extraCnt ? ` (+${extraCnt})` : ''}`, 12.5, 0x9bc4bc);
      ec.anchor.set(0.5, 0);
      ec.position.set(mx + 83, ry + 36);
      layer.addChild(et, ec);

      const stepX = Math.min(46, Math.floor(1020 / Math.max(1, list.length)));
      list.forEach((d, di) => {
        const md = makeMiniDie(host.textures, d.el, d.n, { size: stepX < 40 ? 32 : 36, mark: d.mark });
        md.position.set(mx + 148 + di * stepX, ry + 13);
        layer.addChild(md);
      });
    });
  }

  const backBtn = createButton({
    w: 168,
    h: 44,
    label: '返回黑市',
    gold: true,
    fontSize: 17,
    onClick: () => { host.setModal('shop'); host.rebuild(); },
  });
  backBtn.position.set(STAGE_W * 0.5 - 84, my + mh - 56);
  layer.addChild(backBtn);
}

/** 1:1 复刻 v14.2 四标签页《对局信息 / 牌型分值 / 行囊与灵骰 / 玩法说明》（含真正去色素色点数骰！） */
function buildDetailsTabbedModal(layer: Container, host: ModalHost, activeTab: DetailsTab): void {
  const run = host.engine.run;
  const st = host.engine.currentStage();
  const mw = 1260;
  const mh = 720;
  const mx = (STAGE_W - mw) * 0.5;
  const my = (STAGE_H - mh) * 0.5;

  const box = new Graphics();
  drawStonePanel(box, mx, my, mw, mh, { fill: PALETTE.ironBg, border: PALETTE.ironEdgeHi });
  stoneHeader(box, mx, my, mw, 60);
  box.moveTo(mx, my + 62).lineTo(mx + mw, my + 62).stroke({ color: PALETTE.ironEdge, width: 2 });
  box.eventMode = 'static';
  layer.addChild(box);

  const head = makeText(`对局信息 · 第 ${st.stageNum} 局 · ${st.sceneName}`, 24, PALETTE.goldBright, { bold: true });
  head.position.set(mx + 24, my + 16);
  const closeBtn = createButton({
    w: 84,
    h: 38,
    label: '关闭',
    fontSize: 15,
    onClick: () => { closeOverlay(host); },
  });
  closeBtn.position.set(mx + mw - 104, my + 11);
  layer.addChild(head, closeBtn);

  // 顶部 4 个 Tab 切换条
  const tabs: Array<[DetailsTab, string]> = [
    ['log', '骰子记录'],
    ['table', '牌型分值'],
    ['items', '行囊与灵骰'],
    ['rules', '玩法说明'],
  ];
  const tabGap = 12;
  const tabW = (mw - 52 - tabGap * 3) / 4;
  tabs.forEach(([key, label], i) => {
    const b = createButton({
      w: tabW,
      h: 42,
      label,
      gold: key === activeTab,
      fontSize: 17,
      onClick: () => {
        soundEngine.tick(1);
        host.setDetailsTab(key);
        host.setModal('details');
        host.rebuild();
      },
    });
    b.position.set(mx + 26 + i * (tabW + tabGap), my + 74);
    layer.addChild(b);
  });

  const bodyY = my + 132;
  const bodyW = mw - 52;

  if (activeTab === 'table') {
    renderHandTableContent(layer, host, mx + 26, bodyY, bodyW, 60);
  } else if (activeTab === 'log') {
    const ch = getCharacter(run.characterId);
    const diff = getDifficulty(run.realm);
    const coinRow = makeText(
      `当前购买点 ${run.coins}   ·   ${ch.name}（${diff.name}）   ·   历史单手最高 ${run.bestHit}`,
      17,
      PALETTE.goldBright,
      { bold: true },
    );
    coinRow.position.set(mx + 26, bodyY);
    layer.addChild(coinRow);

    const hist = host.engine.handHistory;
    if (hist.length === 0) {
      const empty = makeText('本局尚未出手。摇骰并凑满 5 颗出骰后，每次出手的详细点数、倍率、符箓与留存骰都会记录在此。', 17, PALETTE.textMuted);
      empty.position.set(mx + 26, bodyY + 46);
      layer.addChild(empty);
    } else {
      hist.slice(-5).reverse().forEach((h, idx) => {
        const y = bodyY + 40 + idx * 102;
        const g = new Graphics();
        drawStonePanel(g, mx + 26, y, bodyW, 92, { fill: 0x111a22, border: 0x384b56, rivets: false });
        layer.addChild(g);
        const turnNo = hist.length - idx;
        const t1 = makeText(
          `第 ${turnNo} 次出手   ${h.score.total} 伤害（${h.score.chips} 点 × ${fmtMult(h.score.mult)} 倍）   ·   ${h.score.pName}${h.score.eName ? ` ＋ ${h.score.eName}` : ''}`,
          17,
          PALETTE.goldBright,
          { bold: true },
        );
        t1.position.set(mx + 42, y + 10);
        const diceStr = h.dice.map((d) => `${d.el}${d.n}`).join(' ');
        const keepStr = h.nextKeep.map((d) => `${d.el}${d.n}`).join(' ');
        const t2 = makeText(
          `已提交：${diceStr}     |     留存骰：${keepStr || '无'}     |     敌方余血 ${h.enemyHP}   道士余血 ${fmtHp(h.hpHalf)}`,
          14.5,
          PALETTE.textCream,
        );
        t2.position.set(mx + 42, y + 40);
        const effStr = h.score.effects.map((e) => `${e.name || CHARMS[e.id]?.name || ''} ${e.label}`).join(' · ');
        const t3 = makeText(effStr ? `触发符箓/效果：${effStr}` : '未触发额外符箓加成', 13.5, PALETTE.textMuted);
        t3.position.set(mx + 42, y + 64);
        layer.addChild(t1, t2, t3);
      });
    }
  } else if (activeTab === 'items') {
    const colW = (bodyW - 28) * 0.5;
    // 左：已装符箓 + 随身法器
    const h1 = makeText(`已装符箓（${run.charms.length} / 3）`, 19, PALETTE.goldBright, { bold: true });
    h1.position.set(mx + 26, bodyY);
    layer.addChild(h1);
    if (run.charms.length === 0) {
      const e1 = makeText('暂未装备符箓。', 15, PALETTE.textMuted);
      e1.position.set(mx + 26, bodyY + 34);
      layer.addChild(e1);
    } else {
      run.charms.forEach((cid, i) => {
        const def = CHARMS[cid];
        const y = bodyY + 34 + i * 94;
        const g = new Graphics();
        drawStonePanel(g, mx + 26, y, colW, 84, { fill: 0x111b22, border: 0x425864, rivets: false });
        layer.addChild(g);
        const sp = new Sprite(host.textures.charms[cid]);
        sp.anchor.set(0.5); fitSprite(sp, 40, 72); sp.position.set(mx + 58, y + 42);
        const nm = makeText(`${def.name}（可售 +${sellValue(def.cost)} 点）`, 17, PALETTE.goldBright, { bold: true });
        nm.position.set(mx + 92, y + 12);
        const ds = makeText(def.desc, 14, PALETTE.textCream, { wordWrapWidth: colW - 84 });
        ds.position.set(mx + 92, y + 38);
        layer.addChild(sp, nm, ds);
      });
    }

    const ry = bodyY + 332;
    const h2 = makeText('随身法器与试炼骰池', 19, PALETTE.goldBright, { bold: true });
    h2.position.set(mx + 26, ry);
    layer.addChild(h2);
    const rel = run.bag !== null ? RELICS[run.bag] : null;
    const rg = new Graphics();
    drawStonePanel(rg, mx + 26, ry + 34, colW, 118, { fill: 0x111b22, border: 0x425864, rivets: false });
    layer.addChild(rg);
    if (rel) {
      const rsp = new Sprite(host.textures.relics[rel.id]);
      rsp.anchor.set(0.5); fitSprite(rsp, 64, 64); rsp.position.set(mx + 64, ry + 84);
      const r1 = makeText(`${rel.name}（${GRADES[rel.tier]} · 可售 +${sellValue(rel.cost)} 点）`, 17, PALETTE.goldBright, { bold: true });
      r1.position.set(mx + 104, ry + 48);
      const r2 = makeText(`每局免费施法 1 次：${rel.spell}`, 14.5, PALETTE.textCream, { wordWrapWidth: colW - 96 });
      r2.position.set(mx + 104, ry + 78);
      layer.addChild(rsp, r1, r2);
    } else {
      const r0 = makeText('随身法器空置 · 每 3 局可在黑市装备法器或炼化永久灵骰。', 15, PALETTE.textMuted, { wordWrapWidth: colW - 36 });
      r0.position.set(mx + 44, ry + 64);
      layer.addChild(r0);
    }
    const poolInfo = makeText(`当前骰池共 ${runPool(run).length} 颗（基础 30 颗 ＋ 已炼入 ${run.extraDice.length} 颗灵骰，黑市可查看分布明细）。`, 14.5, 0x9bc4bc, { wordWrapWidth: colW });
    poolInfo.position.set(mx + 26, ry + 166);
    layer.addChild(poolInfo);

    // 右：6 卷悟道卷永久强化状态
    const rx = mx + 26 + colW + 28;
    const h3 = makeText('悟道卷强化（永久牌型升级）', 19, PALETTE.goldBright, { bold: true });
    h3.position.set(rx, bodyY);
    layer.addChild(h3);
    SCROLLS.forEach((sc, i) => {
      const y = bodyY + 34 + i * 82;
      const lv = run.levels[sc.id] || 0;
      const g = new Graphics();
      drawStonePanel(g, rx, y, colW, 72, { fill: 0x111b22, border: lv > 0 ? PALETTE.jade : 0x3b4f5a, rivets: false });
      layer.addChild(g);
      const ssp = new Sprite(host.textures.scrolls[sc.id]);
      ssp.anchor.set(0.5); fitSprite(ssp, 60, 52); ssp.position.set(rx + 38, y + 36);
      const sn = makeText(lv > 0 ? `${sc.name}  Lv.${lv}` : `${sc.name}  未强化`, 17, lv > 0 ? PALETTE.jade : PALETTE.goldBright, { bold: true });
      sn.position.set(rx + 72, y + 12);
      const sd = makeText(sc.summary, 14, PALETTE.textCream, { wordWrapWidth: colW - 90 });
      sd.position.set(rx + 72, y + 38);
      layer.addChild(ssp, sn, sd);
    });
  } else {
    // 玩法说明 + 快捷打开 4 页图文教程
    const rulesText =
      '【问道主线与无尽试炼】\n' +
      '全程八重秘境（忘川渡口、百鬼夜市、悬棺绝壁、无面神庙、红月荒村、倒悬天宫、星陨剑墟、幽冥鬼殿），共 40 关，每 6 关设阶段鬼王，第 40 关迎战终极鬼王。破 40 关后可保留全部构筑踏入无尽试炼（60 关起指数级天劫壁垒）。\n\n' +
      '【八选五与双焰计分（基础点 × 总倍率）】\n' +
      '先投 3 颗存骰再摇 5 颗新骰，从 8 颗里点选或拖拽 5 颗自动出手；未选的 3 颗自动留作下轮存骰。点数牌型与五行牌型同时生效，两者皆成触发复合 +2 倍率。计分骰把自身实际点数(1~6)加进左框；灵印【术】+2倍、【玄】+25点+3倍、【仙】独立 ×1.5。\n\n' +
      '【购买点与山门黑市】\n' +
      '摇出三同 +2、四同 +4、五同 +8、五行齐全 +4，触发时骰子亮金边并飞入购买点（玄符道还可额外多拿购买点！）。每 3 局开启双栏黑市，旧符与法器随时 50% 半价出售或折抵替换；点击黑市任意卡片可看大字详情与骰面演示。\n\n' +
      '【七档道法威力与三档时停】\n' +
      '400 以下飞剑，400 起御剑阵，750 起焚天诀，1200 起紫霄雷剑，1800 起太虚止时（时停 ①），2800 起九天剑域（时停 ②），4500 起万剑归墟（终极时停 ③）。';
    const body = makeText(rulesText, 16.5, PALETTE.textCream, { wordWrapWidth: bodyW - 20 });
    body.position.set(mx + 26, bodyY + 6);
    layer.addChild(body);

    const tutBtn = createButton({
      w: 240,
      h: 48,
      label: '打开 4 页图文新手教程 →',
      gold: true,
      fontSize: 17,
      onClick: () => {
        soundEngine.tick(2, true);
        host.setTutorialStep(0);
        host.setModal('tutorial');
        host.rebuild();
      },
    });
    tutBtn.position.set(STAGE_W * 0.5 - 120, my + mh - 74);
    layer.addChild(tutBtn);
  }
}

type TutorialModalHost = Pick<ModalHost, 'textures' | 'tutorialStep' | 'setTutorialStep' | 'onTutorialDone' | 'rebuild'>;

/** 1:1 复刻 v14.2 4 页图文《新手问道指南》（含真实像素骰、素色点数示例、符箓/法器图标与血条节点） */
export function renderTutorialOverlay(
  layer: Container,
  opts: {
    textures: GameTextures;
    step: number;
    setStep: (s: number) => void;
    onDone: () => void;
  },
): void {
  buildTutorialModal(layer, {
    textures: opts.textures,
    tutorialStep: opts.step,
    setTutorialStep: opts.setStep,
    onTutorialDone: opts.onDone,
    rebuild: () => {},
  });
}

function buildTutorialModal(layer: Container, host: TutorialModalHost): void {
  const step = Math.max(0, Math.min(3, host.tutorialStep));
  const mw = 1180;
  const mh = 660;
  const mx = (STAGE_W - mw) * 0.5;
  const my = (STAGE_H - mh) * 0.5;

  const box = new Graphics();
  drawStonePanel(box, mx, my, mw, mh, { fill: PALETTE.ironBg, border: PALETTE.ironEdgeHi });
  stoneHeader(box, mx, my, mw, 62);
  box.moveTo(mx, my + 64).lineTo(mx + mw, my + 64).stroke({ color: PALETTE.ironEdge, width: 2 });
  box.eventMode = 'static';
  layer.addChild(box);

  const head = makeText(`新手问道指南 · ${step + 1} / 4`, 26, PALETTE.goldBright, { bold: true });
  head.position.set(mx + 28, my + 16);
  layer.addChild(head);

  const titles = [
    '① 摇骰凑牌 · 八选五出手',
    '② 点数 × 倍率 · 双牌型叠爆',
    '③ 符箓、黑市与灵骰构筑',
    '④ 五回合驱邪 · 八重秘境问道',
  ];
  const pointsList = [
    [
      '•开局先点盘中金钮「投骰」掷出 3 颗存骰，再点一次摇出 5 颗新骰；存骰与新骰可自由点选或拖拽凑满 5 颗出手。',
      '•手气不佳时可点盘中「重摇」免费刷新未选新骰，或花 2 购买点点击「全部重洗」重投整盘。',
    ],
    [
      '•最终伤害 = 基础点数 × 总倍率；左列素色看点数牌型，右列彩色看五行牌型，两者同时成型触发「复合倍率加成」！',
      '•单次摇出三同、四同、五同或五行齐全时，骰子会亮金边并直接飘飞奖励购买点。',
    ],
    [
      '•开局免费三选一获赠符箓；每 3 局开启全屏双栏黑市，旧符与法器随时支持 50% 半价出售或折抵换新。',
      '•点击黑市任意卡片可查看大字详情与真实像素骰面演示；残血时记得在左侧栏购买「回春丹」回复血量。',
    ],
    [
      '•每局最多出手 5 次，未击杀敌方会遭专属妖术反击；过关自动回血并获得购买点，余血越多奖励越丰厚。',
      '•随时可点左下角「牌型规则」查分值表，或在右上角设置 ⚙ 中随时重温本图文指南。',
    ],
  ];

  const subHead = makeText(titles[step], 26, 0xf5d88e, { bold: true });
  subHead.anchor.set(0.5, 0);
  subHead.position.set(STAGE_W * 0.5, my + 86);
  layer.addChild(subHead);

  // 中央可视化图文展示区
  const visY = my + 138;
  const visH = 248;
  const innerX = mx + 44;
  const innerW = mw - 88;

  const drawTutBox = (bx: number, bw: number, badge: string, caption: string): Container => {
    const c = new Container();
    c.position.set(bx, visY);
    const g = new Graphics();
    drawStonePanel(g, 0, 0, bw, visH, { fill: 0x121b22, border: 0x596c75 });
    c.addChild(g);
    const bTxt = makeText(badge, 15, PALETTE.goldBright, { bold: true });
    bTxt.anchor.set(0.5, 0);
    bTxt.position.set(bw * 0.5, 18);
    const cap = makeText(caption, 15, 0xbfd0d4, { align: 'center', wordWrapWidth: bw - 28 });
    cap.anchor.set(0.5, 0);
    cap.position.set(bw * 0.5, visH - 64);
    c.addChild(bTxt, cap);
    layer.addChild(c);
    return c;
  };

  if (step === 0) {
    const gap3 = 44;
    const bw = (innerW - gap3 * 2) / 3;
    const b1 = drawTutBox(innerX, bw, '步骤 1', '先投 3 颗存骰\n再摇 5 颗新骰');
    const med = new Sprite(art('medal'));
    med.anchor.set(0.5); fitSprite(med, 88, 88); med.position.set(bw * 0.5, 114);
    const ml = makeText('投骰', 20, 0x2b1707, { bold: true });
    ml.anchor.set(0.5); ml.position.set(bw * 0.5, 114);
    b1.addChild(med, ml);

    const a1 = makeText('→', 30, PALETTE.goldBright, { bold: true });
    a1.anchor.set(0.5);
    a1.position.set(innerX + bw + gap3 * 0.5, visY + visH * 0.5);
    layer.addChild(a1);

    const b2 = drawTutBox(innerX + bw + gap3, bw, '步骤 2（素色看点数）', '从 8 颗里点选 5 颗\n凑牌自动出手');
    // 素色三带二演示（真正去色 plainDie！）
    ([['金', 6], ['木', 6], ['土', 6], ['火', 5], ['水', 5]] as Array<[ElementType, number]>).forEach(([el, n], i) => {
      const md = makeMiniDie(host.textures, el, n, { tone: 'plain', size: 44 });
      md.position.set(bw * 0.5 - 122 + i * 50, 92);
      b2.addChild(md);
    });

    const a2 = makeText('→', 30, PALETTE.goldBright, { bold: true });
    a2.anchor.set(0.5);
    a2.position.set(innerX + bw * 2 + gap3 * 1.5, visY + visH * 0.5);
    layer.addChild(a2);

    const b3 = drawTutBox(innerX + (bw + gap3) * 2, bw, '留存机制', '未选的 3 颗自动飞回\n留作下轮存骰');
    ([['木', 4], ['水', 3], ['土', 2]] as Array<[ElementType, number]>).forEach(([el, n], i) => {
      const md = makeMiniDie(host.textures, el, n, { tone: 'color', size: 46 });
      md.position.set(bw * 0.5 - 76 + i * 54, 92);
      b3.addChild(md);
    });
  } else if (step === 1) {
    const gap2 = 48;
    const bw = (innerW - gap2) * 0.5;
    const b1 = drawTutBox(innerX, bw, '点数 + 五行双成型', '顺子（2-3-4-5-6）+ 五同火属性 + 复合加倍');
    ([2, 3, 4, 5, 6]).forEach((n, i) => {
      const md = makeMiniDie(host.textures, '火', n, { tone: 'color', size: 54 });
      md.position.set(bw * 0.5 - 154 + i * 64, 88);
      b1.addChild(md);
    });

    const ar = makeText('→', 32, PALETTE.goldBright, { bold: true });
    ar.anchor.set(0.5);
    ar.position.set(innerX + bw + gap2 * 0.5, visY + visH * 0.5);
    layer.addChild(ar);

    const b2 = drawTutBox(innerX + bw + gap2, bw, '直燃双焰合击', '分越高火焰越旺 · 1800 起触发三档时停大招');
    const cSp = new Sprite(getChunkyTexture('156', { scale: 4, outline: '#2e1905', top: '#fff6cf', mid: '#f2c65e', bot: '#c4852b' }));
    cSp.anchor.set(1, 0.5); cSp.position.set(bw * 0.5 - 24, 92);
    const xSp = new Sprite(getChunkyTexture('X', { scale: 3, outline: '#290d0c', top: '#f0c880', mid: '#c76246', bot: '#852924' }));
    xSp.anchor.set(0.5); xSp.position.set(bw * 0.5, 92);
    const mSp = new Sprite(getChunkyTexture('15', { scale: 4, outline: '#330a0a', top: '#ffe4d4', mid: '#e66855', bot: '#b0332e' }));
    mSp.anchor.set(0, 0.5); mSp.position.set(bw * 0.5 + 24, 92);
    const eq = makeText('= 2,340   ◆ 太虚止时 [时停 ①] ◆', 20, 0x7ef4ff, { bold: true });
    eq.anchor.set(0.5); eq.position.set(bw * 0.5, 146);
    b2.addChild(cSp, xSp, mSp, eq);
  } else if (step === 2) {
    const bw = (innerW - 32) / 3;
    const b1 = drawTutBox(innerX, bw, '符箓（最多 3 张）', '叠加基础点、倍率\n或独立 ×1.5 / ×2 乘算');
    [0, 9, 15].forEach((cid, i) => {
      const sp = new Sprite(host.textures.charms[cid]);
      sp.anchor.set(0.5); fitSprite(sp, 58, 102); sp.position.set(bw * 0.5 - 76 + i * 76, 114);
      b1.addChild(sp);
    });

    const b2 = drawTutBox(innerX + bw + 16, bw, '悟道卷', '即买即永久升级牌型\n不占用任何槽位');
    [0, 3].forEach((sid, i) => {
      const sp = new Sprite(host.textures.scrolls[sid]);
      sp.anchor.set(0.5); fitSprite(sp, 86, 74); sp.position.set(bw * 0.5 - 48 + i * 96, 114);
      b2.addChild(sp);
    });

    const b3 = drawTutBox(innerX + (bw + 16) * 2, bw, '法器二选一', '装备每局免费施法 1 次\n或炼化为永久灵骰入池');
    const gem = new Sprite(host.textures.relics[1]);
    gem.anchor.set(0.5); fitSprite(gem, 76, 76); gem.position.set(bw * 0.5 - 64, 114);
    const ar = makeText('→', 26, PALETTE.goldBright, { bold: true });
    ar.anchor.set(0.5); ar.position.set(bw * 0.5, 114);
    const sd = makeMiniDie(host.textures, '金', 6, { size: 54, mark: '仙' });
    sd.position.set(bw * 0.5 + 34, 86);
    b3.addChild(gem, ar, sd);
  } else {
    const gap2 = 48;
    const bw = (innerW - gap2) * 0.5;
    const b1 = drawTutBox(innerX, bw, '道士血量 = 出手次数', '每局最多出手 5 次\n未击杀敌方遭专属妖术反击');
    const hg = new Graphics();
    drawHalfHpBars(hg, bw * 0.5 - 140, 102, 280, 26, 10, 10, 0x42ca9b);
    b1.addChild(hg);

    const ar = makeText('→', 32, PALETTE.goldBright, { bold: true });
    ar.anchor.set(0.5);
    ar.position.set(innerX + bw + gap2 * 0.5, visY + visH * 0.5);
    layer.addChild(ar);

    const b2 = drawTutBox(innerX + bw + gap2, bw, '八重秘境 · 40 关问道', '每 6 关迎战阶段鬼王，第 40 关终极鬼王\n通关可保留全部构筑踏入无尽模式');
    const pg = new Graphics();
    pg.rect(bw * 0.5 - 120, 112, 240, 4).fill({ color: 0x485a63 });
    for (let i = 0; i < 6; i++) {
      const px = bw * 0.5 - 120 + i * 48;
      const isBoss = i === 5;
      pg.rect(px - 10, 104, 20, 20).fill({ color: isBoss ? PALETTE.crimson : i < 2 ? 0x4ec99c : 0xe8be5a });
      pg.rect(px - 10, 104, 20, 20).stroke({ color: isBoss ? 0xffe49e : 0x0b1115, width: 2 });
    }
    b2.addChild(pg);
  }

  // 文字说明要点
  pointsList[step].forEach((pt, idx) => {
    const t = makeText(pt, 17, PALETTE.textCream, { wordWrapWidth: innerW });
    t.position.set(innerX + 8, visY + visH + 22 + idx * 44);
    layer.addChild(t);
  });

  // 4 个进度圆点
  const dotsG = new Graphics();
  for (let i = 0; i < 4; i++) {
    dotsG.circle(STAGE_W * 0.5 - 36 + i * 24, my + mh - 100, i === step ? 6 : 4).fill({
      color: i === step ? PALETTE.goldBright : 0x4b5e67,
    });
  }
  layer.addChild(dotsG);

  // 底部按钮：跳过教程 / 上一步 / 下一步(或开始问道)
  const skipBtn = createButton({
    w: 140,
    h: 48,
    label: '跳过教程',
    fontSize: 17,
    onClick: () => {
      soundEngine.tick(0);
      host.onTutorialDone();
    },
  });
  skipBtn.position.set(mx + 36, my + mh - 70);
  layer.addChild(skipBtn);

  if (step > 0) {
    const prevBtn = createButton({
      w: 140,
      h: 48,
      label: '上一步',
      fontSize: 17,
      onClick: () => {
        soundEngine.tick(1);
        host.setTutorialStep(step - 1);
        host.rebuild();
      },
    });
    prevBtn.position.set(mx + mw - 344, my + mh - 70);
    layer.addChild(prevBtn);
  }

  const nextBtn = createButton({
    w: 168,
    h: 48,
    label: step < 3 ? '下一步' : '开始问道',
    gold: true,
    fontSize: 18,
    onClick: () => {
      soundEngine.tick(step + 2, true);
      if (step < 3) {
        host.setTutorialStep(step + 1);
        host.rebuild();
      } else {
        host.onTutorialDone();
      }
    },
  });
  nextBtn.position.set(mx + mw - 196, my + mh - 70);
  layer.addChild(nextBtn);
}

/** 1:1 复刻 v14.2 `inspectCharm()`：对局中点击左侧符箓看详情 + 骰面演示 + 半价出售 */
function buildCharmInspectModal(layer: Container, host: ModalHost): void {
  const cid = host.inspectCharmId;
  if (cid === null || !CHARMS[cid]) { host.setModal(null); return; }
  const def = CHARMS[cid];
  const run = host.engine.run;
  const asc = isCharmAscended(run, cid);
  const vis = charmVisualTheme(def.tier, asc);
  const gradeTag = charmGradeLabel(def.tier, asc);
  const refund = charmSellValue(cid, asc);
  const demos = buildCharmDemoRows(host.textures, cid);

  const mw = 740;
  const mh = demos.length ? 430 : 310;
  const mx = (STAGE_W - mw) * 0.5;
  const my = (STAGE_H - mh) * 0.5;

  const box = new Graphics();
  drawStonePanel(box, mx, my, mw, mh, { fill: PALETTE.ironBg, border: asc ? vis.border : PALETTE.ironEdgeHi });
  stoneHeader(box, mx, my, mw, 58);
  box.eventMode = 'static';
  layer.addChild(box);

  const head = makeText(asc ? `${def.name} · ${gradeTag}` : def.name, 24, vis.title, { bold: true });
  head.position.set(mx + 24, my + 15);
  layer.addChild(head);

  const sp = new Sprite(host.textures.charms[cid]);
  sp.anchor.set(0.5); fitSprite(sp, 84, 144); sp.position.set(mx + 86, my + 148);
  layer.addChild(sp);
  if (def.tier === 2) attachImmortalSheen(layer, sp, { pseudoGod: asc });

  const gLbl = makeText(`${gradeTag}符箓 · 回收 +${refund} 点`, 16, vis.title, { bold: true });
  gLbl.position.set(mx + 156, my + 90);
  const ds = makeText(charmDisplayDesc(cid, asc), 19, PALETTE.textCream, { wordWrapWidth: mw - 186 });
  ds.position.set(mx + 156, my + 122);
  layer.addChild(gLbl, ds);

  const csStacks = run.chengsheng || 0;
  const csMult = chengshengMult(csStacks, asc ? 1 : 0);
  const extra =
    cid === 6 ? `出牌后留在桌上的 3 颗存骰有相同点数，本手立刻 ×${asc ? '1.6' : '1.4'}`
      : cid === 7 ? (csStacks > 0 ? `已连续触发 ${csStacks} 次必杀，下次出手 ×${fmtMult(csMult)}（跨 BOSS 重置）` : `连续触发必杀（≥1,800）每次 +${asc ? '0.18' : '0.15'}×（上限 ×${asc ? '2.25' : '2'}），跨 BOSS 重置`)
        : cid === 11 ? `当前持币加成 +${Math.min(asc ? 14 : 10, Math.floor(run.coins / 10) * 2)} 倍率`
          : cid === 12 ? `本轮已累积 +${run.shuangxiu} 倍率${asc ? '（伪金额外 +4 倍）' : ''}（打出非两对牌型将减半）`
            : cid === 20 ? (run.hpHalf >= run.maxHpHalf ? `当前满血：出手额外 +${asc ? '35' : '25'} 基础点、+${asc ? '3' : '2'} 倍率` : `当前未满血：满血出手可额外 +${asc ? '35' : '25'} 基础点、+${asc ? '3' : '2'} 倍率`) : '';
  if (extra) {
    const et = makeText(extra, 15, PALETTE.jade, { bold: true });
    et.position.set(mx + 156, my + 196);
    layer.addChild(et);
  }

  if (demos.length) {
    const dg = new Graphics();
    drawStonePanel(dg, mx + 28, my + 240, mw - 56, 108, { fill: 0x101a22, border: 0x35545e, rivets: false });
    layer.addChild(dg);
    demos.forEach((row, i) => {
      row.position.set(mx + 50, my + 252 + i * 48);
      layer.addChild(row);
    });
  }

  const sellBtn = createButton({
    w: 162,
    h: 46,
    label: `出售 · +${refund} 点`,
    accent: 0xb87e3b,
    fontSize: 16,
    onClick: () => {
      const r = host.engine.sellCharm(cid);
      host.showToast(r.msg);
      soundEngine.tick(4, true);
      host.setInspectCharmId(null);
      host.setModal(null);
      host.rebuild();
    },
  });
  sellBtn.position.set(mx + 28, my + mh - 64);

  const okBtn = createButton({
    w: 146,
    h: 46,
    label: '知道了',
    gold: true,
    fontSize: 17,
    onClick: () => { host.setInspectCharmId(null); host.setModal(null); host.rebuild(); },
  });
  okBtn.position.set(mx + mw - 174, my + mh - 64);
  layer.addChild(sellBtn, okBtn);
}

/** 1:1 复刻 v14.2 左侧点击随身法器详情窗（出售 / 暂不使用 / 施法） */
function buildBagInspectModal(layer: Container, host: ModalHost): void {
  const run = host.engine.run;
  const b = host.engine.battle;
  if (run.bag === null) { host.setModal(null); return; }
  const rel = RELICS[run.bag];
  const ref = sellValue(rel.cost);
  const mw = 740;
  const mh = 380;
  const mx = (STAGE_W - mw) * 0.5;
  const my = (STAGE_H - mh) * 0.5;

  const box = new Graphics();
  drawStonePanel(box, mx, my, mw, mh, { fill: PALETTE.ironBg, border: PALETTE.ironEdgeHi });
  stoneHeader(box, mx, my, mw, 58);
  box.eventMode = 'static';
  layer.addChild(box);

  const head = makeText(rel.name, 24, PALETTE.goldBright, { bold: true });
  head.position.set(mx + 24, my + 15);
  layer.addChild(head);

  const sp = new Sprite(host.textures.relics[rel.id]);
  sp.anchor.set(0.5); fitSprite(sp, 92, 92); sp.position.set(mx + 86, my + 148);
  layer.addChild(sp);
  if (rel.tier === 2) attachImmortalSheen(layer, sp);

  const gLbl = makeText(`${GRADES[rel.tier]}法器 · 每局免费施法 1 次（仅本轮生效）`, 16, PALETTE.jade, { bold: true });
  gLbl.position.set(mx + 154, my + 86);
  const ds = makeText(rel.spell, 19, PALETTE.textCream, { wordWrapWidth: mw - 184 });
  ds.position.set(mx + 154, my + 118);
  const st = makeText(
    b.bagUsed ? '本局已施法，下一局自动恢复。' : b.phase === 'choose' ? '当前处于选骰阶段，可立即施法。' : '摇出 5 颗新骰后可以施法。',
    14.5,
    PALETTE.textMuted,
  );
  st.position.set(mx + 154, my + 172);
  layer.addChild(gLbl, ds, st);

  const demo = buildRelicDemoRow(host.textures, rel.id);
  if (demo) {
    const dg = new Graphics();
    drawStonePanel(dg, mx + 28, my + 216, mw - 56, 68, { fill: 0x101a22, border: 0x35545e, rivets: false });
    demo.position.set(mx + 48, my + 230);
    layer.addChild(dg, demo);
  }

  const sBtn = createButton({
    w: 150,
    h: 46,
    label: `出售 +${ref} 点`,
    accent: 0xb87e3b,
    fontSize: 16,
    onClick: () => {
      const r = host.engine.sellRelic();
      host.showToast(r.msg);
      soundEngine.tick(4, true);
      host.setModal(null);
      host.rebuild();
    },
  });
  sBtn.position.set(mx + 28, my + mh - 64);

  const cancelBtn = createButton({
    w: 132,
    h: 46,
    label: '暂不使用',
    fontSize: 16,
    onClick: () => { host.setModal(null); host.rebuild(); },
  });
  cancelBtn.position.set(mx + mw - 320, my + mh - 64);

  const canCast = b.phase === 'choose' && !b.bagUsed;
  const castBtn = createButton({
    w: 150,
    h: 46,
    label: b.bagUsed ? '本局已施法' : '施法',
    gold: canCast,
    disabled: !canCast,
    fontSize: 17,
    onClick: () => {
      host.setRelicTargets([]);
      host.setRelicParam(undefined);
      host.setModal('relic_cast');
      host.rebuild();
    },
  });
  castBtn.position.set(mx + mw - 174, my + mh - 64);
  layer.addChild(sBtn, cancelBtn, castBtn);
}

/** 1:1 复刻 v14.2 全部重洗确认窗（确认后播放完整两段摇盅动画！） */
function buildWashConfirmModal(layer: Container, host: ModalHost): void {
  const run = host.engine.run;
  const maxN = runPool(run).length;
  const mw = 600;
  const mh = 290;
  const mx = (STAGE_W - mw) * 0.5;
  const my = (STAGE_H - mh) * 0.5;

  const box = new Graphics();
  drawStonePanel(box, mx, my, mw, mh, { fill: PALETTE.ironBg, border: PALETTE.ironEdgeHi });
  stoneHeader(box, mx, my, mw, 58);
  box.eventMode = 'static';
  layer.addChild(box);

  const head = makeText('全部重洗', 24, PALETTE.goldBright, { bold: true });
  head.position.set(mx + 24, my + 15);
  const body = makeText(
    `花费 2 购买点，将全部 ${maxN} 颗骰子放回池中，重新投出 3 颗存骰与 5 颗新骰。\n\n` +
    `清除当前选骰与临时法术；保留血量、伤害、符箓、法器冷却与重摇次数。\n当前余额 ${run.coins} → ${Math.max(0, run.coins - 2)}`,
    16,
    PALETTE.textCream,
    { wordWrapWidth: mw - 48 },
  );
  body.position.set(mx + 24, my + 78);
  layer.addChild(head, body);

  const cancel = createButton({
    w: 136,
    h: 46,
    label: '取消',
    fontSize: 16,
    onClick: () => { host.setModal(null); host.rebuild(); },
  });
  cancel.position.set(mx + mw - 310, my + mh - 64);

  const ok = createButton({
    w: 150,
    h: 46,
    label: '确认重洗',
    gold: true,
    disabled: run.coins < 2,
    fontSize: 17,
    onClick: () => {
      host.onConfirmWash();
    },
  });
  ok.position.set(mx + mw - 166, my + mh - 64);
  layer.addChild(cancel, ok);
}

/** 1:1 复刻 v14.2 骰池不足 5 颗警告窗 */
function buildLowPoolModal(layer: Container, host: ModalHost): void {
  const b = host.engine.battle;
  const run = host.engine.run;
  const maxN = runPool(run).length;
  const mw = 600;
  const mh = 320;
  const mx = (STAGE_W - mw) * 0.5;
  const my = (STAGE_H - mh) * 0.5;

  const box = new Graphics();
  drawStonePanel(box, mx, my, mw, mh, { fill: PALETTE.ironBg, border: PALETTE.amber });
  stoneHeader(box, mx, my, mw, 58);
  box.eventMode = 'static';
  layer.addChild(box);

  const head = makeText('骰池不足 5 颗', 24, PALETTE.amber, { bold: true });
  head.position.set(mx + 24, my + 15);
  const cntSp = new Sprite(getChunkyTexture(String(b.pool.length), { scale: 4, outline: '#3b1f08', top: '#fff6cf', mid: '#ffbd66', bot: '#c97828' }));
  cntSp.anchor.set(0.5);
  cntSp.position.set(STAGE_W * 0.5, my + 110);
  const sub1 = makeText(`骰池剩余                / ${maxN} 颗`, 20, PALETTE.goldBright, { bold: true });
  sub1.anchor.set(0.5);
  sub1.position.set(STAGE_W * 0.5, my + 110);

  const desc = makeText(
    `本轮 8 颗骰子已就位，可以继续选骰出手。${b.redraw ? `普通重摇最多还能替换 ${b.pool.length} 颗新骰。` : '普通重摇次数已用完。'}\n` +
    `全部重洗需 2 购买点，可重新投出 3 颗存骰与 5 颗新骰（余额 ${run.coins} 点）。`,
    15.5,
    PALETTE.textCream,
    { wordWrapWidth: mw - 48 },
  );
  desc.position.set(mx + 24, my + 156);
  layer.addChild(head, sub1, cntSp, desc);

  if (run.coins >= 2) {
    const wash = createButton({
      w: 170,
      h: 46,
      label: '全部重洗 · 2 点',
      icon: art('coin'),
      iconSize: 22,
      fontSize: 15.5,
      onClick: () => {
        host.setModal('wash_confirm');
        host.rebuild();
      },
    });
    wash.position.set(mx + 28, my + mh - 64);
    layer.addChild(wash);
  }
  const cont = createButton({
    w: 150,
    h: 46,
    label: '继续选骰',
    gold: true,
    fontSize: 17,
    onClick: () => { host.setModal(null); host.rebuild(); },
  });
  cont.position.set(mx + mw - 178, my + mh - 64);
  layer.addChild(cont);
}

function buildSettingsModal(layer: Container, host: ModalHost): void {
  const prof = host.engine.profile;
  const mw = 560;
  const mh = 510;
  const mx = (STAGE_W - mw) * 0.5;
  const my = (STAGE_H - mh) * 0.5;

  const box = new Graphics();
  drawStonePanel(box, mx, my, mw, mh, { fill: PALETTE.ironBg, border: PALETTE.ironEdgeHi });
  stoneHeader(box, mx, my, mw, 60);
  box.eventMode = 'static';
  layer.addChild(box);

  const head = makeText('对局设置（断点进度自动保存）', 22, PALETTE.goldBright, { bold: true });
  head.position.set(mx + 24, my + 16);
  const closeBtn = createButton({
    w: 74,
    h: 34,
    label: '关闭',
    fontSize: 14,
    onClick: () => { closeOverlay(host); },
  });
  closeBtn.position.set(mx + mw - 92, my + 13);
  layer.addChild(head, closeBtn);

  const rows: Array<[string, string, string, boolean, () => void]> = [
    ['背景音乐', '八大秘境古风配乐与山门夜战主题曲', prof.settings.musicOn ? '音乐  开' : '音乐  关', prof.settings.musicOn, () => {
      prof.settings.musicOn = !prof.settings.musicOn;
      soundEngine.setFlags(prof.settings.musicOn, prof.settings.soundOn);
      saveProfile(prof);
      host.rebuild();
    }],
    ['战斗音效', '骰盅摇骰、落骰弹跳、炉火与十妖反击音效', prof.settings.soundOn ? '音效  开' : '音效  关', prof.settings.soundOn, () => {
      prof.settings.soundOn = !prof.settings.soundOn;
      soundEngine.setFlags(prof.settings.musicOn, prof.settings.soundOn);
      saveProfile(prof);
      host.rebuild();
    }],
    ['新手问道指南', '4 页图文速览摇骰、双牌型算分与黑市构筑', '查看教程', true, () => {
      soundEngine.tick(2, true);
      host.setTutorialStep(0);
      host.setModal('tutorial');
      host.rebuild();
    }],
  ];

  rows.forEach(([t1, t2, btnLbl, on, fn], i) => {
    const ry = my + 78 + i * 84;
    const rg = new Graphics();
    drawStonePanel(rg, mx + 22, ry, mw - 44, 72, { fill: 0x121b21, border: 0x4e616b, rivets: false });
    layer.addChild(rg);

    const l1 = makeText(t1, 18, PALETTE.goldBright, { bold: true });
    l1.position.set(mx + 38, ry + 12);
    const l2 = makeText(t2, 13, PALETTE.textMuted);
    l2.position.set(mx + 38, ry + 40);
    const b = createButton({
      w: 118,
      h: 42,
      label: btnLbl,
      accent: on ? PALETTE.jade : 0x5b6b73,
      fontSize: 15,
      rivets: false,
      onClick: fn,
    });
    b.position.set(mx + mw - 154, ry + 15);
    layer.addChild(l1, l2, b);
  });

  const retryBtn = createButton({
    w: (mw - 60) * 0.5,
    h: 50,
    label: '重开本局',
    icon: host.textures.ui.reset,
    iconSize: 18,
    accent: 0x9e493e,
    fontSize: 17,
    onClick: () => {
      host.engine.retryCurrentStage();
      closeOverlay(host);
    },
  });
  retryBtn.position.set(mx + 22, my + 344);

  const hallBtn = createButton({
    w: (mw - 60) * 0.5,
    h: 50,
    label: '返回选角大厅',
    fontSize: 17,
    onClick: () => {
      host.engine.persist();
      host.setModal(null);
      host.onBackHall();
    },
  });
  hallBtn.position.set(mx + 38 + (mw - 60) * 0.5, my + 344);

  const resumeBtn = createButton({
    w: mw - 44,
    h: 52,
    label: host.engine.run.pickedOpening ? '继续战斗' : '返回择符',
    gold: true,
    fontSize: 19,
    onClick: () => { closeOverlay(host); },
  });
  resumeBtn.position.set(mx + 22, my + 414);
  layer.addChild(retryBtn, hallBtn, resumeBtn);
}

function buildResultModal(layer: Container, host: ModalHost): void {
  const b = host.engine.battle;
  const run = host.engine.run;
  const st = host.engine.currentStage();
  const diff = getDifficulty(run.realm);
  const nxt = stageAt(b.index + 1, run.realm);
  const won = b.phase === 'cleared';
  const isMainClear = won && st.stageNum === CLEAR_STAGE;
  const isGodhood = isMainClear && run.realm === 3;
  const ch = getCharacter(run.characterId);
  const evo = ch.evolutions[run.realm] ?? ch.evolutions[0];
  const cx = STAGE_W * 0.5;
  const accent = isGodhood ? PALETTE.goldBright : won ? PALETTE.goldBright : PALETTE.crimson;
  const subAccent = isGodhood ? 0xd8a8ff : won ? PALETTE.jade : 0xff8a7a;

  // 1. 整屏极简透明黑幕（无厚重边框与层叠卡片框，直接以游戏美术资产呈现）
  const curtain = new Graphics();
  curtain.rect(0, 0, STAGE_W, STAGE_H).fill({ color: 0x04080e, alpha: 0.82 });
  corners(curtain, 'bracket', 0, 0, STAGE_W, STAGE_H, 46);
  // 上下微光氛围细线
  curtain.rect(0, 0, STAGE_W, 3).fill({ color: accent, alpha: 0.45 });
  curtain.rect(0, STAGE_H - 3, STAGE_W, 3).fill({ color: accent, alpha: 0.3 });
  curtain.eventMode = 'static';
  layer.addChild(curtain);

  // 读取本战出牌记录，提取「巅峰一手」与「最后一手」供真实像素数字 & 像素骰面展示
  const battleHands = b.used > 0 ? host.engine.handHistory.slice(-b.used) : [];
  const totalDmg = b.damage;
  let bestHand = battleHands[0] ?? null;
  for (const h of battleHands) {
    if (!bestHand || h.score.total > bestHand.score.total) bestHand = h;
  }
  const battleBest = bestHand ? bestHand.score.total : Math.max(0, totalDmg);
  const bestTier = powerOf(battleBest);
  const tierCfg = FINAL_TIERS[bestTier] || FINAL_TIERS[0];
  const bestSpell = bestHand ? spellNameFor(run.characterId, bestTier) : '—';
  const totalGained = b.receipt ? b.receipt.base + b.receipt.bonus + (b.receipt.bossBonus || 0) : 0;
  const postHpHalf = won && b.receipt ? b.receipt.nextHpHalf : b.hpHalf;

  // 2. 顶部大标题区（通透大气，极简金线）
  const eyebrowStr = won
    ? `第 ${st.stageNum} 关 · ${st.sceneName} · ${diff.name}${st.finalBoss ? ' · 终极鬼王伏诛' : st.boss ? ' · 镇境妖王伏诛' : ''}`
    : `第 ${st.stageNum} 关 · ${st.sceneName} · ${diff.name} · 试炼暂歇`;
  const eyebrow = makeText(eyebrowStr, 15.5, subAccent, { bold: true });
  eyebrow.anchor.set(0.5);
  eyebrow.position.set(cx, 48);
  layer.addChild(eyebrow);

  const heading = isGodhood
    ? `渡劫成神 · ${ch.name} 化神飞升`
    : isMainClear
      ? '问道圆满 · 终极鬼王伏诛'
      : won
        ? `破境斩魔 · ${st.name} 伏诛`
        : '道陨山门 · 力竭落败';
  const titleTxt = makeText(heading, 44, accent, { bold: true, stroke: 0x160a05 });
  titleTxt.anchor.set(0.5);
  titleTxt.position.set(cx, 96);
  layer.addChild(titleTxt);

  const decoG = new Graphics();
  const halfT = titleTxt.width * 0.5 + 26;
  const wingLen = Math.min(220, Math.max(80, (STAGE_W - 220 - titleTxt.width) * 0.35));
  decoG.rect(cx - halfT - wingLen, 95, wingLen, 2).fill({ color: accent, alpha: 0.55 });
  decoG.rect(cx + halfT, 95, wingLen, 2).fill({ color: accent, alpha: 0.55 });
  decoG.rect(cx - halfT - 7, 92, 6, 6).fill({ color: accent });
  decoG.rect(cx + halfT + 1, 92, 6, 6).fill({ color: accent });
  // 标题下极细横隔线 & 左右分区极细竖线（不套框！）
  decoG.rect(140, 160, STAGE_W - 280, 1.5).fill({ color: accent, alpha: 0.22 });
  decoG.rect(704, 194, 1.5, 482).fill({ color: 0xffffff, alpha: 0.14 });
  layer.addChild(decoG);

  const unlockRealm = host.lastCast?.unlocks?.unlockedRealm;
  const subStr = unlockRealm !== undefined
    ? `✦ 破境解锁：【${ch.name} · ${getDifficulty(unlockRealm).name}】境界已开启！`
    : isMainClear
      ? `八重秘境尽破 · 本轮单手峰值 ${run.bestHit.toLocaleString('en-US')}（第 41 关踏入无尽天劫）`
      : won
        ? `${nxt.sceneId !== st.sceneId ? `即将踏入下一幕 · 【${nxt.sceneName}】` : `下一战迎击 · 【${nxt.name}】`}`
        : `可满血重战本关，或返回选角大厅重整阵容`;
  const subTxt = makeText(subStr, 16, unlockRealm !== undefined ? 0xffe999 : 0xb8cdd4, { bold: unlockRealm !== undefined });
  subTxt.anchor.set(0.5);
  subTxt.position.set(cx, 138);
  layer.addChild(subTxt);

  // 3. 左侧舞台（centerX = 416）：主角实时高清待机动画 + 剩余血量条 + 真实符箓/法器美术图标
  const heroCx = 416;
  const portraitSp = new Sprite(host.heroPortraitTexture);
  portraitSp.anchor.set(0.5);
  portraitSp.position.set(heroCx, 344);
  layer.addChild(portraitSp);

  // 主角名号与境界
  const nameTxt = makeText(`${ch.name} · ${evo.title}`, 23, 0xfff1cc, { bold: true, stroke: 0x0a1116 });
  nameTxt.anchor.set(0.5);
  nameTxt.position.set(heroCx, 532);
  layer.addChild(nameTxt);

  // 剩余血量（无外框，直接展示清晰像素血格！）
  const hpW = 290;
  const hpX = heroCx - hpW * 0.5;
  const hpLbl = makeText('剩余气血', 15, 0x9fb5be, { bold: true });
  hpLbl.position.set(hpX, 550);
  const hpVal = makeText(`${fmtHp(postHpHalf)} / ${fmtHp(run.maxHpHalf)}`, 19, won ? 0x7df2c3 : 0xff857a, { bold: true });
  hpVal.anchor.set(1, 0);
  hpVal.position.set(hpX + hpW, 547);
  const hpBarG = new Graphics();
  drawHalfHpBars(hpBarG, hpX, 576, hpW, 16, postHpHalf, run.maxHpHalf, won ? 0x42ca9b : 0xdc4941);
  layer.addChild(hpLbl, hpVal, hpBarG);

  // 携行法宝实图（留足上下与横向呼吸间距，绝不压字拥挤，不套灰框）
  const gearSprites: Array<{ sp: Sprite; label: string; col: number; immortal: boolean; pseudoGod: boolean }> = [];
  for (const cid of run.charms) {
    const def = CHARMS[cid];
    const asc = isCharmAscended(run, cid);
    const sp = new Sprite(host.textures.charms[cid]);
    sp.anchor.set(0.5);
    fitSprite(sp, 40, 72);
    gearSprites.push({
      sp,
      label: def?.name.slice(0, 2) ?? '',
      col: def ? charmVisualTheme(def.tier, asc).title : 0xedd6a4,
      immortal: def?.tier === 2,
      pseudoGod: def?.tier === 2 && asc,
    });
  }
  if (run.bag !== null) {
    const rel = RELICS[run.bag];
    const sp = new Sprite(host.textures.relics[rel.id]);
    sp.anchor.set(0.5);
    fitSprite(sp, 56, 56);
    gearSprites.push({
      sp,
      label: rel.name,
      col: [PALETTE.jade, PALETTE.violet, PALETTE.goldBright][rel.tier],
      immortal: rel.tier === 2,
      pseudoGod: false,
    });
  }
  if (gearSprites.length > 0) {
    const stepG = 94;
    const gStartX = heroCx - ((gearSprites.length - 1) * stepG) * 0.5;
    gearSprites.forEach((item, idx) => {
      const gx = gStartX + idx * stepG;
      item.sp.position.set(gx, 654);
      layer.addChild(item.sp);
      if (item.immortal) {
        attachImmortalSheen(layer, item.sp, { pseudoGod: item.pseudoGod, intensity: 0.95, phaseOffset: idx * 0.9 });
      }
      const gl = makeText(item.label, 13.5, item.col, { bold: true });
      gl.anchor.set(0.5, 0);
      gl.position.set(gx, 700);
      layer.addChild(gl);
    });
  }

  // 4. 右侧舞台（x = 766 .. 1480）：游戏原版厚重像素大数字 + 打出那一手的 5 颗真实像素骰面 + 铜钱赏金（零框！）
  const rx = 766;

  // 4A. 巅峰一手伤害（直接采用战斗内 7 档像素大数字美术资产！）
  const peakLbl = makeText('巅峰一手伤害', 17, 0xa8c0c8, { bold: true });
  peakLbl.position.set(rx, 196);
  layer.addChild(peakLbl);

  if (bestHand) {
    const spellTxt = makeText(`◆  ${bestSpell}  ◆`, 17, tierCfg.pFg, { bold: true });
    spellTxt.position.set(rx + peakLbl.width + 18, 196);
    layer.addChild(spellTxt);
  }

  const bestStr = battleBest.toLocaleString('en-US');
  const peakScale = bestStr.length >= 7 ? 5 : 6.5;
  const peakNumSp = new Sprite(
    getChunkyTexture(bestStr, {
      scale: peakScale,
      gap: 1,
      outline: tierCfg.out,
      shadow: tierCfg.sh,
      depth: 3,
      top: tierCfg.top,
      mid: tierCfg.mid,
      bot: tierCfg.bot,
    }),
  );
  peakNumSp.anchor.set(0, 0.5);
  peakNumSp.position.set(rx - 4, 274);
  layer.addChild(peakNumSp);

  // 打出巅峰一手的 5 颗真实像素树脂骰面
  if (bestHand && bestHand.dice.length > 0) {
    const dieSize = 62;
    const dieGap = 16;
    const dieY = 368;
    const dieShadowG = new Graphics();
    layer.addChild(dieShadowG);

    bestHand.dice.forEach((d, idx) => {
      const dx = rx + idx * (dieSize + dieGap) + dieSize * 0.5;
      const ec = ELEM_COLORS[d.el];
      dieShadowG.rect(dx - 26, dieY - 22, 52, 54).fill({ color: 0x050c12, alpha: 0.65 });
      const dTex = host.textures.dice[dieKey(d.el, d.n)];
      const dSp = new Sprite(dTex);
      dSp.anchor.set(0.5);
      const dSc = (dieSize * 0.92) / Math.max(dTex.width || 15, dTex.height || 16);
      dSp.scale.set(dSc);
      dSp.position.set(dx, dieY);
      const elTag = makeText(d.el, 13.5, ec.gem, { bold: true });
      elTag.anchor.set(0.5, 0);
      elTag.position.set(dx, dieY + 34);
      layer.addChild(dSp, elTag);
    });

    // 5 颗骰子右侧：牌型与五行名
    const patX = rx + bestHand.dice.length * (dieSize + dieGap) + 14;
    const pTitle = makeText(bestHand.score.pName || '散点', 21, 0xffe49c, { bold: true });
    pTitle.position.set(patX, dieY - 22);
    layer.addChild(pTitle);
    if (bestHand.score.eName && bestHand.score.eName !== '无') {
      const eTitle = makeText(bestHand.score.eName, 16.5, 0x7ef0c2, { bold: true });
      eTitle.position.set(patX, dieY + 6);
      layer.addChild(eTitle);
    }
  }

  // 右侧极细横线分隔
  const rDiv = new Graphics();
  rDiv.rect(rx, 438, 690, 1.2).fill({ color: 0xffffff, alpha: 0.14 });
  layer.addChild(rDiv);

  // 4B. 本战总伤害 & 出手回数（纯游戏像素数字，无框！）
  const totLbl = makeText('本战累计伤害', 15.5, 0x9fb5be, { bold: true });
  totLbl.position.set(rx, 462);
  const totNumSp = new Sprite(
    getChunkyTexture(totalDmg.toLocaleString('en-US'), {
      scale: 3.6,
      gap: 1,
      outline: won ? '#2e1905' : '#3a0e0e',
      shadow: won ? '#4d2b0b' : '#5e1414',
      depth: 2,
      top: won ? '#fff6cf' : '#ffdcd6',
      mid: won ? '#f2c65e' : '#ff7b6b',
      bot: won ? '#c4852b' : '#b8322a',
    }),
  );
  totNumSp.anchor.set(0, 0.5);
  totNumSp.position.set(rx - 2, 514);
  const dmgPct = Math.min(100, Math.round((totalDmg / Math.max(1, b.enemyMaxHP)) * 100));
  const totSub = makeText(
    won
      ? `敌血 ${b.enemyMaxHP.toLocaleString('en-US')}  ·  溢出 +${Math.max(0, totalDmg - b.enemyMaxHP).toLocaleString('en-US')}`
      : `敌血 ${b.enemyMaxHP.toLocaleString('en-US')}  ·  已削减 ${dmgPct}%`,
    14.5,
    won ? 0x89d9bc : 0xeaa098,
  );
  totSub.position.set(rx + totNumSp.width + 18, 506);
  layer.addChild(totLbl, totNumSp, totSub);

  const handX = 1280;
  const handLbl = makeText('出手回数', 15.5, 0x9fb5be, { bold: true });
  handLbl.position.set(handX, 462);
  const handNumSp = new Sprite(
    getChunkyTexture(String(b.used), {
      scale: 3.6,
      outline: '#0d262b',
      depth: 2,
      top: '#f4fffb',
      mid: '#a8e8d8',
      bot: '#58b39c',
    }),
  );
  handNumSp.anchor.set(0, 0.5);
  handNumSp.position.set(handX - 2, 514);
  const handUnit = makeText('手', 21, 0xd8eae8, { bold: true });
  handUnit.position.set(handX + handNumSp.width + 8, 500);
  layer.addChild(handLbl, handNumSp, handUnit);

  // 4C. 斩魔赏金（原版像素铜钱 + 厚重像素加分数字） / 妖王残血条
  if (won && b.receipt) {
    const rewLbl = makeText('斩魔赏金入账', 15.5, 0x9fb5be, { bold: true });
    rewLbl.position.set(rx, 574);
    const coinSp = new Sprite(art('coin'));
    coinSp.anchor.set(0, 0.5);
    fitSprite(coinSp, 52, 52);
    coinSp.position.set(rx, 630);
    const gainSp = new Sprite(
      getChunkyTexture(`+${totalGained}`, {
        scale: 4.2,
        outline: '#0c3526',
        shadow: '#08241a',
        depth: 2,
        top: '#e8fff2',
        mid: '#7cf2bb',
        bot: '#2ea67a',
      }),
    );
    gainSp.anchor.set(0, 0.5);
    gainSp.position.set(rx + 60, 630);

    const parts = [
      `过关 +${b.receipt.base}`,
      b.receipt.bonus ? `余血 +${b.receipt.bonus}` : '',
      b.receipt.bossBonus ? `鬼王悬赏 +${b.receipt.bossBonus}` : '',
    ].filter(Boolean).join('   ·   ');
    const detailX = rx + 60 + gainSp.width + 24;
    const partLine = makeText(parts, 16, 0xf2e1ba, { bold: true });
    partLine.position.set(detailX, 608);
    const balLine = makeText(`当前余额 ${run.coins} 购买点`, 14.5, 0x9ec4bc);
    balLine.position.set(detailX, 636);
    layer.addChild(rewLbl, coinSp, gainSp, partLine, balLine);
  } else {
    const remLbl = makeText(`${st.name} 剩余气血`, 15.5, 0xff9e90, { bold: true });
    remLbl.position.set(rx, 574);
    const remVal = makeText(`${b.enemyHP.toLocaleString('en-US')} / ${b.enemyMaxHP.toLocaleString('en-US')}`, 17, PALETTE.goldBright, { bold: true });
    remVal.anchor.set(1, 0);
    remVal.position.set(rx + 640, 572);

    const barW = 640;
    const barH = 16;
    const remRatio = Math.max(0, Math.min(1, b.enemyHP / Math.max(1, b.enemyMaxHP)));
    const ebG = new Graphics();
    ebG.rect(rx, 604, barW, barH).fill({ color: 0x1a242b });
    ebG.rect(rx, 604, barW, barH).stroke({ color: 0x050a0e, width: 2 });
    if (remRatio > 0) {
      ebG.rect(rx + 2, 606, (barW - 4) * remRatio, barH - 4).fill({ color: 0xdc4941 });
      ebG.rect(rx + 2, 606, (barW - 4) * remRatio, 3).fill({ color: 0xffae69 });
    }
    const loseNote = makeText(`本关落败不扣购买点（当前余额 ${run.coins}）  ·  重战本关将自动补满气血`, 14.5, 0xb8c8cc);
    loseNote.position.set(rx, 634);
    layer.addChild(remLbl, remVal, ebG, loseNote);
  }

  // 5. 底部大按钮操作行
  const btnY = 720;
  const btnH = 56;
  if (won) {
    const goShop = host.engine.shouldOpenShopAfterClear();
    const primaryLabel = isMainClear
      ? '踏入无尽天劫（第 41 关） →'
      : goShop
        ? (nxt.sceneId !== st.sceneId ? `前往黑市 · 迈入【${nxt.sceneName}】 →` : '前往山门黑市整备 →')
        : `进入下一幕 · ${nxt.sceneName} →`;
    const btn1W = isMainClear ? 310 : 388;
    const btn1 = createButton({
      w: btn1W,
      h: btnH,
      label: primaryLabel,
      gold: true,
      fontSize: 20,
      onClick: () => {
        soundEngine.tick(5, true);
        if (goShop && !isMainClear) {
          host.engine.openShop();
          host.setModal('shop');
          host.rebuild();
        } else {
          host.onAdvanceStage();
        }
      },
    });
    btn1.position.set(isMainClear ? cx - btn1W - 14 : cx - btn1W * 0.5, btnY);
    layer.addChild(btn1);

    if (isMainClear) {
      const btn2 = createButton({
        w: 270,
        h: btnH,
        label: '载誉归山（选角大厅）',
        accent: PALETTE.jade,
        fontSize: 19,
        onClick: () => {
          host.engine.clearCheckpoint();
          host.setModal(null);
          host.onBackHall();
        },
      });
      btn2.position.set(cx + 14, btnY);
      layer.addChild(btn2);
    }
  } else {
    const retry = createButton({
      w: 256,
      h: btnH,
      label: '满血重战本关',
      gold: true,
      fontSize: 20,
      onClick: () => {
        soundEngine.tick(2);
        host.engine.retryCurrentStage();
        host.setModal(null);
        host.rebuild();
      },
    });
    retry.position.set(cx - 256 - 16, btnY);

    const back = createButton({
      w: 240,
      h: btnH,
      label: '返回选角大厅',
      fontSize: 19,
      onClick: () => {
        host.engine.clearCheckpoint();
        host.setModal(null);
        host.onBackHall();
      },
    });
    back.position.set(cx + 16, btnY);
    layer.addChild(retry, back);
  }
}

/** 1:1 复刻 v14.2 `pickSpiritElement()`：支持自选点数(素色去色骰) + 选五行(真彩色灵骰预览) */
function buildRefinePickModal(layer: Container, host: ModalHost): void {
  const shop = host.engine.run.shop;
  const idx = host.pendingRefineIdx;
  if (!shop || idx === null) { host.setModal('shop'); return; }
  const cur = shop.curios[idx];
  if (!cur || cur.kind !== 'relic') { host.setModal('shop'); return; }
  const rel = RELICS[cur.id];
  const sp = rel.refineSpec;
  const chosenN = host.pendingRefineN ?? (Array.isArray(sp.n) ? sp.n[0] : sp.n);

  const mw = 760;
  const mh = sp.chooseN ? 440 : 350;
  const mx = (STAGE_W - mw) * 0.5;
  const my = (STAGE_H - mh) * 0.5;

  const g = new Graphics();
  drawStonePanel(g, mx, my, mw, mh, { fill: PALETTE.ironBg, border: PALETTE.goldMid });
  stoneHeader(g, mx, my, mw, 58);
  g.eventMode = 'static';
  layer.addChild(g);

  const t = makeText(`炼化「${rel.name}」· ${sp.chooseN ? '自选点数与五行' : '选择灵骰五行'}`, 22, PALETTE.goldBright, { bold: true });
  t.position.set(mx + 24, my + 16);
  const sub = makeText(`${rel.refineDesc}（花费 ${rel.cost} 点）`, 15.5, PALETTE.textCream);
  sub.position.set(mx + 24, my + 74);
  layer.addChild(t, sub);

  let elY = my + 124;
  if (sp.chooseN) {
    const numLbl = makeText('1. 先选点数（素色去色预览）：', 15, PALETTE.textMuted, { bold: true });
    numLbl.position.set(mx + 24, my + 108);
    layer.addChild(numLbl);

    const nums = sp.chooseN;
    const nw = 104;
    const ngap = 12;
    const nsx = STAGE_W * 0.5 - (nums.length * (nw + ngap) - ngap) * 0.5;
    nums.forEach((num, i) => {
      const btn = new Container();
      btn.position.set(nsx + i * (nw + ngap), my + 136);
      const active = num === chosenN;
      const bg = new Graphics();
      drawStonePanel(bg, 0, 0, nw, 52, { fill: active ? 0x1c3b45 : 0x101c24, border: active ? PALETTE.goldBright : 0x456570, rivets: false });
      const md = makeMiniDie(host.textures, '金', num, { tone: 'plain', size: 30 });
      md.position.set(12, 10);
      const nt = makeText(`${num}点`, 16, active ? 0xfff2c2 : PALETTE.textCream, { bold: true });
      nt.position.set(50, 15);
      btn.addChild(bg, md, nt);
      btn.eventMode = 'static';
      btn.cursor = 'pointer';
      btn.on('pointerup', () => {
        soundEngine.dieClickSfx('pick');
        host.setPendingRefineN(num);
        host.rebuild();
      });
      layer.addChild(btn);
    });
    elY = my + 216;
  }

  const elLbl = makeText(sp.chooseN ? '2. 再点下方五行灵骰入池：' : '点击下方想要加入骰池的真实灵骰：', 15, PALETTE.textMuted, { bold: true });
  elLbl.position.set(mx + 24, elY - 26);
  layer.addChild(elLbl);

  const bw = 126;
  const bgap = 14;
  const esx = STAGE_W * 0.5 - (5 * bw + 4 * bgap) * 0.5;
  ELEMENTS.forEach((el, i) => {
    const card = new Container();
    card.position.set(esx + i * (bw + bgap), elY);
    const bg = new Graphics();
    drawStonePanel(bg, 0, 0, bw, 118, { fill: 0x12202a, border: ELEM_COLORS[el].gem, rivets: false });
    const md = makeMiniDie(host.textures, el, chosenN, { tone: 'color', size: 52, mark: sp.mark });
    md.position.set((bw - 52) * 0.5, 16);
    const lb = makeText(`${el} · ${chosenN}点`, 16, ELEM_COLORS[el].gem, { bold: true });
    lb.anchor.set(0.5, 0);
    lb.position.set(bw * 0.5, 82);
    card.addChild(bg, md, lb);
    card.eventMode = 'static';
    card.cursor = 'pointer';
    card.on('pointerup', () => {
      const r = host.engine.buyShopCurio(idx, 'refine', el, chosenN);
      host.showToast(r.msg, 2.5);
      if (r.ok) {
        soundEngine.sample('charm', 0.48, 1.15);
        soundEngine.tick(5, true);
      }
      host.setPendingRefineIdx(null);
      host.setPendingRefineN(null);
      host.setModal('shop');
      host.rebuild();
    });
    layer.addChild(card);
  });

  const cancel = createButton({
    w: 140,
    h: 42,
    label: '返回黑市',
    fontSize: 15,
    onClick: () => {
      host.setPendingRefineIdx(null);
      host.setPendingRefineN(null);
      host.setModal('shop');
      host.rebuild();
    },
  });
  cancel.position.set(STAGE_W * 0.5 - 70, my + mh - 58);
  layer.addChild(cancel);
}

/** 1:1 复刻 v14.2 法器施法弹窗（带实时前后变化预览！） */
function buildRelicCastModal(layer: Container, host: ModalHost): void {
  const run = host.engine.run;
  const b = host.engine.battle;
  if (run.bag === null) { host.setModal(null); return; }
  const rel = RELICS[run.bag];
  const needMin = rel.id === 5 ? 3 : (rel.id === 0 || rel.id === 2) ? 2 : 1;
  const needMax = rel.id === 5 || rel.id === 1 ? 3 : (rel.id === 0 || rel.id === 2 || rel.id === 4) ? 2 : 1;

  const mw = 860;
  const mh = 430;
  const mx = (STAGE_W - mw) * 0.5;
  const my = (STAGE_H - mh) * 0.5;

  const g = new Graphics();
  drawStonePanel(g, mx, my, mw, mh, { fill: PALETTE.ironBg, border: PALETTE.jade });
  g.eventMode = 'static';
  layer.addChild(g);

  const t = makeText(`施放法器【${rel.name}】  ·  ${rel.spell}`, 19, PALETTE.goldBright, { bold: true, wordWrapWidth: mw - 44 });
  t.position.set(mx + 22, my + 18);
  layer.addChild(t);

  const board = [...b.keep, ...b.fresh];
  const dSize = 78;
  const gap = 12;
  const sx = STAGE_W * 0.5 - (board.length * (dSize + gap) - gap) * 0.5;

  board.forEach((die, i) => {
    const pickIdx = host.relicTargets.indexOf(die.id);
    const picked = pickIdx >= 0;
    const vis = host.engine.visibleDie(die);
    const cMode = vis.blinded ? (vis.blindedMode ?? 'pips') : null;
    const tile = new Container();
    tile.position.set(sx + i * (dSize + gap), my + 74);
    const tg = new Graphics();
    drawStonePanel(tg, 0, 0, dSize, dSize + 24, {
      fill: picked ? 0x45351e : 0x121b22,
      border: picked ? PALETTE.goldBright : cMode === 'elem' ? 0x5c5478 : ELEM_COLORS[vis.el].gem,
      rivets: false,
    });
    tile.addChild(tg);
    if (cMode === 'pips' || cMode === 'elem') {
      const fl = new Sprite(cMode === 'elem' ? host.textures.blackFlame.ink[i % 12] : host.textures.blackFlame.mosaic[i % 12]);
      fl.anchor.set(0.5);
      fl.scale.set(52 / 18);
      fl.position.set(dSize * 0.5, 36);
      const sp = new Sprite(cMode === 'elem' ? host.textures.diceInk[vis.n] : host.textures.diceMosaic[vis.el][i % 8]);
      sp.anchor.set(0.5);
      sp.scale.set(46 / 15);
      sp.position.set(dSize * 0.5, 42);
      tile.addChild(fl, sp);
    } else {
      const md = makeMiniDie(host.textures, vis.el, vis.n, { size: 52, mark: vis.mark });
      md.position.set((dSize - 52) * 0.5, 16);
      tile.addChild(md);
    }
    const lblText = cMode === 'pips' ? `${vis.el}?` : cMode === 'elem' ? `?${vis.n}` : `${vis.el}${vis.n}`;
    const lblCol = cMode === 'elem' ? 0xb4abc9 : ELEM_COLORS[vis.el].gem;
    const lbl = makeText(lblText, 14, lblCol, { bold: true });
    lbl.anchor.set(0.5);
    lbl.position.set(dSize * 0.5, dSize + 10);
    tile.addChild(lbl);
    if (picked) {
      const ordBg = new Graphics();
      ordBg.rect(dSize - 22, 2, 20, 20).fill({ color: 0xfcd36b });
      const ordT = makeText(String(pickIdx + 1), 14, 0x2e180e, { bold: true });
      ordT.anchor.set(0.5); ordT.position.set(dSize - 12, 12);
      tile.addChild(ordBg, ordT);
    }

    tile.eventMode = 'static';
    tile.cursor = 'pointer';
    tile.on('pointerup', () => {
      soundEngine.dieClickSfx('pick');
      if (picked) host.setRelicTargets(host.relicTargets.filter((id) => id !== die.id));
      else if (host.relicTargets.length < needMax) host.setRelicTargets([...host.relicTargets, die.id]);
      else host.setRelicTargets([...host.relicTargets.slice(0, needMax - 1), die.id]);
      host.setRelicParam(undefined);
      host.rebuild();
    });
    layer.addChild(tile);
  });

  const chosenDice = host.relicTargets
    .map((id) => board.find((d) => d.id === id))
    .filter((d): d is Die => Boolean(d))
    .map((d) => host.engine.visibleDie(d));

  if (chosenDice.length > 0 && rel.id === 3) {
    for (const [val, txt] of [[-1, '-1 点'], [1, '+1 点']] as Array<[number, string]>) {
      const tn = chosenDice[0].n + val;
      const pb = createButton({
        w: 120,
        h: 42,
        label: txt,
        disabled: tn < 1 || tn > 6,
        gold: host.relicParam === val,
        fontSize: 16,
        onClick: () => { soundEngine.dieClickSfx('pick'); host.setRelicParam(val); host.rebuild(); },
      });
      pb.position.set(STAGE_W * 0.5 - 130 + (val > 0 ? 140 : 0), my + 196);
      layer.addChild(pb);
    }
  } else if (chosenDice.length > 0 && rel.id === 4) {
    ELEMENTS.forEach((el, i) => {
      const pb = createButton({
        w: 84,
        h: 42,
        label: el,
        disabled: chosenDice.every((d) => d.el === el),
        gold: host.relicParam === el,
        accent: ELEM_COLORS[el].gem,
        fontSize: 16,
        onClick: () => { soundEngine.dieClickSfx('pick'); host.setRelicParam(el); host.rebuild(); },
      });
      pb.position.set(STAGE_W * 0.5 - 230 + i * 94, my + 196);
      layer.addChild(pb);
    });
  }

  // 实时前后变化骰面预览条（1:1 复刻 v14.2 `#predict`）
  const needParam = (rel.id === 3 || rel.id === 4) && host.relicParam === undefined;
  const enough = chosenDice.length >= needMin && !needParam;
  const mods = enough ? transformDice(rel.id, chosenDice, host.relicParam) : {};
  const changed = chosenDice.filter((d) => mods[d.id]);

  if (changed.length > 0) {
    const hasBlinded = changed.some((d) => d.blinded);
    if (hasBlinded) {
      const ht = makeText('目标含黑焰骰：施法将驱散黑焰并立即生效！', 17, 0xd8b8ff, { bold: true });
      ht.anchor.set(0.5);
      ht.position.set(STAGE_W * 0.5, my + 284);
      layer.addChild(ht);
    } else {
      const pairW = 136;
      const psx = STAGE_W * 0.5 - (changed.length * pairW) * 0.5;
      changed.forEach((d, i) => {
        const out = { ...d, ...mods[d.id] };
        const px = psx + i * pairW;
        const pg = new Graphics();
        drawStonePanel(pg, px, my + 258, pairW - 12, 54, { fill: 0x0c202a, border: 0x486a74, rivets: false });
        const d1 = makeMiniDie(host.textures, d.el, d.n, { size: 36, mark: d.mark });
        d1.position.set(px + 10, my + 266);
        const ar = makeText('➔', 18, 0xffd978, { bold: true });
        ar.position.set(px + 52, my + 272);
        const d2 = makeMiniDie(host.textures, out.el, out.n, { size: 36, mark: out.tempMark || out.mark });
        d2.position.set(px + 78, my + 266);
        layer.addChild(pg, d1, ar, d2);
      });
    }
  } else {
    const hintStr = enough
      ? '骰面没有变化，请重新指定目标'
      : chosenDice.length >= needMin
        ? '请点选上方变化参数'
        : `请点选骰面目标（已选 ${chosenDice.length} / ${needMin === needMax ? needMax : `${needMin}~${needMax}`}）`;
    const ht = makeText(hintStr, 17, 0x86ebc0, { bold: true });
    ht.anchor.set(0.5);
    ht.position.set(STAGE_W * 0.5, my + 284);
    layer.addChild(ht);
  }

  const canOk = changed.length > 0;
  const ok = createButton({
    w: 164,
    h: 46,
    label: '确认施法',
    gold: canOk,
    disabled: !canOk,
    fontSize: 17,
    onClick: () => {
      const r = host.engine.castRelic(chosenDice, host.relicParam);
      host.showToast(r.msg, 2.2);
      if (r.ok) {
        soundEngine.sample('spellSound', 0.65, 1.05);
        soundEngine.tick(5, true);
      }
      host.setModal(null);
      host.rebuild();
    },
  });
  ok.position.set(STAGE_W * 0.5 - 176, my + mh - 64);

  const cancel = createButton({
    w: 140,
    h: 46,
    label: '取消',
    fontSize: 16,
    onClick: () => { host.setModal(null); host.rebuild(); },
  });
  cancel.position.set(STAGE_W * 0.5 + 16, my + mh - 64);
  layer.addChild(ok, cancel);
}
