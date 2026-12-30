import type {
  AscendRitualSpec,
  BattleState,
  CalcHandResult,
  CharacterId,
  CharmDef,
  CharmEffect,
  Die,
  DieMarkBonus,
  DieMod,
  ElementType,
  HandEval,
  LuckReward,
  RealmTier,
  RelicDef,
  RunState,
  ScrollDef,
  ShopCharmOffer,
  ShopCurio,
  StageInfo,
  VictoryReceipt,
} from './types';
import { getCharacter } from './characters';
import { getDifficulty } from './difficulties';
import { ENABLE_BOSS_AFFIXES, bossAffixesForStage } from './bosses';
import { rollChance } from './rng';

export const ELEMENTS: ElementType[] = ['金', '木', '水', '火', '土'];

export const POINT = {
  five: ['五同点', 100, 10] as const,
  four: ['四同点', 70, 7] as const,
  full: ['三带二', 45, 4] as const,
  straight: ['顺子', 40, 4] as const,
  trips: ['三同点', 30, 3] as const,
  two: ['两对', 25, 2] as const,
  pair: ['一对', 15, 2] as const,
  high: ['散点', 5, 1] as const,
};

export const ELEM = {
  five: ['五同属性', 70, 6] as const,
  four: ['四同属性', 50, 4] as const,
  full: ['属性三带二', 35, 3] as const,
  all: ['五行齐全', 25, 2] as const,
  trips: ['三同属性', 15, 1] as const,
};

export const CLEAR_STAGE = 40;
export const ENDLESS_WALL_STAGE = 60;

export const FOES = [
  '刀魈', '噬骨犬', '符枪骷', '怨轮尸', '青面夜叉',
  '鸦骨煞', '四臂鬼姬', '玄甲鬼将', '腐腹灯魔', '赤牛鬼王',
];

export const FOE_MOVES = [
  '恶刀斩', '血爪裂', '阴符贯刺', '碾骨冲撞', '碎山震地',
  '黑羽箭雨', '幽火噬魂', '居合血斩', '腐瘴喷吐', '修罗焚天',
];

export const SCENES = [
  '忘川渡口', '百鬼夜市', '悬棺绝壁', '无面神庙',
  '红月荒村', '倒悬天宫', '星陨剑墟', '幽冥鬼殿',
];

export const SPELLS = [
  '飞剑', '御剑阵', '焚天诀', '紫霄雷剑', '太虚止时', '九天剑域', '万剑归墟',
];

export const XUANFU_SPELLS = [
  '灵符破煞', '三清符阵', '离火焚符', '五雷天心符', '太虚镇符', '九宫封魔阵', '万符归墟',
];

export function spellNameFor(charId: CharacterId, tier: number): string {
  const list = charId === 'xuanfu' ? XUANFU_SPELLS : SPELLS;
  return list[tier] ?? list[0];
}

export const GRADES = ['凡品', '灵品', '仙品'] as const;
export const PSEUDO_GRADES = ['伪紫', '伪金', '伪神'] as const;
export const PRICE: [number, number, number] = [16, 21, 26];
export const RELIC_PRICE: [number, number, number] = [14, 19, 25];
export const HEAL_BASE = 14;
export const HEAL_STEP = 3;
export const SLOT_UNLOCK_COST = [5, 8];
export const CHARM_SLOT_UNLOCK_COST = 15;
/** 轨 B：商店每格抽中对应品阶后，直接变异为稀世伪升阶成品的极低概率（凡 4% / 灵 2.5% / 仙 1.5%） */
export const PSEUDO_DIRECT_CHANCE: [number, number, number] = [0.04, 0.025, 0.015];
/** 轨 A：同名重逢「自动留目标骰重摇」炼符配置（凑齐 3 颗指定五行；基础概率 凡 47.75% / 灵 37.32% / 仙 25.09%） */
export const ASCEND_RITUAL_TIER_CFG: Record<0 | 1 | 2, { diceCount: number; targetCount: number; baseRolls: number }> = {
  0: { diceCount: 5, targetCount: 3, baseRolls: 3 },
  1: { diceCount: 6, targetCount: 3, baseRolls: 2 },
  2: { diceCount: 5, targetCount: 3, baseRolls: 2 },
};

export function pseudoPrice(baseCost: number): number {
  return Math.round(baseCost * 2.0);
}

export function charmGradeLabel(tier: 0 | 1 | 2, ascended: boolean): string {
  return ascended ? PSEUDO_GRADES[tier] : GRADES[tier];
}

export function charmSellValue(charmId: number, ascended: boolean): number {
  const base = CHARMS[charmId]?.cost ?? 16;
  return sellValue(ascended ? pseudoPrice(base) : base);
}

export function isCharmAscended(owner: RunState, charmId: number): boolean {
  return (owner.charmMeta?.[charmId]?.level || 0) >= 1;
}

export function resolveOfferAscendEl(offer: ShopCharmOffer): ElementType {
  return offer.ascendEl ?? ELEMENTS[offer.id % ELEMENTS.length];
}

export function ascendRitualSpec(tier: 0 | 1 | 2, targetEl: ElementType, owner: RunState): AscendRitualSpec {
  const cfg = ASCEND_RITUAL_TIER_CFG[tier];
  const luckBonusRolls = effectiveLuck(owner) >= 1 ? 1 : 0;
  return {
    tier,
    diceCount: cfg.diceCount,
    targetCount: cfg.targetCount,
    targetEl,
    baseRolls: cfg.baseRolls,
    luckBonusRolls,
    totalRolls: cfg.baseRolls + luckBonusRolls,
  };
}

/** 精确计算当前摇骰炼符规则的理论数学成功率（仅用于测试与数值校验，界面不直接暴露百分比） */
export function ascendChancePct(tier: 0 | 1 | 2, owner: RunState): number {
  const spec = ascendRitualSpec(tier, '火', owner);
  const q = 1 - Math.pow(0.8, spec.totalRolls);
  const comb = (n: number, k: number) => {
    let r = 1;
    for (let i = 1; i <= k; i++) r = (r * (n - i + 1)) / i;
    return r;
  };
  let prob = 0;
  for (let x = spec.targetCount; x <= spec.diceCount; x++) {
    prob += comb(spec.diceCount, x) * Math.pow(q, x) * Math.pow(1 - q, spec.diceCount - x);
  }
  return Math.round(prob * 10000) / 100;
}

export function nextCharmSlotCost(owner: RunState): number | null {
  return (owner.shopCharmSlots || 3) < 4 ? CHARM_SLOT_UNLOCK_COST : null;
}

export function fmtMult(m: number): string {
  return Number.isInteger(m) ? String(m) : String(+m.toFixed(2));
}

export function fmtHp(hpHalf: number): string {
  const v = hpHalf / 2;
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
}

