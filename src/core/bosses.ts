import type { BossAffixDef, BossAffixId, ElementType, RealmTier } from './types';

/** 独立开启 BOSS 负面词条（配合进场图文弹窗与血条左侧「！」重看按钮） */
export const ENABLE_BOSS_AFFIXES = true;

export const BOSS_AFFIXES: Record<BossAffixId, BossAffixDef> = {
  elem_suppress: {
    id: 'elem_suppress',
    name: '五行断脉',
    shortTag: '断脉',
    desc: '本局压制指定五行：一手出骰中含 2 颗及以上被压制属性时，基础点降至 75% 且倍率减半。',
    baseChance: [1, 1],
  },
  dark_mist: {
    id: 'dark_mist',
    name: '幽冥黑气',
    shortTag: '黑气',
    desc: '每轮新骰各有概率燃起黑焰、点数化作跳动马赛克（保留五行边框；出手揭晓，重摇可洗去）。',
    baseChance: [1, 3],
  },
  ink_veil: {
    id: 'ink_veil',
    name: '墨煞吞行',
    shortTag: '墨煞',
    desc: '每轮新骰各有概率化作黑焰墨骰、隐去五行属性（保留纯白点数；出手揭晓，重摇可洗去）。',
    baseChance: [1, 3],
  },
  heavy_strike: {
    id: 'heavy_strike',
    name: '破甲重击',
    shortTag: '重击1.5',
    desc: 'BOSS 反击威力剧增，有概率造成 1.5 格重伤（道心抗性可减回 1.0 格）。',
    baseChance: [1, 2],
  },
  lock_hold: {
    id: 'lock_hold',
    name: '锁存阴风',
    shortTag: '锁存',
    desc: '每回合有概率冰封最右侧 1 颗存骰，本回合不可选用。',
    baseChance: [1, 3],
  },
  no_repeat: {
    id: 'no_repeat',
    name: '禁复无常',
    shortTag: '禁复',
    desc: '连续两手打出相同点数牌型时，第二手最终伤害减半。',
    baseChance: [1, 1],
  },
  coin_thief: {
    id: 'coin_thief',
    name: '百鬼劫财',
    shortTag: '劫财',
    desc: 'BOSS 反击时有概率顺手劫走 2 购买点（击杀后双倍吐回！）。',
    baseChance: [1, 2],
  },
  seal_charm: {
    id: 'seal_charm',
    name: '蚀法禁符',
    shortTag: '封符',
    desc: '每回合有概率封印最右侧 1 张符箓 1 回合。',
    baseChance: [1, 3],
  },
  heavenly_phase2: {
    id: 'heavenly_phase2',
    name: '天劫二相',
    shortTag: '二阶段',
    desc: '第 40 关终极鬼王：血量首次降至 50% 以下时引动天雷，获得 25% 最大血量护盾并缠绕黑气！',
    baseChance: [1, 1],
  },
};

/**
 * 6 位阶段 BOSS（6, 12, 18, 24, 30, 36）+ 40 关终极鬼王的固定招牌词条：
 * - 6  关（忘川渡口）：五行断脉（水脉克火）
 * - 12 关（百鬼夜市）：百鬼劫财
 * - 18 关（悬棺绝壁）：锁存阴风
 * - 24 关（无面神庙）：墨煞吞行（黑焰墨骰・隐五行留点数）
 * - 30 关（红月荒村）：禁复无常（不可连打同点数牌型）
 * - 36 关（倒悬天宫）：蚀法禁符
 * - 40 关（幽冥鬼殿）：幽冥黑气（黑焰马赛克・隐点数留五行；筑基+破甲重击，化神+天劫二相）
 */
const SIGNATURE_BY_BOSS_SLOT: Array<{ id: BossAffixId; el?: ElementType }> = [
  { id: 'elem_suppress', el: '火' },
  { id: 'coin_thief' },
  { id: 'lock_hold' },
  { id: 'ink_veil' },
  { id: 'no_repeat' },
  { id: 'seal_charm' },
];

const SECONDARY_POOL: BossAffixId[] = [
  'dark_mist',
  'ink_veil',
  'heavy_strike',
  'lock_hold',
  'coin_thief',
  'seal_charm',
];

export function bossAffixesForStage(
  stageNum: number,
  realm: RealmTier,
  extraCount: number,
): BossAffixDef[] {
  const isFinal = stageNum === 40;
  const isStageBoss = stageNum <= 36 && stageNum % 6 === 0;
  if (!isFinal && !isStageBoss) return [];

  const list: BossAffixDef[] = [];
  if (isFinal) {
    list.push({ ...BOSS_AFFIXES.dark_mist });
    if (realm >= 2) {
      list.push({ ...BOSS_AFFIXES.heavy_strike });
    }
    if (realm >= 3) {
      list.push({ ...BOSS_AFFIXES.heavenly_phase2 });
    }
    return list;
  }

  const slotIdx = Math.floor(stageNum / 6) - 1;
  const sig = SIGNATURE_BY_BOSS_SLOT[slotIdx % SIGNATURE_BY_BOSS_SLOT.length];
  const base = { ...BOSS_AFFIXES[sig.id] };
  if (sig.el) base.suppressedEl = sig.el;
  list.push(base);

  // 元婴/化神额外附加确定性次级词条（按关数稳定映射，避免 dark_mist 与 ink_veil 同场重叠）
  for (let k = 0; k < extraCount; k++) {
    let picked = false;
    for (let step = 0; step < SECONDARY_POOL.length && !picked; step++) {
      const cand = SECONDARY_POOL[(slotIdx + k * 2 + realm + step) % SECONDARY_POOL.length];
      const conflictVeil =
        (cand === 'dark_mist' && list.some((a) => a.id === 'ink_veil')) ||
        (cand === 'ink_veil' && list.some((a) => a.id === 'dark_mist'));
      if (!conflictVeil && !list.some((a) => a.id === cand)) {
        list.push({ ...BOSS_AFFIXES[cand] });
        picked = true;
      }
    }
  }
  return list;
}

/** 提前预告：返回当前所处区段即将面对的下一位 BOSS 及其词条（供左侧/黑市预告） */
export function upcomingBossStageNum(currentStageNum: number): number | null {
  if (currentStageNum > 40) return null;
  if (currentStageNum > 36) return 40;
  return Math.ceil(currentStageNum / 6) * 6;
}
