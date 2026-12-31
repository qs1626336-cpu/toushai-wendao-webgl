import assert from 'node:assert/strict';
import test from 'node:test';
import './xuanfu.test';
import {
  CHARMS,
  CLEAR_STAGE,
  ENDLESS_WALL_STAGE,
  ascendChancePct,
  basePool,
  calcHand,
  chengshengMult,
  effectiveLuck,
  effectiveResist,
  realmResist,
  evaluate,
  fmtHp,
  freshRun,
  isCharmAscended,
  luck,
  pseudoPrice,
  stageAt,
} from '../src/core/rules';
import { CHARACTER_ORDER, CHARACTERS } from '../src/core/characters';
import { ENABLE_BOSS_AFFIXES, bossAffixesForStage } from '../src/core/bosses';
import { DIFFICULTIES, applyClearUnlocks } from '../src/core/difficulties';
import { createDefaultProfile } from '../src/core/save';
import { effectiveFraction, rollCappedDebuffs, rollChance } from '../src/core/rng';
import { GameEngine } from '../src/core/engine';

test('5 finalized characters & 4 difficulty realms configured properly', () => {
  assert.deepEqual(
    CHARACTER_ORDER.map((id) => CHARACTERS[id].name),
    ['玄符道', '灵光刃', '天机卦', '焚炉丹', '堕火魔'],
  );
  assert.deepEqual(
    DIFFICULTIES.map((d) => d.name),
    ['炼气', '筑基', '元婴', '化神'],
  );
  for (const id of CHARACTER_ORDER) {
    assert.equal(CHARACTERS[id].evolutions.length, 4);
  }
});

test('dual-axis unlock progression (clear 炼气 unlocks next char + current 筑基)', () => {
  const profile = createDefaultProfile();
  assert.equal(profile.unlockedRealms.xuanfu, 0);
  assert.equal(profile.unlockedRealms.lingguang, -1);

  const u1 = applyClearUnlocks(profile, 'xuanfu', 0);
  assert.equal(u1.unlockedChar, 'lingguang');
  assert.equal(u1.unlockedRealm, 1);
  assert.equal(profile.unlockedRealms.xuanfu, 1);
  assert.equal(profile.unlockedRealms.lingguang, 0);

  const u2 = applyClearUnlocks(profile, 'lingguang', 0);
  assert.equal(u2.unlockedChar, 'tianji');
  assert.equal(u2.unlockedRealm, 1);
});

test('40-stage schedule: 6-stage BOSS, 40th final BOSS in 幽冥鬼殿, 60+ exponential wall', () => {
  assert.equal(stageAt(4, 0).boss, false); // stage 5 is no longer boss
  assert.equal(stageAt(5, 0).boss, true);  // stage 6 is boss!
  assert.equal(bossAffixesForStage(6, 0, 0)[0]?.id, 'elem_suppress');
  assert.equal(stageAt(11, 0).boss, true); // stage 12
  assert.equal(bossAffixesForStage(12, 0, 0)[0]?.id, 'coin_thief');
  assert.equal(stageAt(23, 0).boss, true); // stage 24: 无面神庙 -> 墨煞吞行
  assert.equal(bossAffixesForStage(24, 0, 0)[0]?.id, 'ink_veil');
  assert.equal(stageAt(29, 0).boss, true); // stage 30: 红月荒村 -> 禁复无常
  assert.equal(bossAffixesForStage(30, 0, 0)[0]?.id, 'no_repeat');

  const s40 = stageAt(CLEAR_STAGE - 1, 3);
  assert.equal(s40.finalBoss, true);
  assert.equal(s40.sceneName, '幽冥鬼殿');
  assert.ok(bossAffixesForStage(CLEAR_STAGE, 3, 1).some((a) => a.id === 'heavenly_phase2'));
  assert.equal(ENABLE_BOSS_AFFIXES, true);
  assert.equal(stageAt(5, 0).affixes[0]?.id, 'elem_suppress');
  assert.ok(s40.affixes.some((a) => a.id === 'heavenly_phase2'));

  const s42 = stageAt(41, 0);
  assert.equal(s42.endless, true);
  assert.equal(s42.boss, false);

  const s59 = stageAt(ENDLESS_WALL_STAGE - 2, 0);
  const s60 = stageAt(ENDLESS_WALL_STAGE - 1, 0);
  const s65 = stageAt(64, 0);
  assert.ok(s60.hp > s59.hp * 1.35, `Stage 60 (${s60.hp}) should surge over stage 59 (${s59.hp})`);
  assert.ok(s65.hp > s60.hp * 5, `Stage 65 (${s65.hp}) should scale exponentially over stage 60 (${s60.hp})`);
});