export function powerOf(total: number): number {
  return total >= 4500 ? 6
    : total >= 2800 ? 5
    : total >= 1800 ? 4
    : total >= 1200 ? 3
    : total >= 750 ? 2
    : total >= 400 ? 1
    : 0;
}

export function basePool(): Die[] {
  return ELEMENTS.flatMap((el) =>
    Array.from({ length: 6 }, (_, k) => ({ id: `${el}-${k + 1}`, el, n: k + 1 })),
  );
}

export function shuffle<T>(arr: T[], rng: () => number = Math.random): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function dieCount(dice: Die[], key: 'n' | 'el'): number {
  if (!dice.length) return 0;
  return Math.max(0, ...dice.map((d) => dice.filter((x) => x[key] === d[key]).length));
}

/**
 * 评估 5 颗手牌（支持堕火魔的万能业火骰 wildEl 自动补全最优五行牌型）
 */
function resolveBestElementEval(hand: Die[]): {
  e: readonly [string, number, number] | null;
  effectiveEls: ElementType[];
} {
  const wildIndices: number[] = [];
  hand.forEach((d, i) => { if (d.wildEl) wildIndices.push(i); });

  const evalFor = (els: ElementType[]): readonly [string, number, number] | null => {
    const ec = ELEMENTS.map((el) => els.filter((v) => v === el).length)
      .filter(Boolean)
      .sort((a, b) => b - a);
    if (ec[0] === 5) return ELEM.five;
    if (ec[0] === 4) return ELEM.four;
    if (ec[0] === 3 && ec[1] === 2) return ELEM.full;
    if (ec.length === 5) return ELEM.all;
    if (ec[0] === 3) return ELEM.trips;
    return null;
  };

  if (wildIndices.length === 0) {
    const els = hand.map((d) => d.el);
    return { e: evalFor(els), effectiveEls: els };
  }

  // 万能骰数量 1..5，选出最高分五行映射（优先五同 > 四同 > 三带二 > 五行齐全 > 三同）
  const rankE = (e: readonly [string, number, number] | null) =>
    !e ? 0 : e[1] * 10 + e[2];

  const fixedEls = hand.filter((d) => !d.wildEl).map((d) => d.el);
  const wCnt = wildIndices.length;

  // 若全部固定骰同属，直接把万能骰全染成该五行（可冲五同/四同/三同）
  let bestE: readonly [string, number, number] | null = null;
  let bestEls = hand.map((d) => d.el);

  const tryAssign = (fill: ElementType[]) => {
    const els = hand.map((d) => d.el);
    wildIndices.forEach((idx, k) => { els[idx] = fill[k] ?? fill[0] ?? '火'; });
    const cand = evalFor(els);
    if (rankE(cand) > rankE(bestE)) {
      bestE = cand;
      bestEls = els;
    }
  };

  // 策略 1：所有万能骰同染成某一种五行
  for (const el of ELEMENTS) {
    tryAssign(Array(wCnt).fill(el));
  }
  // 策略 2：若可凑「五行齐全」，用缺失五行填充万能骰
  const missing = ELEMENTS.filter((el) => !fixedEls.includes(el));
  if (missing.length <= wCnt) {
    tryAssign(missing.concat(Array(wCnt - missing.length).fill(fixedEls[0] ?? '火')));
  }
  // 策略 3：若可凑「属性三带二」，用数量最多的 2 种五行分配
  if (wCnt >= 2) {
    for (const e1 of ELEMENTS) {
      for (const e2 of ELEMENTS) {
        if (e1 === e2) continue;
        tryAssign([e1, ...Array(wCnt - 1).fill(e2)]);
      }
    }
  }

  return { e: bestE, effectiveEls: bestEls };
}

export function scoringIndices(
  hand: Die[],
  pName: string,
  eName: string,
  effectiveEls?: ElementType[],
): number[] {
  const validE = Boolean(eName && eName !== '无有效五行牌型');
  const els = effectiveEls ?? hand.map((d) => d.el);
  const nCnt = (n: number) => hand.filter((d) => d.n === n).length;
  const eCnt = (el: ElementType) => els.filter((v) => v === el).length;
  const out: number[] = [];
  hand.forEach((d, i) => {
    const inP = pName === '顺子' ? true : pName === '散点' ? !validE : nCnt(d.n) >= 2;
    const inE = !validE ? false : (['五行齐全', '属性三带二'].includes(eName) || eCnt(els[i]) >= 3);
    if (inP || inE) out.push(i);
  });
  return out;
}

export function evaluate(hand: Die[]): HandEval | null {
  if (hand.length !== 5) return null;
  const ns = hand.map((x) => x.n).sort((a, b) => a - b);
  const nc = Array.from({ length: 6 }, (_, i) => ns.filter((n) => n === i + 1).length)
    .filter(Boolean)
    .sort((a, b) => b - a);

  let p: readonly [string, number, number];
  if (nc[0] === 5) p = POINT.five;
  else if (nc[0] === 4) p = POINT.four;
  else if (nc[0] === 3 && nc[1] === 2) p = POINT.full;
  else if (ns.join('') === '12345' || ns.join('') === '23456') p = POINT.straight;
  else if (nc[0] === 3) p = POINT.trips;
  else if (nc[0] === 2 && nc[1] === 2) p = POINT.two;
  else if (nc[0] === 2) p = POINT.pair;
  else p = POINT.high;

  const { e, effectiveEls } = resolveBestElementEval(hand);
  const combo = p !== POINT.high && Boolean(e);
  const pScore = p === POINT.high && e ? 0 : p[1];
  const pMult = p === POINT.high && e ? 0 : p[2];
  const eName = e?.[0] ?? '无有效五行牌型';
  const eScore = e?.[1] ?? 0;
  const eMult = e?.[2] ?? 0;
  const bonus = combo ? 2 : 0;
  const pipIndices = scoringIndices(hand, p[0], eName, effectiveEls);
  const pipScore = pipIndices.reduce((sum, i) => sum + hand[i].n, 0);
  const chips = pScore + eScore + pipScore;
  const mult = pMult + eMult + bonus;
  return {
    pName: p[0],
    eName,
    pScore,
    pMult,
    eScore,
    eMult,
    pipScore,
    pipIndices,
    bonus,
    chips,
    mult,
    xMult: 1,
    total: Math.round(chips * mult),
    combo,
  };
}

const EARLY_HP = [900, 1200, 1450, 1650, 1950, 2350, 2250, 2400, 2550, 2750];

/**
 * 终极蓝图关卡表：
 * - 1~36 关：第 1~6 秘境（每境 6 关，第 6/12/18/24/30/36 关为阶段 BOSS）
 * - 37~39 关：第 7 秘境（星陨剑墟 · 终战冲刺）
 * - 40 关：第 8 秘境（幽冥鬼殿 · 终极关底大 BOSS）
 * - 41+ 关：无尽模式（不再刷关底大 BOSS，60 关起指数级难度墙）
 */
