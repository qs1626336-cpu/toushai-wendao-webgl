import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CHARMS,
  CLEAR_STAGE,
  ENDLESS_WALL_STAGE,
  basePool,
  calcHand,
  evaluate,
  fmtHp,
  freshRun,
  luck,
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