test('unified fraction RNG: luck increases numerator, resistance blocks debuffs, capped mist <= maxHits', () => {
  const f1 = effectiveFraction(1, 4, 'luck', 1);
  assert.equal(f1.num, 2);
  assert.equal(f1.prob, 0.5);

  const f2 = effectiveFraction(1, 2, 'luck', 1);
  assert.equal(f2.num, 2);
  assert.equal(f2.prob, 1);

  // Deterministic debuff incoming (0.1 < 0.5), then resisted (0.2 < 0.5)
  let step = 0;
  const seq = [0.1, 0.2];
  const ev = rollChance(1, 2, 'debuff', { resistRate: 0.5, rng: () => seq[step++] ?? 0 });
  assert.equal(ev.hit, false);
  assert.equal(ev.resisted, true);

  // Even with rng=0 (always triggers), capped debuffs never exceed maxHits=2
  const capped = rollCappedDebuffs(5, 1, 1, 2, { resistRate: 0, rng: () => 0 });
  assert.equal(capped.hits.length, 2);
});

test('all 142,506 base 5-dice hands evaluate cleanly with zero NaN', () => {
  const deck = basePool();
  let count = 0;
  for (let a = 0; a < 26; a++) {
    for (let b = a + 1; b < 27; b++) {
      for (let c = b + 1; c < 28; c++) {
        for (let d = c + 1; d < 29; d++) {
          for (let e = d + 1; e < 30; e++) {
            const res = evaluate([deck[a], deck[b], deck[c], deck[d], deck[e]]);
            assert.ok(res && res.total > 0 && Number.isFinite(res.total));
            count++;
          }
        }
      }
    }
  }
  assert.equal(count, 142506);
});