export function stageAt(index: number, realm: RealmTier = 0): StageInfo {
  const n = index + 1;
  const diff = getDifficulty(realm);
  const endless = n > CLEAR_STAGE;
  const finalBoss = n === CLEAR_STAGE;
  const stageBoss = !endless && n <= 36 && n % 6 === 0;
  const boss = finalBoss || stageBoss;

  let sceneId: number;
  let chapter: number;
  if (endless) {
    sceneId = 6;
    chapter = 8;
  } else if (finalBoss) {
    sceneId = 7;
    chapter = 7;
  } else if (n >= 37) {
    sceneId = 6;
    chapter = 6;
  } else {
    chapter = Math.floor(index / 6);
    sceneId = Math.min(5, chapter);
  }

  // 阶段 BOSS 强制选用威严大妖（4 青面夜叉 / 9 赤牛鬼王等），第 40 关固定赤牛鬼王
  const foeId = finalBoss
    ? 9
    : stageBoss
      ? (Math.floor(n / 6) % 2 === 1 ? 4 : 9)
      : index % FOES.length;

  const sceneName = endless ? `无尽 · ${SCENES[sceneId]}` : SCENES[sceneId];
  const name = FOES[foeId];
  const move = FOE_MOVES[foeId];

  let baseHp: number;
  if (index < EARLY_HP.length) {
    baseHp = EARLY_HP[index];
  } else if (n <= CLEAR_STAGE) {
    const k = n - 10;
    const lateBoost = realm === 3 && n >= 24 ? (n - 23) * 180 : 0;
    baseHp = 2750 + k * 175 + Math.floor(k / 6) * 320 + Math.floor(k * k * 4.8) + lateBoost;
    if (stageBoss) baseHp *= 1.15;
    if (finalBoss) baseHp *= 1.32;
  } else if (n < ENDLESS_WALL_STAGE) {
    // 41~59 关平滑爬坡
    const k = n - 10;
    baseHp = 2750 + k * 190 + Math.floor(k * k * 5.2);
  } else {
    // 第 60 关起：指数级血量墙（防止无休止玩下去）
    const base59 = 2750 + 49 * 190 + Math.floor(49 * 49 * 5.2);
    const over = n - (ENDLESS_WALL_STAGE - 1);
    baseHp = base59 * Math.pow(1.42, over);
  }

  const hp = Math.round((baseHp * diff.hpScale) / 10) * 10;
  const affixes = ENABLE_BOSS_AFFIXES ? bossAffixesForStage(n, realm, diff.extraBossAffixes) : [];

  return {
    index,
    stageNum: n,
    name,
    foeId,
    move,
    boss,
    finalBoss,
    endless,
    hp,
    sceneId,
    sceneName,
    chapter,
    affixes,
  };
}

export const CHARMS: CharmDef[] = (
  [
    ['双喜临门', 0, '一对 +20 基础点、+1 倍率；两对 +30 基础点、+2 倍率。'],
    ['三花聚顶', 0, '三同点或三带二 +3 倍率；四同点或五同点 +5 倍率。'],
    ['五气朝元', 0, '凑齐金、木、水、火、土时，+30 基础点、+3 倍率。'],
    ['回风符', 0, '每局多 1 次重摇，合计 +1 次。'],
    ['七星剑', 1, '顺子 +30 基础点、+4 倍率；同时触发任意五行牌型时，总倍率再 ×1.4。'],
    ['聚灵葫芦', 1, '同一五行最多有 3、4、5 颗时，分别 +30点+3倍、+60点+6倍、+100点+10倍。'],
    ['藏锋诀', 1, '出牌后留在桌上的 3 颗存骰中有相同点数时，本手总倍率 ×1.4。'],
    ['乘胜追击', 1, '连续触发必杀（单手 ≥1,800，含超必杀），每次独立倍率 +0.15×（上限 ×2）；断必杀或击败 BOSS 后重置。'],
    ['缩地成寸', 2, '五颗点数互不相同按顺子结算；打出顺子时，总倍率 ×2。'],
    ['天地共鸣', 2, '触发复合牌型时，最终总倍率 ×1.5。'],
    ['六阳真火', 0, '计分骰中每有 1 颗 5 点或 6 点，+15 基础点、+1 倍率。'],
    ['聚宝盆', 0, '当前每持有 10 购买点，出手 +2 倍率（最高 +10 倍率）。'],
    ['双修功', 1, '每次打出两对永久 +1 倍率（仅两对生效，含借假修真）；若中途打出其他牌型，累积倍率减半。'],
    ['阴阳合璧', 1, '打出的 5 颗骰子全为奇数或全为偶数时，+50 基础点、+8 倍率。'],
    ['一元复始', 1, '打出属性三带二、四同属性或五同属性时，总倍率 ×1.5。'],
    ['万法归宗', 1, '打出三带二时总倍率 ×1.5；四同点或五同点时总倍率 ×2。'],
    ['借假修真', 2, '打出两对时，直接按三带二结算。'],
    ['五行归一', 2, '手牌凑出 3 颗同五行按四同属性结算，4 颗同五行按五同属性结算；打出五同属性时总倍率 ×1.5。'],
    // 终极版气运 & 抗性体系新符（IDs 18..20）
    ['紫气东来', 1, '全局气运 +1（所有正向概率分子 +1，如 1/4→2/4、1/2→必中）。'],
    ['孤注一掷', 2, '每次出手 1/3 概率（受气运加成）触发天雷绝杀，总倍率 ×3！', [1, 3]],
    ['清心铃', 0, '道心抗性 +30%，免疫 BOSS 负面反赚 +3 购买点；满血出手时 +25 基础点、+2 倍率。'],
  ] as Array<[string, 0 | 1 | 2, string, [number, number]?]>
).map(([name, tier, desc, chance], id) => ({
  id,
  name,
  tier,
  cost: PRICE[tier],
  desc,
  chance,
}));

