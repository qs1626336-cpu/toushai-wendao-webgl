/**
 * 统一分数概率判定引擎（num / den）
 * - 正向概率（kind = 'luck'）：受气运加成（气运 +1 => 分子 +1）
 * - 负面概率（kind = 'debuff'）：受道心抗性削减，且支持保底上限防极端连黑
 */
export interface ChanceEval {
  num: number;
  den: number;
  prob: number;
  hit: boolean;
  resisted: boolean;
  label: string;
}

export function effectiveFraction(
  baseNum: number,
  baseDen: number,
  kind: 'luck' | 'debuff',
  luckBonus = 0,
  resistRate = 0,
): { num: number; den: number; prob: number } {
  const den = Math.max(1, Math.round(baseDen));
  if (kind === 'luck') {
    const num = Math.max(0, Math.min(den, Math.round(baseNum + luckBonus)));
    return { num, den, prob: num / den };
  }
  const rawProb = Math.max(0, Math.min(1, baseNum / den));
  const clampedResist = Math.max(0, Math.min(0.85, resistRate));
  const prob = rawProb * (1 - clampedResist);
  return { num: Math.round(prob * den * 10) / 10, den, prob };
}

export function rollChance(
  baseNum: number,
  baseDen: number,
  kind: 'luck' | 'debuff',
  opts?: { luckBonus?: number; resistRate?: number; rng?: () => number },
): ChanceEval {
  const rand = opts?.rng ?? Math.random;
  const luckBonus = opts?.luckBonus ?? 0;
  const resistRate = opts?.resistRate ?? 0;
  const { num, den, prob } = effectiveFraction(baseNum, baseDen, kind, luckBonus, resistRate);

  if (kind === 'luck') {
    const hit = rand() < prob;
    return {
      num,
      den,
      prob,
      hit,
      resisted: false,
      label: `${num}/${den}`,
    };
  }

  // debuff：先判原始负面是否落下来，再判道心抗性是否挡掉（以便触发“道心稳固·免疫！”正反馈！）
  const baseProb = Math.max(0, Math.min(1, baseNum / den));
  const incoming = rand() < baseProb;
  if (!incoming) {
    return { num: baseNum, den, prob, hit: false, resisted: false, label: `${baseNum}/${den}` };
  }
  const clampedResist = Math.max(0, Math.min(0.85, resistRate));
  const resisted = clampedResist > 0 && rand() < clampedResist;
  return {
    num: baseNum,
    den,
    prob,
    hit: !resisted,
    resisted,
    label: `${baseNum}/${den}`,
  };
}

/** 批量负面判定（带防极端连黑上限 maxHits，例如 5 颗新骰最多缠绕 2~3 颗黑气） */
export function rollCappedDebuffs(
  count: number,
  baseNum: number,
  baseDen: number,
  maxHits: number,
  opts?: { resistRate?: number; rng?: () => number },
): { hits: number[]; resistedCount: number } {
  const hits: number[] = [];
  let resistedCount = 0;
  for (let i = 0; i < count; i++) {
    if (hits.length >= maxHits) break;
    const ev = rollChance(baseNum, baseDen, 'debuff', opts);
    if (ev.resisted) resistedCount++;
    else if (ev.hit) hits.push(i);
  }
  return { hits, resistedCount };
}