test('character mechanics: 玄符道 bonus coins, 灵光刃 5s/3s speed mult, 堕火魔 wild blood burn & half HP', () => {
  // 玄符道 extra coins on roll luck
  const xRun = freshRun('xuanfu', 0);
  const trips = [
    { id: '金-5', el: '金' as const, n: 5 },
    { id: '木-5', el: '木' as const, n: 5 },
    { id: '水-5', el: '水' as const, n: 5 },
  ];
  const lr = luck(trips, xRun, () => 0.9);
  assert.equal(lr.baseValue, 2);
  assert.equal(lr.charBonus, 2);
  assert.equal(lr.value, 4);

  // 灵光刃 3s vs 6s speed bonus
  const lRun = freshRun('lingguang', 0);
  const hand = [
    { id: '金-2', el: '金' as const, n: 2 },
    { id: '木-2', el: '木' as const, n: 2 },
    { id: '水-3', el: '水' as const, n: 3 },
    { id: '火-4', el: '火' as const, n: 4 },
    { id: '土-5', el: '土' as const, n: 5 },
  ];
  const dummyState = {
    prev: '', chain: 0, pair: false, used: 0,
    bloodBurnedThisHand: false, activeDebuffs: 0, suppressedEl: null, sealedCharmIndex: null,
  };
  const slow = calcHand(hand, lRun, dummyState, { elapsedMs: 6500 });
  const fast = calcHand(hand, lRun, dummyState, { elapsedMs: 2200 });
  assert.ok(fast.total > slow.total * 1.7, `Fast (${fast.total}) should exceed slow (${slow.total}) by 1.8x`);

  // Half-HP formatting
  assert.equal(fmtHp(10), '5');
  assert.equal(fmtHp(7), '3.5');

  // Engine full turn + 焚炉丹 burn + 天机卦 flip + Black market quench pity
  const eng = new GameEngine(() => 0.99);
  eng.startNewRun('fenlu', 0);
  assert.equal(eng.pickOpeningCharm(eng.run.openingChoices[0]), true);
  eng.seedDice();
  eng.rollFresh(1000);
  const burnRes = eng.useCharacterSkill(eng.battle.fresh[0].id);
  assert.equal(burnRes.ok, true);
  assert.equal(eng.run.burnedDieIds.length, 1);

  // Quench pity check (rng=0.99 misses first two, hits third at 3/3!)
  eng.run.coins = 50;
  eng.openShop();
  const q1 = eng.quenchCharm(eng.run.charms[0]);
  assert.equal(q1.ok, true);
  assert.equal(q1.hit, false);
  assert.equal(eng.run.quenchPity, 1);
  assert.equal(CHARMS.length, 21);

  // Black-flame dual debuff modes: Stage 24 ink_veil -> 'elem', Stage 40 dark_mist -> 'pips', cleared by reroll
  const engCurse = new GameEngine(() => 0.05);
  engCurse.startNewRun('xuanfu', 0);
  engCurse.run.pickedOpening = true;
  engCurse.run.bonusResist = -1; // 禁用抗性稳定触发
  engCurse.battle = engCurse.createBattleState(23); // Stage 24: ink_veil
  engCurse.seedDice();
  engCurse.rollFresh(1000);
  const inkHits = engCurse.battle.fresh.filter((d) => d.blinded);
  assert.ok(inkHits.length >= 1 && inkHits.every((d) => d.blindedMode === 'elem'));
  engCurse.rerollLoose(2000);
  assert.equal(engCurse.battle.fresh.some((d) => d.blinded), false);

  engCurse.battle = engCurse.createBattleState(39); // Stage 40: dark_mist
  engCurse.seedDice();
  engCurse.rollFresh(3000);
  const mistHits = engCurse.battle.fresh.filter((d) => d.blinded);
  assert.ok(mistHits.length >= 1 && mistHits.every((d) => d.blindedMode === 'pips'));

  // 双修功（方案 B）：两对 +1 倍率、仅两对生效、保留借假修真联动、非两对减半（向下取整）
  const sxRun = freshRun('xuanfu', 0);
  sxRun.charms = [12];
  const twoPairHand = [
    { id: '金-2', el: '金' as const, n: 2 },
    { id: '木-2', el: '木' as const, n: 2 },
    { id: '水-5', el: '水' as const, n: 5 },
    { id: '火-5', el: '火' as const, n: 5 },
    { id: '土-1', el: '土' as const, n: 1 },
  ];
  const onePairHand = [
    { id: '金-2', el: '金' as const, n: 2 },
    { id: '木-2', el: '木' as const, n: 2 },
    { id: '水-3', el: '水' as const, n: 3 },
    { id: '火-4', el: '火' as const, n: 4 },
    { id: '土-6', el: '土' as const, n: 6 },
  ];
  const s1 = calcHand(twoPairHand, sxRun, dummyState);
  assert.equal(s1.nextShuangxiu, 1);
  assert.ok(s1.effects.some((e) => e.id === 12 && e.addMult === 1));
  sxRun.shuangxiu = 5;
  const s2 = calcHand(onePairHand, sxRun, dummyState);
  assert.equal(s2.nextShuangxiu, 2); // floor(5 / 2) = 2
  assert.equal(s2.effects.some((e) => e.id === 12), false); // 一对不再生效
  // 保留「双修功 + 借假修真」联动：两对化作三带二依然 +1 且享受累积倍率
  sxRun.charms = [12, 16];
  sxRun.shuangxiu = 4;
  const s3 = calcHand(twoPairHand, sxRun, dummyState);
  assert.equal(s3.pName, '三带二');
  assert.equal(s3.nextShuangxiu, 5);
  assert.ok(s3.effects.some((e) => e.id === 12 && e.addMult === 5));
});