export const CHARM_ASCENDED_DESC: Record<number, string> = {
  0: '一对 +30 基础点、+2 倍率；两对 +45 基础点、+3 倍率。',
  1: '三同点或三带二 +4 倍率；四同点或五同点 +7 倍率。',
  2: '凑齐金、木、水、火、土时，+45 基础点、+4 倍率。',
  3: '每局多 2 次重摇，合计 +2 次。',
  4: '顺子 +45 基础点、+5 倍率；同时触发任意五行牌型时，总倍率再 ×1.55。',
  5: '同一五行最多有 3、4、5 颗时，分别 +40点+4倍、+80点+8倍、+130点+13倍。',
  6: '出牌后留在桌上的 3 颗存骰中有相同点数时，本手总倍率 ×1.6。',
  7: '连续触发必杀（单手 ≥1,800，含超必杀），每次独立倍率 +0.18×（上限 ×2.25）；断必杀或击败 BOSS 后重置。',
  8: '五颗点数互不相同按顺子结算；打出顺子时，总倍率 ×2.35。',
  9: '触发复合牌型时，最终总倍率 ×1.75。',
  10: '计分骰中每有 1 颗 5 点或 6 点，+25 基础点、+1 倍率。',
  11: '当前每持有 10 购买点，出手 +2 倍率（最高 +14 倍率）。',
  12: '每次打出两对永久 +1 倍率（含借假修真），生效时额外固定 +4 倍率；若中途打出其他牌型，累积倍率减半。',
  13: '打出的 5 颗骰子全为奇数或全为偶数时，+70 基础点、+11 倍率。',
  14: '打出属性三带二、四同属性或五同属性时，总倍率 ×1.7。',
  15: '打出三带二时总倍率 ×1.7；四同点或五同点时总倍率 ×2.3。',
  16: '打出两对时直接按三带二结算，且本手总倍率 ×1.25。',
  17: '手牌凑出 3 颗同五行按四同属性结算，4 颗同五行按五同属性结算；打出五同属性时总倍率 ×1.8。',
  18: '全局气运 +2（所有正向概率分子 +2）。',
  19: '每次出手 1/3 概率（受气运加成）触发天雷绝杀，总倍率 ×3.6！',
  20: '道心抗性 +40%，免疫 BOSS 负面反赚 +4 购买点；满血出手时 +35 基础点、+3 倍率。',
};

export function charmDisplayDesc(id: number, ascended: boolean): string {
  return ascended ? (CHARM_ASCENDED_DESC[id] ?? CHARMS[id]?.desc ?? '') : (CHARMS[id]?.desc ?? '');
}

export const SCROLLS: ScrollDef[] = (
  [
    ['双生卷', 12, { 一对: [10, 1], 两对: [15, 1] }],
    ['步罡卷', 13, { 顺子: [20, 2] }],
    ['五行卷', 13, { 五行齐全: [15, 2] }],
    ['聚星卷', 14, { 三同点: [15, 1], 四同点: [25, 2], 五同点: [30, 2] }],
    ['两仪卷', 14, { 三带二: [20, 2], 属性三带二: [20, 2] }],
    ['归元卷', 15, { 三同属性: [15, 1], 四同属性: [25, 2], 五同属性: [30, 2] }],
  ] as Array<[string, number, Record<string, [number, number]>]>
).map(([name, cost, boost], id) => ({
  id,
  name,
  cost,
  boost,
  summary: Object.entries(boost)
    .map(([key, [c, m]]) => `${key} +${c}点 +${m}倍`)
    .join('、'),
}));

export const RELICS: RelicDef[] = (
  [
    ['双生骰', 1, '复制另 1 颗的点数，改后带「玄」印（+25点 +3倍）。', '自选五行入池 1 颗 6点「玄」灵骰（+25点 +3倍）', { n: 6, mark: '玄', chooseEl: true }],
    ['聚星骰', 2, '翻转 1~3 颗（1↔6、2↔5、3↔4），每颗带强术 +3倍。', '自选五行入池 1 颗 6点「仙」灵骰（独立 ×1.5）', { n: 6, mark: '仙', chooseEl: true }],
    ['两仪骰', 0, '交换 2 颗的点数，五行不变（2 颗均带术 +2倍）。', '自选五行入池 1 颗 5点「术」灵骰（计分 +2倍）', { n: 5, mark: '术', chooseEl: true }],
    ['步罡骰', 0, '指定 1 颗点数 +1 或 -1（带术 +2倍）。', '自选五行与 3/4 点入池 1 颗「术」灵骰（+2倍）', { n: 3, mark: '术', chooseEl: true, chooseN: [3, 4] }],
    ['五行骰', 1, '将 1~2 颗的五行改为指定属性（均带术 +2倍）。', '自选五行与 1~6 点入池 1 颗「玄」灵骰（+25点 +3倍）', { n: 5, mark: '玄', chooseEl: true, chooseN: [1, 2, 3, 4, 5, 6] }],
    ['归元骰', 2, '前 2 颗五行同第 3 颗，且第 1 颗点数同步第 3 颗。', '自选五行与 1~6 点入池 1 颗「仙」灵骰（独立 ×1.5）', { n: 6, mark: '仙', chooseEl: true, chooseN: [1, 2, 3, 4, 5, 6] }],
  ] as Array<[string, 0 | 1 | 2, string, string, RelicDef['refineSpec']]>
).map(([name, tier, spell, refineDesc, refineSpec], id) => ({
  id,
  name,
  tier,
  cost: RELIC_PRICE[tier],
  spell,
  refineDesc,
  refineSpec,
}));

export function healCost(owner: RunState): number {
  return HEAL_BASE + (owner.heals || 0) * HEAL_STEP;
}

export function sellValue(cost: number): number {
  return Math.floor(cost / 2);
}

export function nextSlotCost(owner: RunState): number | null {
  return owner.shopSlots < 5 ? SLOT_UNLOCK_COST[owner.shopSlots - 3] : null;
}

export function effectiveLuck(owner: RunState): number {
  const ch = getCharacter(owner.characterId);
  let luckVal = ch.baseLuck + (owner.bonusLuck || 0);
  if (owner.characterId === 'tianji' && owner.realm >= 3) luckVal += 1; // 化神天机卦气运+2
  if (owner.charms.includes(18)) luckVal += isCharmAscended(owner, 18) ? 2 : 1; // 紫气东来（伪金 +2）
  return luckVal;
}

export function realmResist(characterId: CharacterId, realm: RealmTier, bonus = 0): number {
  const base = getCharacter(characterId).baseResist + bonus;
  if (characterId !== 'xuanfu' || realm === 0) return base;
  return Math.max(base, realm >= 3 ? 0.5 : 0.35);
}

export function effectiveResist(owner: RunState): number {
  let res = realmResist(owner.characterId, owner.realm, owner.bonusResist || 0);
  if (owner.charms.includes(20)) res += isCharmAscended(owner, 20) ? 0.4 : 0.3; // 清心铃（伪紫 +40%）
  return Math.min(0.85, res);
}

