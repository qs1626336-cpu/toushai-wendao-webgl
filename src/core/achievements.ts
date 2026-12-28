import type { AchievementDef, RunState, SaveProfile } from './types';
import { CHARACTER_ORDER } from './characters';

export const ACHIEVEMENTS: AchievementDef[] = [
  { id: 'first_boss', name: '初斩妖王', desc: '首次击败阶段 BOSS（第 6 关）。', icon: '⚔' },
  { id: 'hit_1800', name: '太虚止时', desc: '单手伤害达到 1,800 以上，引动时空凝滞。', icon: '❄' },
  { id: 'hit_4500', name: '万剑归墟', desc: '单手伤害达到 4,500 以上，触发终极剑域。', icon: '⚡' },
  { id: 'hit_10000', name: '一剑破万', desc: '单手打出超过 10,000 点毁天灭地伤害。', icon: '🔥' },
  { id: 'clear_40', name: '山门问道', desc: '任意角色通关第 40 关终极鬼王。', icon: '🏆' },
  { id: 'flawless_clear', name: '金身无垢', desc: '全程一滴血未损，无伤通关 40 关。', icon: '🛡' },
  { id: 'dao_immune_5', name: '道心如铁', desc: '单局累计触发 5 次道心抗性免疫 BOSS 负面。', icon: '☯' },
  { id: 'luck_streak_3', name: '天命之子', desc: '单局连续 3 次触发正向气运概率命中。', icon: '✦' },
  { id: 'endless_60', name: '踏破无尽', desc: '在无尽模式中抵达第 60 关指数天劫墙。', icon: '∞' },
  { id: 'godhood_one', name: '初登神位', desc: '任意角色通关「化神」难度渡劫成神。', icon: '👑' },
  { id: 'godhood_all', name: '五脉成神', desc: '全部五位角色均通关「化神」难度！', icon: '🌟' },
];

export function evaluateAchievements(
  profile: SaveProfile,
  run: RunState,
  justCleared40 = false,
): AchievementDef[] {
  const owned = new Set(profile.achievements);
  const newly: AchievementDef[] = [];
  const grant = (id: string) => {
    if (owned.has(id)) return;
    const def = ACHIEVEMENTS.find((a) => a.id === id);
    if (!def) return;
    owned.add(id);
    profile.achievements.push(id);
    newly.push(def);
  };

  if (run.stageIndex >= 6 || profile.records.maxStage >= 6) grant('first_boss');
  if (run.bestHit >= 1800 || profile.records.bestHit >= 1800) grant('hit_1800');
  if (run.bestHit >= 4500 || profile.records.bestHit >= 4500) grant('hit_4500');
  if (run.bestHit >= 10000 || profile.records.bestHit >= 10000) grant('hit_10000');
  if (justCleared40 || profile.records.totalClears >= 1) grant('clear_40');
  if (justCleared40 && run.damageTakenTotal === 0) grant('flawless_clear');
  if (run.immuneCount >= 5) grant('dao_immune_5');
  if (run.maxLuckHitStreak >= 3) grant('luck_streak_3');
  if (run.stageIndex + 1 >= 60 || profile.records.maxStage >= 60) grant('endless_60');
  if (CHARACTER_ORDER.some((id) => (profile.clearedRealms[id] ?? -1) >= 3)) grant('godhood_one');
  if (CHARACTER_ORDER.every((id) => (profile.clearedRealms[id] ?? -1) >= 3)) grant('godhood_all');

  return newly;
}