test('rebalanced 8 charms: 五行归一, 缩地成寸, 乘胜追击, 藏锋诀, 七星剑, 聚灵葫芦, 阴阳合璧, 清心铃', () => {
  const dummyState = {
    prev: '', chain: 0, pair: false, used: 0,
    bloodBurnedThisHand: false, activeDebuffs: 0, suppressedEl: null, sealedCharmIndex: null,
  };

  // 1. 五行归一: 3同(含属性三带二)->四同(解锁一元复始), 4同->五同且×1.5
  const rWx = freshRun('xuanfu', 0);
  rWx.charms = [17, 14];
  const threeElemHand = [
    { id: '火-1', el: '火' as const, n: 1 },
    { id: '火-3', el: '火' as const, n: 3 },
    { id: '火-5', el: '火' as const, n: 5 },
    { id: '水-2', el: '水' as const, n: 2 },
    { id: '金-2', el: '金' as const, n: 2 },
  ];
  const e3 = calcHand(threeElemHand, rWx, dummyState);
  assert.equal(e3.eName, '四同属性');
  assert.ok(e3.effects.some((e) => e.id === 14 && e.xMult === 1.5)); // 解锁一元复始
  assert.equal(e3.effects.some((e) => e.id === 17 && e.xMult > 1), false); // 3同不吃自身×1.5

  const elemFullHand = [
    { id: '火-1', el: '火' as const, n: 1 },
    { id: '火-3', el: '火' as const, n: 3 },
    { id: '火-5', el: '火' as const, n: 5 },
    { id: '水-2', el: '水' as const, n: 2 },
    { id: '水-4', el: '水' as const, n: 4 },
  ];
  const eFull = calcHand(elemFullHand, rWx, dummyState);
  assert.equal(eFull.eName, '四同属性'); // 属性三带二同样升格四同

  const fourElemHand = [
    { id: '火-1', el: '火' as const, n: 1 },
    { id: '火-3', el: '火' as const, n: 3 },
    { id: '火-5', el: '火' as const, n: 5 },
    { id: '火-6', el: '火' as const, n: 6 },
    { id: '水-6', el: '水' as const, n: 6 },
  ];
  const e4 = calcHand(fourElemHand, rWx, dummyState);
  assert.equal(e4.eName, '五同属性');
  assert.ok(e4.effects.some((e) => e.id === 17 && e.xMult === 1.5));
  assert.ok(e4.effects.some((e) => e.id === 14 && e.xMult === 1.5));

  // 2. 缩地成寸 + 3. 七星剑: 5异点化顺 + 顺子×2 + 七星剑任意五行×1.4
  const rSt = freshRun('xuanfu', 0);
  rSt.charms = [8, 4];
  const gapStraight3Elem = [
    { id: '火-1', el: '火' as const, n: 1 },
    { id: '火-2', el: '火' as const, n: 2 },
    { id: '火-3', el: '火' as const, n: 3 },
    { id: '水-4', el: '水' as const, n: 4 },
    { id: '金-6', el: '金' as const, n: 6 },
  ];
  const sSt = calcHand(gapStraight3Elem, rSt, dummyState);
  assert.equal(sSt.pName, '顺子');
  assert.ok(sSt.effects.some((e) => e.id === 8 && e.xMult === 2));
  assert.ok(sSt.effects.some((e) => e.id === 4 && e.addChips === 30 && e.addMult === 4 && e.xMult === 1.4));

  // 4. 聚灵葫芦: 3/4/5同五行 -> +30/+60/+100点 与 +3/+6/+10倍
  const rGourd = freshRun('xuanfu', 0);
  rGourd.charms = [5];
  const g4 = calcHand(fourElemHand, rGourd, dummyState);
  assert.ok(g4.effects.some((e) => e.id === 5 && e.addChips === 60 && e.addMult === 6));

  // 5. 阴阳合璧: 全奇/全偶 +50点 +8倍
  const rYy = freshRun('xuanfu', 0);
  rYy.charms = [13];
  const allOddHand = [
    { id: '火-1', el: '火' as const, n: 1 },
    { id: '木-1', el: '木' as const, n: 1 },
    { id: '水-3', el: '水' as const, n: 3 },
    { id: '金-5', el: '金' as const, n: 5 },
    { id: '土-5', el: '土' as const, n: 5 },
  ];
  const sYy = calcHand(allOddHand, rYy, dummyState);
  assert.ok(sYy.effects.some((e) => e.id === 13 && e.addChips === 50 && e.addMult === 8));

  // 6. 清心铃: 满血 +25点 +2倍，残血不加
  const rBell = freshRun('xuanfu', 0);
  rBell.charms = [20];
  const bellFull = calcHand(allOddHand, rBell, dummyState);
  assert.ok(bellFull.effects.some((e) => e.id === 20 && e.addChips === 25 && e.addMult === 2));
  rBell.hpHalf = rBell.maxHpHalf - 2;
  const bellHurt = calcHand(allOddHand, rBell, dummyState);
  assert.equal(bellHurt.effects.some((e) => e.id === 20), false);

  // 7. 藏锋诀（方案 A）: 第 1 手只要剩余 3 颗存骰有对子立刻 ×1.4
  const engCf = new GameEngine(() => 0.5);
  engCf.startNewRun('xuanfu', 0);
  engCf.run.pickedOpening = true;
  engCf.run.charms = [6];
  engCf.battle.phase = 'choose';
  engCf.battle.keep = [
    { id: 'k1', el: '金', n: 4 },
    { id: 'k2', el: '木', n: 4 },
    { id: 'k3', el: '水', n: 1 },
  ];
  engCf.battle.fresh = [
    { id: 'f1', el: '火', n: 6 },
    { id: 'f2', el: '土', n: 6 },
    { id: 'f3', el: '金', n: 5 },
    { id: 'f4', el: '木', n: 5 },
    { id: 'f5', el: '水', n: 2 },
  ];
  engCf.battle.selected = ['f1', 'f2', 'f3', 'f4', 'f5']; // 留下 k1(4), k2(4), k3(1) -> 有对子！
  const cfOut = engCf.castSelectedHand(1000);
  assert.ok(cfOut.score.effects.some((e) => e.id === 6 && e.xMult === 1.4));

  // 8. 乘胜追击（方案 A）: 连触发必杀(≥1800) +0.15× 上限×2，断必杀重置，击败 BOSS 重置
  assert.equal(chengshengMult(0), 1);
  assert.equal(chengshengMult(1), 1.15);
  assert.equal(chengshengMult(4), 1.6);
  assert.equal(chengshengMult(7), 2);
  assert.equal(chengshengMult(10), 2);

  const engCs = new GameEngine(() => 0.5);
  engCs.startNewRun('xuanfu', 0);
  engCs.run.pickedOpening = true;
  engCs.run.charms = [7, 15, 9];
  engCs.run.levels = [0, 0, 0, 0, 2, 0];
  engCs.battle = engCs.createBattleState(4); // Stage 5 (非 BOSS)
  engCs.battle.phase = 'choose';
  engCs.battle.enemyHP = 99999;
  engCs.battle.keep = [
    { id: 'k1', el: '金', n: 1 },
    { id: 'k2', el: '木', n: 2 },
    { id: 'k3', el: '水', n: 3 },
  ];
  engCs.battle.fresh = [
    { id: 'f1', el: '火', n: 6 },
    { id: 'f2', el: '火', n: 6 },
    { id: 'f3', el: '火', n: 6 },
    { id: 'f4', el: '水', n: 5 },
    { id: 'f5', el: '水', n: 5 },
  ];
  engCs.battle.selected = ['f1', 'f2', 'f3', 'f4', 'f5'];
  const cs1 = engCs.castSelectedHand(1000);
  assert.ok(cs1.score.total >= 1800);
  assert.equal(engCs.run.chengsheng, 1);

  // 下一手携带 ×1.15 并击败 Stage 6 BOSS -> 重置为 0
  engCs.battle = engCs.createBattleState(5); // Stage 6 BOSS
  engCs.battle.phase = 'choose';
  engCs.battle.enemyHP = 2000;
  engCs.battle.keep = [
    { id: 'k1', el: '金', n: 1 },
    { id: 'k2', el: '木', n: 2 },
    { id: 'k3', el: '水', n: 3 },
  ];
  engCs.battle.fresh = [
    { id: 'f1', el: '木', n: 6 },
    { id: 'f2', el: '木', n: 6 },
    { id: 'f3', el: '木', n: 6 },
    { id: 'f4', el: '水', n: 5 },
    { id: 'f5', el: '水', n: 5 },
  ];
  engCs.battle.selected = ['f1', 'f2', 'f3', 'f4', 'f5'];
  const csBoss = engCs.castSelectedHand(2000);
  assert.ok(csBoss.score.effects.some((e) => e.id === 7 && e.xMult === 1.15));
  assert.equal(csBoss.enemyKilled, true);
  assert.equal(engCs.run.chengsheng, 0);
});