export function freshRun(
  characterId: RunState['characterId'] = 'xuanfu',
  realm: RealmTier = 0,
): RunState {
  const ch = getCharacter(characterId);
  const openingChoices = charmChoices([], 3);
  return {
    characterId,
    realm,
    hpHalf: ch.baseMaxHpHalf,
    maxHpHalf: ch.baseMaxHpHalf,
    coins: 0,
    charms: [],
    charmMeta: {},
    bag: null,
    levels: [0, 0, 0, 0, 0, 0],
    heals: 0,
    shuangxiu: 0,
    chengsheng: 0,
    shopSlots: 3,
    shopCharmSlots: 3,
    extraDice: [],
    burnedDieIds: [],
    elemBonusChips: { 金: 0, 木: 0, 水: 0, 火: 0, 土: 0 },
    nextDieId: 1,
    bestHit: 0,
    quenchPity: 0,
    bonusLuck: 0,
    bonusResist: 0,
    speedStreak: 0,
    immuneCount: 0,
    luckHitStreak: 0,
    maxLuckHitStreak: 0,
    damageTakenTotal: 0,
    stageIndex: 0,
    shop: null,
    pickedOpening: false,
    openingChoices,
    clearedMain: false,
  };
}

export function runPool(owner: RunState): Die[] {
  const burned = new Set(owner.burnedDieIds || []);
  const base = basePool()
    .filter((d) => !burned.has(d.id))
    .map((d) => ({
      ...d,
      bonusChips: owner.elemBonusChips?.[d.el] || 0,
    }));
  const extra = (owner.extraDice || [])
    .filter((d) => !burned.has(d.id))
    .map((d) => ({
      ...d,
      bonusChips: (d.bonusChips || 0) + (owner.elemBonusChips?.[d.el] || 0),
    }));
  return base.concat(extra);
}

export function makeSpiritDie(
  relicId: number,
  owner: RunState,
  chosenEl?: ElementType,
  chosenN?: number,
): Die {
  const q = RELICS[relicId];
  const sp = q.refineSpec;
  const el = chosenEl && ELEMENTS.includes(chosenEl)
    ? chosenEl
    : ELEMENTS[Math.floor(Math.random() * ELEMENTS.length)];
  const n = sp.chooseN && chosenN !== undefined && sp.chooseN.includes(chosenN)
    ? chosenN
    : Array.isArray(sp.n)
      ? sp.n[Math.floor(Math.random() * sp.n.length)]
      : sp.n;
  const seq = owner.nextDieId || 1;
  return { id: `灵-${seq}`, el, n, mark: sp.mark, origin: q.name };
}

export function boosted(key: string, owner: RunState): [number, number] {
  return SCROLLS.reduce<[number, number]>(
    ([c, m], q) => {
      const b = q.boost[key];
      const lv = owner.levels[q.id] || 0;
      return b && lv ? [c + lv * b[0], m + lv * b[1]] : [c, m];
    },
    [0, 0],
  );
}

export function effectLabel(e: { label?: string; addChips?: number; addMult?: number; xMult?: number }): string {
  if (e.label) return e.label;
  const parts: string[] = [];
  if (e.addChips) parts.push(`+${e.addChips}点`);
  if (e.addMult) parts.push(`+${e.addMult}倍`);
  if (e.xMult && e.xMult !== 1) parts.push(`×${fmtMult(e.xMult)}`);
  return parts.join(' ');
}

export function dieMarkBonus(d: Die): DieMarkBonus {
  let addChips = d.bonusChips || 0;
  let addMult = 0;
  let xMult = 1;
  const apply = (m: string) => {
    if (m === '术') addMult += 2;
    else if (m === '强术') addMult += 3;
    else if (m === '玄') { addChips += 25; addMult += 3; }
    else if (m === '仙') xMult = +(xMult * 1.5).toFixed(4);
  };
  if (d.mark) apply(d.mark);
  if (d.tempMark) apply(d.tempMark);
  else if (d.altered) apply('术');
  return { addChips, addMult, xMult, has: Boolean(addChips || addMult || xMult !== 1) };
}

export function chengshengMult(stacks: number, lvBonus = 0): number {
  if (stacks <= 0) return 1;
  const asc = lvBonus >= 1;
  const cap = asc ? 2.25 : 2;
  const step = asc ? 0.18 : 0.15;
  return Math.min(cap, +(1 + stacks * step).toFixed(2));
}

export interface CalcHandOptions {
  elapsedMs?: number;
  rng?: () => number;
  previewOnly?: boolean;
  /** 藏锋诀（方案 A）：出牌后留在桌上的 3 颗存骰是否含有相同点数 */
  remainingPair?: boolean;
}

