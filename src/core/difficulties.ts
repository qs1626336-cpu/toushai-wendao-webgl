import type { CharacterId, DifficultyDef, RealmTier, SaveProfile } from './types';
import { CHARACTER_ORDER } from './characters';

export const DIFFICULTIES: [DifficultyDef, DifficultyDef, DifficultyDef, DifficultyDef] = [
  {
    tier: 0,
    name: '炼气',
    badge: '一阶 · 初窥道途',
    hpScale: 1.0,
    stageCoinDelta: 0,
    redrawDelta: 0,
    winHealHalf: 4, // +2.0 格
    bossDebuffBonus: 0,
    extraBossAffixes: 0,
    enableStickers: false,
    desc: '标准经济、血量与重摇；阶段 BOSS 带 1 条温和招牌机制，适合熟悉流派并解锁后续角色。',
  },
  {
    tier: 1,
    name: '筑基',
    badge: '二阶 · 破境试炼',
    hpScale: 1.18,
    stageCoinDelta: -1,
    redrawDelta: 0,
    winHealHalf: 4, // +2.0 格
    bossDebuffBonus: 1,
    extraBossAffixes: 0,
    enableStickers: false,
    desc: '敌方血量 +18%，普通关过关购买点 -1；BOSS 负面触发率提升，激活角色 2 阶进化与外观。',
  },
  {
    tier: 2,
    name: '元婴',
    badge: '三阶 · 心魔劫起',
    hpScale: 1.38,
    stageCoinDelta: -1,
    redrawDelta: -1,
    winHealHalf: 4, // +2.0 格
    bossDebuffBonus: 1,
    extraBossAffixes: 1,
    enableStickers: true,
    desc: '叠加：每局普通重摇 -1；黑市偶现心魔贴纸符；BOSS 附加次级词条；激活角色 3 阶进化。',
  },
  {
    tier: 3,
    name: '化神',
    badge: '四阶 · 渡劫成神',
    hpScale: 1.65,
    stageCoinDelta: -1,
    redrawDelta: -1,
    winHealHalf: 2, // +1.0 格
    bossDebuffBonus: 2,
    extraBossAffixes: 1,
    enableStickers: true,
    desc: '叠加：胜利仅回 1.0 格血，终关鬼王开启天劫二阶段；激活化神终极形态，通关迎成神大典！',
  },
];

export function getDifficulty(tier: RealmTier): DifficultyDef {
  return DIFFICULTIES[tier] ?? DIFFICULTIES[0];
}

/**
 * 横纵双轴解锁计算：
 * - 击败 40 关终极 BOSS 通关 (charId, realm) 后：
 *   1. 若 realm < 3，解锁当前角色的下一境界 realm + 1；
 *   2. 若存在下一位角色且其尚未解锁，解锁下一位角色的「炼气」(0)。
 */
export function applyClearUnlocks(
  profile: SaveProfile,
  charId: CharacterId,
  realm: RealmTier,
): { unlockedChar?: CharacterId; unlockedRealm?: RealmTier } {
  const result: { unlockedChar?: CharacterId; unlockedRealm?: RealmTier } = {};

  if ((profile.clearedRealms[charId] ?? -1) < realm) {
    profile.clearedRealms[charId] = realm;
  }

  // 纵向解锁：当前角色下一境界
  if (realm < 3) {
    const nextRealm = (realm + 1) as RealmTier;
    if ((profile.unlockedRealms[charId] ?? -1) < nextRealm) {
      profile.unlockedRealms[charId] = nextRealm;
      result.unlockedRealm = nextRealm;
    }
  }

  // 横向解锁：下一角色炼气
  const idx = CHARACTER_ORDER.indexOf(charId);
  if (idx >= 0 && idx + 1 < CHARACTER_ORDER.length) {
    const nextChar = CHARACTER_ORDER[idx + 1];
    if ((profile.unlockedRealms[nextChar] ?? -1) < 0) {
      profile.unlockedRealms[nextChar] = 0;
      result.unlockedChar = nextChar;
    }
  }

  profile.records.totalClears += 1;
  return result;
}