test('dual-track pseudo ascension & 4th shop charm slot', () => {
  // 1. Dice-ritual exact tier probabilities (凡 5骰3次=47.75% / 灵 6骰2次=37.32% / 仙 5骰2次=25.09%), luck >= 1 grants +1 roll
  const rProb = freshRun('xuanfu', 0);
  assert.equal(ascendChancePct(0, rProb), 47.75);
  assert.equal(ascendChancePct(1, rProb), 37.32);
  assert.equal(ascendChancePct(2, rProb), 25.09);
  rProb.charms = [18]; // 紫气东来 +1 气运 -> 固定 +1 次额外摇骰
  assert.equal(ascendChancePct(0, rProb), 66.58);
  assert.equal(ascendChancePct(1, rProb), 63.35);
  assert.equal(ascendChancePct(2, rProb), 47.75);
  rProb.charmMeta[18] = { level: 1 }; // 伪金·紫气东来 +2 气运 -> 仍固定封顶 +1 次额外摇骰
  assert.equal(effectiveLuck(rProb), 2);
  assert.equal(ascendChancePct(0, rProb), 66.58);
  assert.equal(ascendChancePct(2, rProb), 47.75);

  // 2. Track A duplicate dice ritual: fail -> no refund + slot consumed; success -> level=1
  // ELEMENTS = ['金', '木', '水', '火', '土']; ascendEl='火' (idx 3 -> rng=0.7 hits 火, rng=0.0 hits 金)
  let roll = 0.0;
  const eng = new GameEngine(() => roll);
  eng.startNewRun('xuanfu', 0);
  eng.run.pickedOpening = true;
  eng.run.coins = 150;
  eng.run.charms = [0, 9];
  eng.openShop();
  assert.equal(eng.run.shop!.charms.length, 3);

  // Unlock 4th shop charm slot (15 coins)
  const uRes = eng.unlockShopCharmSlot();
  assert.equal(uRes.ok, true);
  assert.equal(eng.run.shopCharmSlots, 4);
  assert.equal(eng.run.coins, 135);
  assert.equal(eng.run.shop!.charms.length, 4);

  // Put duplicate 仙品 天地共鸣 (id=9, target 火) on shelf and fail all dice rolls (roll=0.0 -> all 金)
  eng.run.shop!.charms[0] = { id: 9, sold: false, ascendEl: '火', price: CHARMS[9].cost };
  const failRes = eng.buyShopCharm(0);
  assert.equal(failRes.ok, true);
  assert.equal(failRes.ascendedHit, false);
  assert.equal(eng.run.coins, 135 - 26); // no refund
  assert.equal(eng.run.shop!.charms[0].sold, true);
  assert.equal(eng.run.shop!.charms[0].failedAscend, true);
  assert.equal(isCharmAscended(eng.run, 9), false);

  // Succeed on next duplicate dice ritual (roll=0.7 -> all 火 -> instant 5/3!)
  roll = 0.7;
  eng.run.shop!.charms[1] = { id: 9, sold: false, ascendEl: '火', price: CHARMS[9].cost };
  const hitRes = eng.buyShopCharm(1);
  assert.equal(hitRes.ok, true);
  assert.equal(hitRes.ascendedHit, true);
  assert.equal(isCharmAscended(eng.run, 9), true);

  // 3. Track B rare direct pseudo offer (2.0x price): buy directly without dice ritual
  eng.run.shop!.charms[2] = { id: 16, sold: false, ascended: true, price: pseudoPrice(CHARMS[16].cost) };
  assert.equal(pseudoPrice(CHARMS[16].cost), 52);
  const bRes = eng.buyShopCharm(2);
  assert.equal(bRes.ok, true);
  assert.equal(isCharmAscended(eng.run, 16), true);

  // Verify 伪神·借假修真 adds ×1.25 on two-pair -> full-house
  const dummyState = {
    prev: '', chain: 0, pair: false, used: 0,
    bloodBurnedThisHand: false, activeDebuffs: 0, suppressedEl: null, sealedCharmIndex: null,
  };
  const tp = [
    { id: '1', el: '火' as const, n: 6 },
    { id: '2', el: '火' as const, n: 6 },
    { id: '3', el: '火' as const, n: 4 },
    { id: '4', el: '水' as const, n: 4 },
    { id: '5', el: '金' as const, n: 2 },
  ];
  const scAsc = calcHand(tp, eng.run, dummyState);
  assert.equal(scAsc.pName, '三带二');
  assert.ok(scAsc.effects.some((e) => e.id === 16 && e.xMult === 1.25));
  assert.ok(scAsc.effects.some((e) => e.id === 9 && e.xMult === 1.75));
});

test('hall resistance matches fresh runs and preserves realm floors and gear bonuses', () => {
  for (const id of CHARACTER_ORDER) {
    for (const { tier } of DIFFICULTIES) {
      const run = freshRun(id, tier);
      const base = id === 'xuanfu' ? [0.25, 0.35, 0.35, 0.5][tier] : CHARACTERS[id].baseResist;
      assert.equal(realmResist(id, tier), base);
      assert.equal(effectiveResist(run), base);
      run.charms.push(20);
      assert.equal(effectiveResist(run), Math.min(0.85, base + 0.3));
    }
  }
});