export function calcHand(
  dice: Die[],
  owner: RunState,
  state: Pick<
    BattleState,
    'prev' | 'chain' | 'pair' | 'used' | 'bloodBurnedThisHand' | 'activeDebuffs' | 'suppressedEl' | 'sealedCharmIndex'
  >,
  opts?: CalcHandOptions,
): CalcHandResult {
  const baseEval = evaluate(dice);
  if (!baseEval) throw new Error('calcHand requires exactly 5 dice');
  const r: HandEval = { ...baseEval };

  const rng = opts?.rng ?? Math.random;
  const elapsedMs = opts?.elapsedMs;
  const speedTier: 0 | 1 | 2 =
    owner.characterId === 'lingguang' && elapsedMs !== undefined
      ? (elapsedMs <= 3000 ? 2 : elapsedMs <= 5000 ? 1 : 0)
      : 0;
  const ignoreBossSuppress =
    owner.characterId === 'lingguang' && owner.realm >= 2 && speedTier === 2;

  // 若 BOSS 封印了某张符箓，则过滤之（元婴灵光刃 3 秒疾斩破障可无视封印）
  const activeCharms = owner.charms.filter((_, idx) =>
    ignoreBossSuppress || state.sealedCharmIndex !== idx,
  );

  const effects: CharmEffect[] = [];
  const rawPName = r.pName;

  if (activeCharms.includes(8) && r.pName === '散点') {
    r.pName = '顺子';
    r.pScore = POINT.straight[1];
    r.pMult = POINT.straight[2];
    effects.push({ id: 8, addChips: 0, addMult: 0, xMult: 1, label: '化作顺子', kind: 'charm' });
  }
  if (activeCharms.includes(16) && r.pName === '两对') {
    r.pName = '三带二';
    r.pScore = POINT.full[1];
    r.pMult = POINT.full[2];
    effects.push({ id: 16, addChips: 0, addMult: 0, xMult: 1, label: '化作三带二', kind: 'charm' });
  }
  if (activeCharms.includes(17)) {
    if (r.eName === '三同属性' || r.eName === '属性三带二') {
      r.eName = '四同属性';
      r.eScore = ELEM.four[1];
      r.eMult = ELEM.four[2];
      effects.push({ id: 17, addChips: 0, addMult: 0, xMult: 1, label: '化作四同', kind: 'charm' });
    } else if (r.eName === '四同属性') {
      r.eName = '五同属性';
      r.eScore = ELEM.five[1];
      r.eMult = ELEM.five[2];
      effects.push({ id: 17, addChips: 0, addMult: 0, xMult: 1, label: '化作五同', kind: 'charm' });
    }
  }
  if (effects.length) {
    const hasE = r.eName !== '无有效五行牌型';
    r.combo = r.pName !== '散点' && hasE;
    r.bonus = r.combo ? 2 : 0;
    r.pipIndices =
      r.pName === '顺子' || r.pName === '三带二' || r.eName === '五同属性'
        ? [0, 1, 2, 3, 4]
        : scoringIndices(dice, r.pName, r.eName);
    r.pipScore = r.pipIndices.reduce((sum, i) => sum + dice[i].n, 0);
  }

  const [bpC, bpM] = boosted(r.pName, owner);
  const [beC, beM] = boosted(r.eName, owner);
  r.pScore += bpC;
  r.pMult += bpM;
  r.eScore += beC;
  r.eMult += beM;

  let markChips = 0;
  let markMult = 0;
  let markXMult = 1;
  const dieBonuses: Record<number, DieMarkBonus> = {};
  for (const i of r.pipIndices) {
    const b = dieMarkBonus(dice[i]);
    if (b.has) {
      dieBonuses[i] = b;
      markChips += b.addChips;
      markMult += b.addMult;
      if (b.xMult > 1) markXMult = +(markXMult * b.xMult).toFixed(4);
    }
  }
  const spellMult = markMult;
  const chain = r.pName !== '散点' && state.prev === r.pName ? Math.min(3, state.chain + 1) : 0;
  const top = dieCount(dice, 'el');
  const highPips = r.pipIndices.filter((i) => dice[i].n >= 5).length;
  const allOdd = dice.every((d) => d.n % 2 === 1);
  const allEven = dice.every((d) => d.n % 2 === 0);
  const hasActiveShuangxiu = activeCharms.includes(12);
  const grewShuangxiu = hasActiveShuangxiu && rawPName === '两对';
  const prevShuangxiu = owner.shuangxiu || 0;
  const nextShuangxiu = !hasActiveShuangxiu
    ? prevShuangxiu
    : grewShuangxiu
      ? prevShuangxiu + 1
      : Math.floor(prevShuangxiu / 2);

  const luckVal = effectiveLuck(owner);
  const cangfengReady = opts?.remainingPair ?? state.pair;
  const rawEffects: CharmEffect[] = [];

  for (const id of activeCharms) {
    const asc = (owner.charmMeta?.[id]?.level || 0) >= 1; // 伪升阶（凡→伪紫 / 紫→伪金 / 金→伪神红）
    let addChips = 0;
    let addMult = 0;
    let xMult = 1;
    let label = '';
    switch (id) {
      case 0:
        if (r.pName === '一对') { addChips = asc ? 30 : 20; addMult = asc ? 2 : 1; }
        else if (r.pName === '两对') { addChips = asc ? 45 : 30; addMult = asc ? 3 : 2; }
        break;
      case 1:
        if (['三同点', '三带二'].includes(r.pName)) addMult = asc ? 4 : 3;
        else if (['四同点', '五同点'].includes(r.pName)) addMult = asc ? 7 : 5;
        break;
      case 2:
        if (r.eName === '五行齐全') { addChips = asc ? 45 : 30; addMult = asc ? 4 : 3; }
        break;
      case 4:
        if (r.pName === '顺子') {
          addChips = asc ? 45 : 30;
          addMult = asc ? 5 : 4;
          if (r.eName !== '无有效五行牌型') xMult = asc ? 1.55 : 1.4;
        }
        break;
      case 5:
        if (top >= 3) {
          addChips = (asc ? [0, 0, 0, 40, 80, 130] : [0, 0, 0, 30, 60, 100])[top];
          addMult = (asc ? [0, 0, 0, 4, 8, 13] : [0, 0, 0, 3, 6, 10])[top];
        }
        break;
      case 6:
        if (cangfengReady) xMult = asc ? 1.6 : 1.4;
        break;
      case 7: {
        const csStacks = owner.chengsheng || 0;
        if (csStacks > 0) xMult = chengshengMult(csStacks, asc ? 1 : 0);
        break;
      }
      case 8:
        if (r.pName === '顺子') xMult = asc ? 2.35 : 2;
        break;
      case 9:
        if (r.combo) xMult = asc ? 1.75 : 1.5;
        break;
      case 10:
        if (highPips) { addChips = highPips * (asc ? 25 : 15); addMult = highPips; }
        break;
      case 11:
        addMult = Math.min(asc ? 14 : 10, Math.floor((owner.coins || 0) / 10) * 2);
        break;
      case 12:
        if (r.pName === '两对' || rawPName === '两对') addMult = nextShuangxiu + (asc ? 4 : 0);
        break;
      case 13:
        if (allOdd || allEven) { addChips = asc ? 70 : 50; addMult = asc ? 11 : 8; }
        break;
      case 14:
        if (['属性三带二', '四同属性', '五同属性'].includes(r.eName)) xMult = asc ? 1.7 : 1.5;
        break;
      case 15:
        if (r.pName === '三带二') xMult = asc ? 1.7 : 1.5;
        else if (['四同点', '五同点'].includes(r.pName)) xMult = asc ? 2.3 : 2;
        break;
      case 16:
        if (asc && rawPName === '两对') xMult = 1.25;
        break;
      case 17:
        if (r.eName === '五同属性') xMult = asc ? 1.8 : 1.5;
        break;
      case 19:
        // 孤注一掷：1/3 概率（受气运加成）独立 ×3（伪神红 ×3.6）
        if (!opts?.previewOnly) {
          const ev = rollChance(1, 3, 'luck', { luckBonus: luckVal, rng });
          if (ev.hit) {
            xMult = asc ? 3.6 : 3;
            label = `机缘命中(${ev.label}) ×${fmtMult(xMult)}`;
          }
        }
        break;
      case 20:
        if (owner.hpHalf >= owner.maxHpHalf) {
          addChips = asc ? 35 : 25;
          addMult = asc ? 3 : 2;
        }
        break;
    }
    if (addChips || addMult || xMult !== 1) {
      const ef: CharmEffect = {
        id,
        addChips,
        addMult,
        xMult,
        label: label || effectLabel({ addChips, addMult, xMult }),
        kind: id === 19 ? 'luck' : 'charm',
      };
      rawEffects.push(ef);
    }
  }

  // ===== 角色专属技能与进化加成 =====
  if (owner.characterId === 'xuanfu') {
    if (owner.realm >= 3 && state.used === 0) {
      rawEffects.push({
        id: -1,
        name: '万法归道',
        addChips: 0,
        addMult: 0,
        xMult: 1.35,
        label: '首手 ×1.35',
        kind: 'character',
      });
    }
  } else if (owner.characterId === 'lingguang') {
    if (speedTier > 0) {
      const xm = speedTier === 2 ? (owner.realm >= 2 ? 2.0 : 1.8) : 1.5;
      rawEffects.push({
        id: -2,
        name: speedTier === 2 ? '瞬光疾斩' : '灵光速斩',
        addChips: 0,
        addMult: 0,
        xMult: xm,
        label: (speedTier === 2 ? '3秒疾斩 ' : '5秒速斩 ') + `×${fmtMult(xm)}`,
        kind: 'character',
      });
      if (owner.realm >= 1) {
        const stacks = Math.min(5, (owner.speedStreak || 0) + 1);
        rawEffects.push({
          id: -3,
          name: '连斩疾风',
          addChips: stacks * 20,
          addMult: stacks,
          xMult: 1,
          label: `${stacks}连斩 +${stacks * 20}点 +${stacks}倍`,
          kind: 'character',
        });
        if (owner.realm >= 3 && stacks >= 5) {
          rawEffects.push({
            id: -4,
            name: '太虚光影',
            addChips: 0,
            addMult: 0,
            xMult: 1.5,
            label: '满连斩 ×1.5',
            kind: 'character',
          });
        }
      }
    }
  } else if (owner.characterId === 'tianji') {
    if (owner.realm >= 1 && !opts?.previewOnly) {
      const ev = rollChance(1, 4, 'luck', { luckBonus: luckVal, rng });
      if (ev.hit) {
        rawEffects.push({
          id: -5,
          name: '天降鸿运',
          addChips: owner.realm >= 3 ? 30 : 0,
          addMult: 0,
          xMult: 2,
          label: `鸿运(${ev.label}) ×2`,
          kind: 'luck',
        });
      }
    }
  } else if (owner.characterId === 'fenlu') {
    if (owner.realm >= 2) {
      const burnedCount = owner.burnedDieIds?.length || 0;
      const multAdd = Math.floor(burnedCount / 2) * 2;
      if (multAdd > 0) {
        rawEffects.push({
          id: -6,
          name: '精纯丹池',
          addChips: 0,
          addMult: multAdd,
          xMult: 1,
          label: `炼池 +${multAdd}倍`,
          kind: 'character',
        });
      }
    }
    if (owner.realm >= 3 && (r.pName === '五同点' || r.eName === '五同属性')) {
      rawEffects.push({
        id: -7,
        name: '九转金丹',
        addChips: 0,
        addMult: 0,
        xMult: 2,
        label: '丹雷 ×2',
        kind: 'character',
      });
    }
  } else if (owner.characterId === 'duohuo') {
    if (state.bloodBurnedThisHand) {
      const xm = owner.realm >= 3 ? 2.5 : 2.0;
      rawEffects.push({
        id: -8,
        name: '燃血祭魔',
        addChips: 0,
        addMult: 0,
        xMult: xm,
        label: `燃血 ×${fmtMult(xm)}`,
        kind: 'character',
      });
    }
    if (owner.realm >= 1) {
      const lostFullBars = Math.floor((owner.maxHpHalf - owner.hpHalf) / 2);
      if (lostFullBars > 0) {
        rawEffects.push({
          id: -9,
          name: '浴血狂澜',
          addChips: 0,
          addMult: lostFullBars * 4,
          xMult: 1,
          label: `浴血 +${lostFullBars * 4}倍`,
          kind: 'character',
        });
      }
    }
    if (owner.realm >= 2 && state.activeDebuffs > 0) {
      const xm = +Math.pow(1.35, Math.min(3, state.activeDebuffs)).toFixed(2);
      rawEffects.push({
        id: -10,
        name: '吞障化焰',
        addChips: 0,
        addMult: 0,
        xMult: xm,
        label: `逆障 ×${fmtMult(xm)}`,
        kind: 'character',
      });
    }
  }

  const rank = (e: CharmEffect) => (e.xMult > 1 ? (e.addMult || e.addChips ? 1 : 2) : 0);
  rawEffects.sort((a, b) => rank(a) - rank(b));
  effects.push(...rawEffects);

  let chips = r.pScore + r.eScore;
  let mult = r.pMult + r.eMult + r.bonus;
  let xMult = 1;

  for (const i of r.pipIndices) {
    chips += dice[i].n;
    const b = dieBonuses[i];
    if (b) {
      chips += b.addChips;
      mult += b.addMult;
      if (b.xMult > 1) {
        mult = +(mult * b.xMult).toFixed(4);
        xMult = +(xMult * b.xMult).toFixed(4);
      }
    }
  }
  for (const e of effects) {
    chips += e.addChips;
    mult += e.addMult;
    if (e.xMult > 1) {
      mult = +(mult * e.xMult).toFixed(4);
      xMult = +(xMult * e.xMult).toFixed(4);
    }
  }

  // BOSS 压制结算（若未被灵光刃 3 秒剑气破障）
  let bossReduced: string | undefined;
  if (!ignoreBossSuppress && state.suppressedEl) {
    const supCount = dice.filter((d) => d.el === state.suppressedEl && !d.wildEl).length;
    if (supCount >= 2) {
      chips = Math.max(10, Math.round(chips * 0.75));
      mult = Math.max(1, +(mult * 0.5).toFixed(2));
      bossReduced = `五行断脉（${state.suppressedEl}行压制 · 倍率减半）`;
    }
  }

  mult = +mult.toFixed(2);
  let total = Math.round(chips * mult);
  if (!ignoreBossSuppress && state.prev && state.prev === r.pName && r.pName !== '散点') {
    // 若 BOSS 有禁复无常词条，则由 engine 传入判断，这里先保留纯净算分，engine 统一扣减并写 bossReduced
  }

  return {
    ...r,
    dieBonuses,
    markChips,
    markMult,
    markXMult,
    spellMult,
    chain,
    nextShuangxiu,
    grewShuangxiu,
    effects,
    chips,
    mult,
    xMult,
    total,
    speedTier,
    bossReduced,
  };
}

export function luck(dice: Die[], owner?: RunState, rng: () => number = Math.random): LuckReward {
  const rewards: Array<[string, number]> = [];
  const hit = new Set<string>();
  if (dice.length >= 3) {
    for (const [field, label] of [['n', '点'], ['el', '行']] as const) {
      const counts = new Map<string | number, number>();
      for (const d of dice) counts.set(d[field], (counts.get(d[field]) || 0) + 1);
      const n = Math.max(0, ...counts.values());
      if (n >= 3) {
        rewards.push([`${['', '', '', '三', '四', '五'][n]}同${label}`, n === 5 ? 8 : n === 4 ? 4 : 2]);
        for (const d of dice) if (counts.get(d[field]) === n) hit.add(d.id);
      }
    }
    if (dice.length === 5 && dieCount(dice, 'el') === 1) {
      rewards.push(['五行齐全', 4]);
      for (const d of dice) hit.add(d.id);
    }
  }
  const baseValue = rewards.reduce((a, x) => a + x[1], 0);
  let charBonus = 0;
  if (baseValue > 0 && owner?.characterId === 'xuanfu') {
    charBonus = owner.realm >= 1 ? 3 : 2;
    if (owner.realm >= 3) {
      const ev = rollChance(1, 2, 'luck', { luckBonus: effectiveLuck(owner), rng });
      if (ev.hit) charBonus += baseValue;
    }
  }
  return {
    names: rewards.map((x) => x[0]).join(' · '),
    value: baseValue + charBonus,
    baseValue,
    charBonus,
    ids: [...hit],
    items: rewards,
  };
}

export function victory(
  hpHalf: number,
  maxHpHalf: number,
  boss: boolean,
  realm: RealmTier = 0,
): VictoryReceipt {
  const diff = getDifficulty(realm);
  const base = Math.max(4, 7 + (boss ? 0 : diff.stageCoinDelta));
  const fullHp = Math.floor(hpHalf / 2);
  const bonus = Math.max(0, fullHp - 2);
  const bossBonus = boss ? 6 : 0;
  const nextHpHalf = Math.min(maxHpHalf, hpHalf + diff.winHealHalf);
  return {
    base,
    bonus,
    bossBonus,
    nextHpHalf,
    healedHalf: nextHpHalf - hpHalf,
  };
}

export function charmChoices(owned: number[], count = 3, rng: () => number = Math.random): number[] {
  // 未开启 BOSS 负面词条时隐藏「清心铃」(id=20)，避免抽到无用死符
  const left = CHARMS.filter((c) => !owned.includes(c.id) && (ENABLE_BOSS_AFFIXES || c.id !== 20));
  const picked: number[] = [];
  while (picked.length < count && left.length) {
    const tiers = ([0, 1, 2] as const).filter((k) => left.some((c) => c.tier === k));
    const w = [55, 35, 10];
    let x = rng() * tiers.reduce<number>((sum, k) => sum + w[k], 0);
    const tier = tiers.find((k) => (x -= w[k]) < 0) ?? tiers[0];
    const pool = shuffle(left.filter((c) => c.tier === tier), rng);
    const card = pool[0];
    left.splice(left.indexOf(card), 1);
    picked.push(card.id);
  }
  return picked;
}

/**
 * 黑市双轨符箓货架生成：
 * - 允许已持有且未升品的符箓自然随机重逢（不额外加权）；已升过品（伪紫/伪金/伪神红）的符箓不再刷出
 * - 每格抽定基础符箓后，无论是否持有，按品阶做一次极低概率的「伪升阶成品」判定（凡 8% / 紫 5% / 金 3%），售价 ×1.5
 */
export function shopCharmOffers(
  owner: RunState,
  count: number,
  enableStickers: boolean,
  excludeIds: number[] = [],
  rng: () => number = Math.random,
): ShopCharmOffer[] {
  const left = CHARMS.filter(
    (c) =>
      (ENABLE_BOSS_AFFIXES || c.id !== 20) &&
      !excludeIds.includes(c.id) &&
      !(owner.charms.includes(c.id) && isCharmAscended(owner, c.id)),
  );
  const out: ShopCharmOffer[] = [];
  while (out.length < count && left.length) {
    const tiers = ([0, 1, 2] as const).filter((k) => left.some((c) => c.tier === k));
    const w = [55, 35, 10];
    let x = rng() * tiers.reduce<number>((sum, k) => sum + w[k], 0);
    const tier = tiers.find((k) => (x -= w[k]) < 0) ?? tiers[0];
    const pool = shuffle(left.filter((c) => c.tier === tier), rng);
    const card = pool[0];
    left.splice(left.indexOf(card), 1);

    const ascended = rng() < PSEUDO_DIRECT_CHANCE[card.tier];
    const isDuplicateOwned = owner.charms.includes(card.id);
    const ascendEl = ELEMENTS[Math.floor(rng() * ELEMENTS.length)];
    let sticker: 'eternal' | 'fleeting' | undefined;
    let price = ascended ? pseudoPrice(card.cost) : card.cost;
    if (enableStickers && !ascended && !isDuplicateOwned && rng() < 0.25) {
      sticker = rng() < 0.5 ? 'eternal' : 'fleeting';
      price = Math.max(10, price - 4);
    }
    out.push({ id: card.id, sold: false, ascended: ascended || undefined, ascendEl, sticker, price });
  }
  return out;
}

export function curioChoices(
  count: number,
  exclude: Array<{ kind: 'scroll' | 'relic'; id: number }> = [],
  rng: () => number = Math.random,
): ShopCurio[] {
  const pool = [
    ...SCROLLS.map((q) => ({ kind: 'scroll' as const, id: q.id, w: 24 })),
    ...RELICS.map((q) => ({ kind: 'relic' as const, id: q.id, w: [22, 16, 10][q.tier] })),
  ].filter((x) => !exclude.some((e) => e.kind === x.kind && e.id === x.id));
  const out: ShopCurio[] = [];
  while (out.length < count && pool.length) {
    let x = rng() * pool.reduce((s, o) => s + o.w, 0);
    const pick = pool.find((o) => (x -= o.w) < 0) ?? pool[0];
    pool.splice(pool.indexOf(pick), 1);
    out.push({ kind: pick.kind, id: pick.id, sold: false });
  }
  return out;
}

export function transformDice(kind: number, targets: Die[], param?: number | ElementType): Record<string, DieMod> {
  const [a, b, c] = targets;
  const result: Record<string, DieMod> = {};
  switch (kind) {
    case 0:
      if (a && b) result[a.id] = { n: b.n, tempMark: '玄' };
      break;
    case 1:
      for (const d of targets) result[d.id] = { n: 7 - d.n, tempMark: '强术' };
      break;
    case 2:
      if (a && b) {
        result[a.id] = { n: b.n, tempMark: '术' };
        result[b.id] = { n: a.n, tempMark: '术' };
      }
      break;
    case 3:
      if (a && typeof param === 'number' && a.n + param >= 1 && a.n + param <= 6) {
        result[a.id] = { n: a.n + param, tempMark: '术' };
      }
      break;
    case 4:
      if (typeof param === 'string' && ELEMENTS.includes(param as ElementType)) {
        for (const d of targets) result[d.id] = { el: param as ElementType, tempMark: '术' };
      }
      break;
    case 5:
      if (a && b && c) {
        result[a.id] = { el: c.el, n: c.n, tempMark: '术' };
        result[b.id] = { el: c.el, tempMark: '术' };
      }
      break;
  }
  for (const d of targets) {
    const m = result[d.id];
    if (!m) continue;
    const changed = ('n' in m && m.n !== d.n) || ('el' in m && m.el !== d.el);
    if (!changed) delete result[d.id];
  }
  return result;
}
