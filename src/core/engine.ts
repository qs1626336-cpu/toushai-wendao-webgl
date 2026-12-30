import type {
  AchievementDef,
  AscendRitualSpec,
  AscendRollStep,
  BattleState,
  CalcHandResult,
  CharacterId,
  Die,
  ElementType,
  LuckReward,
  RealmTier,
  RunState,
  SaveProfile,
  ShopState,
  StageInfo,
} from './types';
import { getCharacter } from './characters';
import { applyClearUnlocks, getDifficulty } from './difficulties';
import { evaluateAchievements } from './achievements';
import { rollCappedDebuffs, rollChance } from './rng';
import {
  CHARMS,
  CLEAR_STAGE,
  ELEMENTS,
  RELICS,
  SCROLLS,
  ascendRitualSpec,
  calcHand,
  charmGradeLabel,
  charmSellValue,
  curioChoices,
  dieCount,
  effectiveLuck,
  effectiveResist,
  freshRun,
  healCost,
  isCharmAscended,
  luck,
  makeSpiritDie,
  nextCharmSlotCost,
  nextSlotCost,
  powerOf,
  resolveOfferAscendEl,
  runPool,
  sellValue,
  shopCharmOffers,
  shuffle,
  stageAt,
  transformDice,
  victory,
} from './rules';
import { loadProfile, loadRunCheckpoint, saveProfile, saveRunCheckpoint } from './save';
import { platform } from '../platform';

export interface CastOutcome {
  score: CalcHandResult;
  stage: StageInfo;
  enemyKilled: boolean;
  playerLost: boolean;
  playerDamageHalf: number;
  clearedMainNow: boolean;
  phase2TriggeredNow: boolean;
  unlocks?: { unlockedChar?: CharacterId; unlockedRealm?: RealmTier };
  newAchievements: AchievementDef[];
  events: string[];
}

/**
 * 纯无头对局引擎：不依赖任何 DOM / PixiJS，支持 Node 单测与 WebGL/微信多端共享。
 */
export interface HandLogEntry {
  kept: Die[];
  fresh: Die[];
  dice: Die[];
  score: CalcHandResult;
  nextKeep: Die[];
  enemyHP: number;
  hpHalf: number;
}

export class GameEngine {
  profile: SaveProfile;
  run: RunState;
  battle: BattleState;
  handHistory: HandLogEntry[] = [];
  private rng: () => number;

  constructor(rng: () => number = Math.random) {
    this.rng = rng;
    this.profile = loadProfile();
    this.run = freshRun('xuanfu', 0);
    this.battle = this.createBattleState(0);
  }

  hasSavedRun(): boolean {
    return loadRunCheckpoint() !== null;
  }

  startNewRun(charId: CharacterId, realm: RealmTier): void {
    this.run = freshRun(charId, realm);
    this.handHistory = [];
    this.battle = this.createBattleState(0);
    this.persist();
  }

  resumeSavedRun(): boolean {
    const saved = loadRunCheckpoint();
    if (!saved) return false;
    if (typeof saved.chengsheng !== 'number') saved.chengsheng = 0;
    if (typeof saved.shopCharmSlots !== 'number') saved.shopCharmSlots = 3;
    this.run = saved;
    this.handHistory = [];
    this.battle = this.createBattleState(saved.stageIndex);
    return true;
  }

  persist(): void {
    saveProfile(this.profile);
    saveRunCheckpoint(this.run);
  }

  clearCheckpoint(): void {
    saveRunCheckpoint(null);
  }

  currentStage(): StageInfo {
    return stageAt(this.battle.index, this.run.realm);
  }

  visibleDie(d: Die): Die {
    const m = this.battle.mods[d.id];
    return m ? { ...d, ...m, altered: true } : d;
  }

  selectedDice(): Die[] {
    const byId = new Map<string, Die>();
    for (const d of this.battle.keep) byId.set(d.id, this.visibleDie(d));
    for (const d of this.battle.fresh) byId.set(d.id, this.visibleDie(d));
    return this.battle.selected.map((id) => byId.get(id)).filter((d): d is Die => Boolean(d));
  }

  createBattleState(index: number): BattleState {
    const diff = getDifficulty(this.run.realm);
    const ch = getCharacter(this.run.characterId);
    const st = stageAt(index, this.run.realm);

    let maxDraw = 2 + diff.redrawDelta + ch.extraRedraw;
    if (this.run.charms.includes(3)) maxDraw += isCharmAscended(this.run, 3) ? 2 : 1; // 回风符（伪紫 +2）
    if (this.run.characterId === 'xuanfu' && this.run.realm >= 2) maxDraw += 1; // 元婴玄符道+1重摇
    maxDraw = Math.max(1, maxDraw);

    const suppressedAffix = st.affixes.find((a) => a.id === 'elem_suppress');
    const charUses =
      this.run.characterId === 'tianji'
        ? (this.run.realm >= 2 ? 2 : 1)
        : this.run.characterId === 'fenlu'
          ? (this.run.realm >= 2 ? 2 : 1)
          : this.run.characterId === 'duohuo'
            ? 99
            : 0;

    return {
      index,
      redraw: maxDraw,
      maxDraw,
      pool: shuffle(runPool(this.run), this.rng),
      keep: [],
      fresh: [],
      selected: [],
      phase: 'seed',
      hpHalf: this.run.hpHalf,
      maxHpHalf: this.run.maxHpHalf,
      enemyHP: st.hp,
      enemyMaxHP: st.hp,
      damage: 0,
      used: 0,
      mods: {},
      chain: 0,
      pair: false,
      prev: '',
      rolled: [],
      receipt: null,
      bagUsed: false,
      charSkillUsesLeft: charUses,
      bloodBurnedThisHand: false,
      activeDebuffs: 0,
      divinationBet: null,
      turnReadyAt: 0,
      phase2Triggered: false,
      stolenCoins: 0,
      suppressedEl: suppressedAffix?.suppressedEl ?? null,
      sealedCharmIndex: null,
      lastEvents: [],
    };
  }

  pickOpeningCharm(charmId: number): boolean {
    if (this.run.pickedOpening) return false;
    if (!this.run.openingChoices.includes(charmId)) return false;
    this.run.charms.push(charmId);
    this.run.pickedOpening = true;
    // 若拿到回风符，立刻更新本局重摇次数
    if (charmId === 3) {
      this.battle.maxDraw += 1;
      this.battle.redraw += 1;
    }
    this.persist();
    return true;
  }

  private draw(k: number): Die[] {
    if (this.battle.pool.length < k) {
      // 兜底防爆池：极小骰池时自动洗回未在场骰子
      const onBoard = new Set([
        ...this.battle.keep.map((d) => d.id),
        ...this.battle.fresh.map((d) => d.id),
      ]);
      const refill = shuffle(runPool(this.run).filter((d) => !onBoard.has(d.id)), this.rng);
      this.battle.pool = refill.concat(this.battle.pool);
    }
    return this.battle.pool.splice(Math.max(0, this.battle.pool.length - k), k);
  }

  private grantImmuneReward(events: string[], label: string): void {
    this.run.immuneCount += 1;
    let extra = '';
    if (this.run.charms.includes(20)) {
      const bellGain = isCharmAscended(this.run, 20) ? 4 : 3;
      this.run.coins += bellGain;
      extra += `（清心铃 +${bellGain}点）`;
    }
    if (this.run.characterId === 'xuanfu' && this.run.realm >= 1) {
      this.run.coins += 2;
      extra += '（紫府道心 +2点）';
    }
    events.push(`道心稳固 · 免疫${label}${extra}`);
  }

  /** 应用 BOSS 回合开始时的负面词条（幽冥黑气、锁存阴风、蚀法禁符） */
  private applyBossTurnDebuffs(): string[] {
    const events: string[] = [];
    const st = this.currentStage();
    if (!st.affixes.length) return events;

    const diff = getDifficulty(this.run.realm);
    const resist = effectiveResist(this.run);
    let debuffCount = 0;

    // 1. 幽冥黑气：随机缠绕新骰点数为跳动马赛克（保留五行边框，上限最多 2~3 颗）
    const mist = st.affixes.find((a) => a.id === 'dark_mist');
    if (mist) {
      const baseNum = (mist.baseChance?.[0] ?? 1) + diff.bossDebuffBonus;
      const baseDen = mist.baseChance?.[1] ?? 3;
      const maxMist = this.run.realm >= 2 ? 3 : 2;
      const res = rollCappedDebuffs(this.battle.fresh.length, baseNum, baseDen, maxMist, {
        resistRate: resist,
        rng: this.rng,
      });
      for (const idx of res.hits) {
        this.battle.fresh[idx].blinded = true;
        this.battle.fresh[idx].blindedMode = 'pips';
        debuffCount++;
      }
      if (res.hits.length) events.push(`幽冥黑气遮蔽了 ${res.hits.length} 颗新骰点数！`);
      if (res.resistedCount > 0) this.grantImmuneReward(events, '黑气');
    }

    // 1b. 墨煞吞行：随机将新骰化作黑焰墨骰（隐去五行属性，保留纯白点数，上限最多 2~3 颗）
    const ink = st.affixes.find((a) => a.id === 'ink_veil');
    if (ink) {
      const baseNum = (ink.baseChance?.[0] ?? 1) + diff.bossDebuffBonus;
      const baseDen = ink.baseChance?.[1] ?? 3;
      const maxInk = this.run.realm >= 2 ? 3 : 2;
      const uncursedIndices = this.battle.fresh
        .map((d, idx) => (d.blinded ? -1 : idx))
        .filter((idx) => idx >= 0);
      const res = rollCappedDebuffs(uncursedIndices.length, baseNum, baseDen, maxInk, {
        resistRate: resist,
        rng: this.rng,
      });
      for (const hitPos of res.hits) {
        const idx = uncursedIndices[hitPos];
        this.battle.fresh[idx].blinded = true;
        this.battle.fresh[idx].blindedMode = 'elem';
        debuffCount++;
      }
      if (res.hits.length) events.push(`墨煞吞行隐去了 ${res.hits.length} 颗新骰五行！`);
      if (res.resistedCount > 0) this.grantImmuneReward(events, '墨煞');
    }

    // 2. 锁存阴风：有概率锁住最右 1 颗存骰
    const lockAff = st.affixes.find((a) => a.id === 'lock_hold');
    if (lockAff && this.battle.keep.length > 0) {
      const baseNum = (lockAff.baseChance?.[0] ?? 1) + diff.bossDebuffBonus;
      const baseDen = lockAff.baseChance?.[1] ?? 3;
      const ev = rollChance(baseNum, baseDen, 'debuff', { resistRate: resist, rng: this.rng });
      if (ev.resisted) {
        this.grantImmuneReward(events, '锁存');
      } else if (ev.hit) {
        this.battle.keep[this.battle.keep.length - 1].locked = true;
        debuffCount++;
        events.push('锁存阴风封印了最右存骰 1 回合！');
      }
    }

    // 3. 蚀法禁符：有概率封印最右 1 张符箓
    this.battle.sealedCharmIndex = null;
    const sealAff = st.affixes.find((a) => a.id === 'seal_charm');
    if (sealAff && this.run.charms.length > 0) {
      const baseNum = (sealAff.baseChance?.[0] ?? 1) + diff.bossDebuffBonus;
      const baseDen = sealAff.baseChance?.[1] ?? 3;
      const ev = rollChance(baseNum, baseDen, 'debuff', { resistRate: resist, rng: this.rng });
      if (ev.resisted) {
        this.grantImmuneReward(events, '封符');
      } else if (ev.hit) {
        this.battle.sealedCharmIndex = this.run.charms.length - 1;
        const cName = CHARMS[this.run.charms[this.battle.sealedCharmIndex]]?.name ?? '符箓';
        debuffCount++;
        events.push(`蚀法禁符封印了【${cName}】1 回合！`);
      }
    }

    this.battle.activeDebuffs = debuffCount + (this.battle.suppressedEl ? 1 : 0);
    return events;
  }

  seedDice(deferLuckCoins = false): LuckReward | null {
    if (this.battle.phase !== 'seed') return null;
    this.battle.keep = this.battle.rolled = this.draw(3);
    this.battle.phase = 'ready';
    const r = luck(this.battle.rolled, this.run, this.rng);
    this.battle.rolled = [];
    if (r.value > 0 && !deferLuckCoins) this.run.coins += r.value;
    this.battle.lastEvents = r.value > 0 ? [`${r.names} 购买点 +${r.value}`] : [];
    return r.value > 0 ? r : null;
  }

  rollFresh(nowMs: number = Date.now(), deferLuckCoins = false): { luckReward: LuckReward | null; events: string[] } {
    if (this.battle.phase !== 'ready') return { luckReward: null, events: [] };
    for (const d of this.battle.keep) d.locked = false;
    this.battle.fresh = this.battle.rolled = this.draw(5).map((d) => ({ ...d, blinded: false, blindedMode: undefined }));
    this.battle.selected = [];
    this.battle.bloodBurnedThisHand = false;
    this.battle.phase = 'choose';
    this.battle.turnReadyAt = nowMs;

    const r = luck(this.battle.rolled, this.run, this.rng);
    this.battle.rolled = [];
    if (r.value > 0 && !deferLuckCoins) this.run.coins += r.value;

    const events = this.applyBossTurnDebuffs();
    if (r.value > 0) events.unshift(`${r.names} 购买点 +${r.value}`);
    this.battle.lastEvents = events;
    return { luckReward: r.value > 0 ? r : null, events };
  }

  rerollLoose(nowMs: number = Date.now(), deferLuckCoins = false): { luckReward: LuckReward | null; rerolledIds: string[] } {
    if (this.battle.phase !== 'choose' || this.battle.redraw <= 0) {
      return { luckReward: null, rerolledIds: [] };
    }
    const looseIndices: number[] = [];
    this.battle.fresh.forEach((d, i) => {
      if (!this.battle.selected.includes(d.id)) looseIndices.push(i);
    });
    if (!looseIndices.length) return { luckReward: null, rerolledIds: [] };

    const count = Math.min(looseIndices.length, Math.max(1, this.battle.pool.length));
    const drawn = this.draw(count).map((d) => ({ ...d, blinded: false, blindedMode: undefined }));
    const rerolledIds: string[] = [];
    for (let k = 0; k < drawn.length; k++) {
      const slot = looseIndices[k];
      this.battle.fresh[slot] = drawn[k];
      rerolledIds.push(drawn[k].id);
    }
    this.battle.redraw -= 1;
    this.battle.turnReadyAt = nowMs; // 重摇后刷新灵光刃 5 秒计时
    const r = luck(drawn, this.run, this.rng);
    if (r.value > 0 && !deferLuckCoins) this.run.coins += r.value;
    return { luckReward: r.value > 0 ? r : null, rerolledIds };
  }

  /** 配合飞行金币动画：金徽飞抵左上购买点瞬间入账 */
  creditLuckCoins(value: number): void {
    if (value > 0) {
      this.run.coins += value;
      this.persist();
    }
  }

  /** 1:1 复刻 v14.2 全部重洗：扣 2 点清空台面回到 seed，以便连续播两段完整摇盅动画 */
  washPoolToSeed(): boolean {
    if (this.run.coins < 2) return false;
    if (this.battle.phase !== 'choose' && !(this.battle.phase === 'ready' && this.battle.used > 0)) {
      return false;
    }
    this.run.coins -= 2;
    this.battle.keep = [];
    this.battle.fresh = [];
    this.battle.selected = [];
    this.battle.mods = {};
    this.battle.pool = shuffle(runPool(this.run), this.rng);
    this.battle.phase = 'seed';
    this.battle.lastEvents = ['全部重洗（-2 购买点）'];
    return true;
  }

  /** 拖拽支持：把骰子放进/替换指定出骰槽，或两出骰槽互换，或拖回退选 */
  swapCastSlots(fromIdx: number, toIdx: number): void {
    if (this.battle.phase !== 'choose') return;
    if (fromIdx < 0 || fromIdx >= this.battle.selected.length) return;
    if (toIdx >= 0 && toIdx < this.battle.selected.length) {
      const tmp = this.battle.selected[fromIdx];
      this.battle.selected[fromIdx] = this.battle.selected[toIdx];
      this.battle.selected[toIdx] = tmp;
    } else {
      const [id] = this.battle.selected.splice(fromIdx, 1);
      this.battle.selected.push(id);
    }
  }

  placeDieInCast(dieId: string, castSlotIdx: number): { readyToCast: boolean } {
    if (this.battle.phase !== 'choose') return { readyToCast: false };
    const die = [...this.battle.keep, ...this.battle.fresh].find((d) => d.id === dieId);
    if (!die || die.locked || this.battle.selected.includes(dieId)) return { readyToCast: false };
    if (castSlotIdx >= 0 && castSlotIdx < this.battle.selected.length) {
      this.battle.selected[castSlotIdx] = dieId;
    } else if (this.battle.selected.length < 5) {
      this.battle.selected.push(dieId);
    }
    return { readyToCast: this.battle.selected.length === 5 };
  }

  removeCastSlot(castSlotIdx: number): boolean {
    if (this.battle.phase !== 'choose') return false;
    if (castSlotIdx < 0 || castSlotIdx >= this.battle.selected.length) return false;
    this.battle.selected.splice(castSlotIdx, 1);
    return true;
  }

  washPool(nowMs: number = Date.now()): boolean {
    if (this.run.coins < 2) return false;
    if (this.battle.phase !== 'choose' && !(this.battle.phase === 'ready' && this.battle.used > 0)) {
      return false;
    }
    this.run.coins -= 2;
    this.battle.pool = shuffle(runPool(this.run), this.rng);
    this.battle.keep = this.draw(3);
    this.battle.fresh = this.draw(5).map((d) => ({ ...d, blinded: false, blindedMode: undefined }));
    this.battle.selected = [];
    this.battle.mods = {};
    this.battle.phase = 'choose';
    this.battle.turnReadyAt = nowMs;
    this.battle.lastEvents = ['全部重洗完成（-2 购买点）'];
    return true;
  }

  toggleSelect(dieId: string): { selected: boolean; readyToCast: boolean } {
    if (this.battle.phase !== 'choose') return { selected: false, readyToCast: false };
    const idx = this.battle.selected.indexOf(dieId);
    if (idx >= 0) {
      this.battle.selected.splice(idx, 1);
      return { selected: false, readyToCast: false };
    }
    if (this.battle.selected.length >= 5) return { selected: false, readyToCast: false };
    const die = [...this.battle.keep, ...this.battle.fresh].find((d) => d.id === dieId);
    if (!die || die.locked) return { selected: false, readyToCast: false };
    this.battle.selected.push(dieId);
    return { selected: true, readyToCast: this.battle.selected.length === 5 };
  }

  /**
   * 角色主动技：
   * - 天机卦：翻转目标骰子点数（1↔6, 2↔5, 3↔4），元婴起附带「玄」印
   * - 焚炉丹：将目标废骰永久投入丹炉焚毁，同五行全池永久 +4（化神 +8）基础点，并补抽 1 颗新骰
   * - 堕火魔：主动燃血（-2 半格，元婴起 -1 半格，不致死），当手独立 ×2（化神 ×2.5）+ 万能业火骰
   */
  useCharacterSkill(targetDieId?: string): { ok: boolean; msg: string } {
    if (this.battle.phase !== 'choose') return { ok: false, msg: '需在选骰阶段发动角色技能' };
    const cid = this.run.characterId;

    if (cid === 'duohuo') {
      if (this.battle.bloodBurnedThisHand) return { ok: false, msg: '本手已燃血祭魔' };
      const costHalf = this.run.realm >= 2 ? 1 : 2;
      if (this.battle.hpHalf <= costHalf) return { ok: false, msg: '血量不足，无法继续燃血' };
      this.battle.hpHalf -= costHalf;
      this.run.hpHalf = this.battle.hpHalf;
      this.battle.bloodBurnedThisHand = true;
      // 给当前选中（或第一颗新骰）赋予万能业火
      const allTargets = this.run.realm >= 2
        ? [...this.battle.fresh, ...this.battle.keep]
        : [this.battle.fresh[0] ?? this.battle.keep[0]].filter(Boolean);
      for (const d of allTargets) {
        this.battle.mods[d.id] = { ...(this.battle.mods[d.id] || {}), wildEl: true };
      }
      return {
        ok: true,
        msg: this.run.realm >= 2 ? '燃血 -0.5 格：本手全骰化作万能业火！' : '燃血 -1.0 格：本手独立 ×2 祭魔！',
      };
    }

    if (this.battle.charSkillUsesLeft <= 0) {
      return { ok: false, msg: '本局角色主动技次数已用完' };
    }

    const board = [...this.battle.keep, ...this.battle.fresh];
    const target = targetDieId ? board.find((d) => d.id === targetDieId) : board.find((d) => !this.battle.selected.includes(d.id));
    if (!target) return { ok: false, msg: '请先选择 1 颗目标骰子' };

    if (cid === 'tianji') {
      const vis = this.visibleDie(target);
      const flipped = 7 - vis.n;
      this.battle.mods[target.id] = {
        ...(this.battle.mods[target.id] || {}),
        n: flipped,
        tempMark: this.run.realm >= 2 ? '玄' : '术',
      };
      target.blinded = false;
      target.blindedMode = undefined;
      this.battle.charSkillUsesLeft -= 1;
      return { ok: true, msg: `乾坤翻面：${vis.el}${vis.n} → ${vis.el}${flipped}！` };
    }

    if (cid === 'fenlu') {
      const currentPoolSize = runPool(this.run).length;
      if (currentPoolSize <= 12) return { ok: false, msg: '骰池已精炼至 12 颗极限！' };
      this.run.burnedDieIds.push(target.id);
      const addChips = this.run.realm >= 3 ? 8 : 4;
      this.run.elemBonusChips[target.el] = (this.run.elemBonusChips[target.el] || 0) + addChips;
      this.battle.charSkillUsesLeft -= 1;
      // 取消选中并从桌面替换一颗新骰
      this.battle.selected = this.battle.selected.filter((id) => id !== target.id);
      const freshIdx = this.battle.fresh.findIndex((d) => d.id === target.id);
      const keepIdx = this.battle.keep.findIndex((d) => d.id === target.id);
      const [replacement] = this.draw(1);
      if (freshIdx >= 0 && replacement) this.battle.fresh[freshIdx] = replacement;
      else if (keepIdx >= 0 && replacement) this.battle.keep[keepIdx] = replacement;
      // 同步已上桌同五行骰子的永久点数
      for (const d of [...this.battle.keep, ...this.battle.fresh, ...this.battle.pool]) {
        if (d.el === target.el) d.bonusChips = (d.bonusChips || 0) + addChips;
      }
      return { ok: true, msg: `入炉焚毁 ${target.el}${target.n}：全池${target.el}行永久 +${addChips} 点！` };
    }

    return { ok: false, msg: '该角色为被动流派，无需手动发动' };
  }

  castRelic(targets: Die[], param?: number | ElementType): { ok: boolean; msg: string } {
    if (this.run.bag === null || this.battle.bagUsed || this.battle.phase !== 'choose') {
      return { ok: false, msg: '当前无法施法' };
    }
    const mods = transformDice(this.run.bag, targets.map((d) => this.visibleDie(d)), param);
    if (!Object.keys(mods).length) return { ok: false, msg: '目标骰面未发生变化' };
    Object.assign(this.battle.mods, mods);
    for (const d of targets) { d.blinded = false; d.blindedMode = undefined; }
    this.battle.bagUsed = true;
    return { ok: true, msg: `施放【${RELICS[this.run.bag].name}】成功！` };
  }

  castSelectedHand(nowMs: number = Date.now()): CastOutcome {
    if (this.battle.phase !== 'choose' || this.battle.selected.length !== 5) {
      throw new Error('Cannot cast hand unless 5 dice are selected in choose phase');
    }
    const events: string[] = [];
    const st = this.currentStage();

    // 出手揭晓黑气骰真身，并预先计算留在桌上的 3 颗存骰（供藏锋诀方案 A 当手即时判定）
    const keptSnapshot = this.battle.keep.map((d) => this.visibleDie(d));
    const freshSnapshot = this.battle.fresh.map((d) => this.visibleDie(d));
    for (const d of this.battle.fresh) { d.blinded = false; d.blindedMode = undefined; }
    const hand = this.selectedDice();
    const leftToRight = [4, 3, 0, 2, 1].map((i) => this.battle.fresh[i]).filter(Boolean);
    const kept = this.battle.keep
      .concat(leftToRight)
      .filter((d) => !this.battle.selected.includes(d.id))
      .slice(0, 3)
      .map((d) => ({ ...d, blinded: false, blindedMode: undefined, locked: false }));
    const remainingPair = dieCount(kept, 'n') >= 2;
    const elapsedMs = this.battle.turnReadyAt > 0 ? Math.max(0, nowMs - this.battle.turnReadyAt) : 99999;

    const score = calcHand(hand, this.run, this.battle, { elapsedMs, rng: this.rng, remainingPair });

    // BOSS「禁复无常」检查
    const ignoreBossSuppress =
      this.run.characterId === 'lingguang' && this.run.realm >= 2 && score.speedTier === 2;
    if (
      !ignoreBossSuppress &&
      st.affixes.some((a) => a.id === 'no_repeat') &&
      this.battle.prev &&
      this.battle.prev === score.pName &&
      score.pName !== '散点'
    ) {
      score.total = Math.max(1, Math.round(score.total * 0.5));
      score.bossReduced = '禁复无常（重复牌型伤害减半）';
    }

    // 灵光刃连斩维护与化神返还重摇
    if (this.run.characterId === 'lingguang') {
      if ((score.speedTier || 0) > 0) {
        this.run.speedStreak = Math.min(5, (this.run.speedStreak || 0) + 1);
        if (this.run.realm >= 3 && score.speedTier === 2) {
          const ev = rollChance(1, 2, 'luck', { luckBonus: effectiveLuck(this.run), rng: this.rng });
          if (ev.hit) {
            this.battle.redraw += 1;
            events.push('太虚光影 · 返还 1 次重摇！');
          }
        }
      } else {
        this.run.speedStreak = 0;
      }
    }

    // 正向概率连爆成就统计 + 化神天机卦奖励
    const hadLuckProc = score.effects.some((e) => e.kind === 'luck');
    if (hadLuckProc) {
      this.run.luckHitStreak += 1;
      this.run.maxLuckHitStreak = Math.max(this.run.maxLuckHitStreak, this.run.luckHitStreak);
      if (this.run.characterId === 'tianji' && this.run.realm >= 3) {
        this.run.coins += 3;
        events.push('众星拱命 · 气运爆发 +3 购买点！');
      }
    }

    // 未打出的 3 颗回存
    this.battle.keep = kept;
    this.battle.fresh = [];
    this.battle.selected = [];
    this.battle.mods = {};
    this.battle.bloodBurnedThisHand = false;
    this.battle.prev = score.pName;
    this.battle.chain = score.chain;
    this.battle.pair = remainingPair;
    const prevShuangxiu = this.run.shuangxiu || 0;
    if (score.nextShuangxiu !== prevShuangxiu) {
      this.run.shuangxiu = score.nextShuangxiu;
      if (score.nextShuangxiu < prevShuangxiu) {
        events.push(`双修功中断：累积倍率减半（+${prevShuangxiu} → +${score.nextShuangxiu}）`);
      }
    }
    this.run.bestHit = Math.max(this.run.bestHit || 0, score.total);
    this.profile.records.bestHit = Math.max(this.profile.records.bestHit, score.total);

    this.battle.used += 1;
    this.battle.damage += score.total;
    const prevEnemyHp = this.battle.enemyHP;
    this.battle.enemyHP = Math.max(0, this.battle.enemyHP - score.total);

    // 第 40 关化神 BOSS「天劫二相」：首次降到 50% 以下时触发护盾
    let phase2TriggeredNow = false;
    if (
      this.battle.enemyHP > 0 &&
      !this.battle.phase2Triggered &&
      st.affixes.some((a) => a.id === 'heavenly_phase2') &&
      this.battle.enemyHP <= Math.floor(this.battle.enemyMaxHP * 0.5)
    ) {
      this.battle.phase2Triggered = true;
      phase2TriggeredNow = true;
      const shield = Math.round((this.battle.enemyMaxHP * 0.25) / 10) * 10;
      this.battle.enemyHP += shield;
      events.push(`天劫二相触发！鬼王引动天雷护盾 +${shield} HP！`);
    }

    let enemyKilled = false;
    let playerLost = false;
    let playerDamageHalf = 0;
    let clearedMainNow = false;
    let unlocks: { unlockedChar?: CharacterId; unlockedRealm?: RealmTier } | undefined;

    if (this.battle.enemyHP <= 0) {
      enemyKilled = true;
      this.battle.phase = 'cleared';
      // 堕火魔溢出吸血
      if (this.run.characterId === 'duohuo') {
        const overkill = score.total - prevEnemyHp;
        if (this.run.realm >= 3 && overkill > 0) {
          this.battle.hpHalf = Math.min(this.battle.maxHpHalf, this.battle.hpHalf + 2);
          events.push('业火寂灭 · 溢出斩杀吸回 1.0 格血！');
        } else if (this.run.realm >= 1 && this.battle.hpHalf <= Math.floor(this.battle.maxHpHalf / 2)) {
          this.battle.hpHalf = Math.min(this.battle.maxHpHalf, this.battle.hpHalf + 1);
          events.push('浴血回魂 · 吸回 0.5 格血！');
        }
      }

      const receipt = victory(this.battle.hpHalf, this.battle.maxHpHalf, st.boss, this.run.realm);
      this.battle.receipt = receipt;
      this.run.coins += receipt.base + receipt.bonus + receipt.bossBonus;
      if (this.battle.stolenCoins > 0) {
        const returned = this.battle.stolenCoins * 2;
        this.run.coins += returned;
        events.push(`击败劫财鬼王 · 双倍夺回 ${returned} 购买点！`);
        this.battle.stolenCoins = 0;
      }
      this.run.hpHalf = receipt.nextHpHalf;
      this.profile.records.maxStage = Math.max(this.profile.records.maxStage, st.stageNum);

      // 易逝贴纸符倒计时
      for (const id of [...this.run.charms]) {
        const meta = this.run.charmMeta[id];
        if (meta?.sticker === 'fleeting') {
          meta.ttl = (meta.ttl ?? 3) - 1;
          if (meta.ttl <= 0) {
            this.run.charms = this.run.charms.filter((x) => x !== id);
            if (id === 7) this.run.chengsheng = 0;
            if (id === 12) this.run.shuangxiu = 0;
            delete this.run.charmMeta[id];
            events.push(`易逝符箓【${CHARMS[id]?.name}】灵气散尽化烟`);
          }
        }
      }

      // 第 40 关终极通关解锁横纵双轴！
      if (st.stageNum === CLEAR_STAGE && !this.run.clearedMain) {
        this.run.clearedMain = true;
        clearedMainNow = true;
        unlocks = applyClearUnlocks(this.profile, this.run.characterId, this.run.realm);
      }

      platform.submitScore('bestHit', this.profile.records.bestHit);
      platform.submitScore('endless', this.profile.records.maxStage);
    } else {
      // 敌方反击（默认 1.0 格 = 2 半格；破甲重击 BOSS 概率 1.5 格 = 3 半格）
      playerDamageHalf = 2;
      const diff = getDifficulty(this.run.realm);
      const resist = effectiveResist(this.run);

      const heavy = st.affixes.find((a) => a.id === 'heavy_strike');
      if (heavy) {
        const ev = rollChance(
          (heavy.baseChance?.[0] ?? 1) + diff.bossDebuffBonus,
          heavy.baseChance?.[1] ?? 2,
          'debuff',
          { resistRate: resist, rng: this.rng },
        );
        if (ev.resisted) {
          this.grantImmuneReward(events, '破甲重击');
        } else if (ev.hit) {
          playerDamageHalf = 3; // 1.5 格血！
          events.push('BOSS 破甲重击！造成 1.5 格重伤！');
        }
      }

      const thief = st.affixes.find((a) => a.id === 'coin_thief');
      if (thief && this.run.coins > 0) {
        const ev = rollChance(
          (thief.baseChance?.[0] ?? 1) + diff.bossDebuffBonus,
          thief.baseChance?.[1] ?? 2,
          'debuff',
          { resistRate: resist, rng: this.rng },
        );
        if (ev.resisted) {
          this.grantImmuneReward(events, '劫财');
        } else if (ev.hit) {
          const steal = Math.min(2, this.run.coins);
          this.run.coins -= steal;
          this.battle.stolenCoins += steal;
          events.push(`百鬼劫财！偷走 ${steal} 购买点（击杀双倍吐回）`);
        }
      }

      this.battle.hpHalf = Math.max(0, this.battle.hpHalf - playerDamageHalf);
      this.run.hpHalf = this.battle.hpHalf;
      this.run.damageTakenTotal += playerDamageHalf;
      if (this.battle.hpHalf <= 0) {
        playerLost = true;
        this.battle.phase = 'lost';
      } else {
        this.battle.phase = 'ready';
      }
    }

    // 乘胜追击（方案 A）：连续触发必杀（单手 ≥1,800，含超必杀）每次 +0.15×（上限 ×2），断必杀或击败 BOSS 后重置
    if (this.run.charms.includes(7)) {
      const prevCs = this.run.chengsheng || 0;
      if (enemyKilled && st.boss) {
        this.run.chengsheng = 0;
        if (prevCs > 0) events.push('过境斩魔：乘胜追击层数重置');
      } else if (powerOf(score.total) >= 4) {
        this.run.chengsheng = Math.min(10, prevCs + 1);
      } else {
        this.run.chengsheng = 0;
        if (prevCs > 0) events.push('必杀中断：乘胜追击重置');
      }
    }

    const newAchievements = evaluateAchievements(this.profile, this.run, clearedMainNow);
    this.handHistory.push({
      kept: keptSnapshot,
      fresh: freshSnapshot,
      dice: hand,
      score,
      nextKeep: kept.slice(),
      enemyHP: this.battle.enemyHP,
      hpHalf: this.battle.hpHalf,
    });
    this.battle.lastEvents = events;
    this.persist();

    return {
      score,
      stage: st,
      enemyKilled,
      playerLost,
      playerDamageHalf,
      clearedMainNow,
      phase2TriggeredNow,
      unlocks,
      newAchievements,
      events,
    };
  }

  shouldOpenShopAfterClear(): boolean {
    const stageNum = this.battle.index + 1;
    return stageNum % 3 === 0;
  }

  openShop(): ShopState {
    const diff = getDifficulty(this.run.realm);
    const charms = shopCharmOffers(this.run, this.run.shopCharmSlots || 3, diff.enableStickers, [], this.rng);
    const curios = curioChoices(this.run.shopSlots, [], this.rng);
    const shop: ShopState = {
      charms,
      curios,
      refreshes: 0,
      refreshCost: 4,
      healedThisShop: false,
      quenchUsed: false,
    };
    this.run.shop = shop;
    this.persist();
    return shop;
  }

  /** 轨 A：启动同名符箓摇骰升阶仪式（立即扣点并锁定该货架格，防刷新悔棋） */
  startCharmAscendRitual(offerIdx: number): {
    ok: boolean;
    msg: string;
    charmId?: number;
    offerIdx?: number;
    spec?: AscendRitualSpec;
  } {
    const shop = this.run.shop;
    if (!shop) return { ok: false, msg: '黑市未开启' };
    const offer = shop.charms[offerIdx];
    if (!offer || offer.sold) return { ok: false, msg: '该符箓已售罄' };
    const def = CHARMS[offer.id];
    if (!this.run.charms.includes(offer.id)) return { ok: false, msg: '未持有同名符箓' };
    if (isCharmAscended(this.run, offer.id)) return { ok: false, msg: `【${def.name}】已达最高伪升阶` };
    if (offer.ascended) return { ok: false, msg: '稀世成品可直接稳升，无需摇骰' };
    if (this.run.coins < offer.price) return { ok: false, msg: `购买点不足（需 ${offer.price} 点）` };

    this.run.coins -= offer.price;
    offer.sold = true;
    offer.failedAscend = true; // 默认未成，待摇出目标后改为 false
    const targetEl = resolveOfferAscendEl(offer);
    const spec = ascendRitualSpec(def.tier, targetEl, this.run);
    this.persist();
    return {
      ok: true,
      msg: `开启【${def.name}】摇骰升阶仪式`,
      charmId: offer.id,
      offerIdx,
      spec,
    };
  }

  /** 轨 A：执行一轮炼符摇骰（自动保留已锁定的目标五行骰，只摇剩余杂骰） */
  rollCharmAscendDice(spec: AscendRitualSpec, lockedCount: number, rollIndex: number): AscendRollStep {
    const rollCount = Math.max(0, spec.diceCount - lockedCount);
    const dice: Die[] = [];
    const matchedIndices: number[] = [];
    for (let i = 0; i < rollCount; i++) {
      const el = ELEMENTS[Math.floor(this.rng() * ELEMENTS.length)];
      const n = 1 + Math.floor(this.rng() * 6);
      dice.push({ id: `asc-${rollIndex}-${i}-${el}-${n}`, el, n });
      if (el === spec.targetEl) matchedIndices.push(i);
    }
    const newLockedCount = Math.min(spec.diceCount, lockedCount + matchedIndices.length);
    const succeeded = newLockedCount >= spec.targetCount;
    const isLuckRoll = rollIndex > spec.baseRolls;
    const rollsLeft = Math.max(0, spec.totalRolls - rollIndex);
    return { dice, matchedIndices, newLockedCount, succeeded, isLuckRoll, rollsLeft };
  }

  /** 轨 A：结算摇骰升阶结果并持久化 */
  finishCharmAscendRitual(
    offerIdx: number,
    charmId: number,
    succeeded: boolean,
  ): { ok: boolean; msg: string; ascendedHit: boolean } {
    const def = CHARMS[charmId];
    const offer = this.run.shop?.charms[offerIdx];
    if (succeeded) {
      const meta = (this.run.charmMeta[charmId] = this.run.charmMeta[charmId] || {});
      meta.level = 1;
      if (offer) offer.failedAscend = false;
      this.persist();
      return {
        ok: true,
        ascendedHit: true,
        msg: `升阶成功！【${def.name}】晋升为【${charmGradeLabel(def.tier, true)}】！`,
      };
    }
    if (offer) offer.failedAscend = true;
    this.persist();
    return {
      ok: true,
      ascendedHit: false,
      msg: `升阶失败，【${def.name}】未能突破（购买点不予返还）`,
    };
  }

  buyShopCharm(offerIdx: number, replaceCharmId?: number): { ok: boolean; msg: string; ascendedHit?: boolean } {
    const shop = this.run.shop;
    if (!shop) return { ok: false, msg: '黑市未开启' };
    const offer = shop.charms[offerIdx];
    if (!offer || offer.sold) return { ok: false, msg: '该符箓已售罄' };

    const def = CHARMS[offer.id];
    const alreadyOwned = this.run.charms.includes(offer.id);

    // 情况 1 & 2：刷到已持有同名符箓（轨 A 摇骰升阶 / 轨 B 2.0 倍直出稀世伪阶稳升）
    if (alreadyOwned) {
      if (isCharmAscended(this.run, offer.id)) {
        return { ok: false, msg: `【${def.name}】已达最高伪升阶` };
      }
      if (this.run.coins < offer.price) {
        return { ok: false, msg: `购买点不足（需 ${offer.price} 点）` };
      }

      if (offer.ascended) {
        this.run.coins -= offer.price;
        offer.sold = true;
        const meta = (this.run.charmMeta[offer.id] = this.run.charmMeta[offer.id] || {});
        meta.level = 1;
        this.persist();
        return {
          ok: true,
          ascendedHit: true,
          msg: `稀世直升！【${def.name}】晋升为【${charmGradeLabel(def.tier, true)}】！`,
        };
      }

      // 无界面直接调用时，完整按轨 A 摇骰炼符规则同步执行
      const st = this.startCharmAscendRitual(offerIdx);
      if (!st.ok || !st.spec || st.charmId === undefined) return { ok: false, msg: st.msg };
      let locked = 0;
      let hit = false;
      for (let r = 1; r <= st.spec.totalRolls; r++) {
        const step = this.rollCharmAscendDice(st.spec, locked, r);
        locked = step.newLockedCount;
        if (step.succeeded) {
          hit = true;
          break;
        }
      }
      return this.finishCharmAscendRitual(offerIdx, st.charmId, hit);
    }

    // 情况 3：购入未持有的新符（普通或 1.5 倍直出伪阶成品）
    let discount = 0;
    if (this.run.charms.length >= 3) {
      if (replaceCharmId === undefined || !this.run.charms.includes(replaceCharmId)) {
        return { ok: false, msg: '符箓槽已满（3/3），请选择要折抵替换的旧符' };
      }
      if (this.run.charmMeta[replaceCharmId]?.sticker === 'eternal') {
        return { ok: false, msg: '心魔绑定符不可替换或出售' };
      }
      discount = charmSellValue(replaceCharmId, isCharmAscended(this.run, replaceCharmId));
    }

    const netCost = Math.max(0, offer.price - discount);
    if (this.run.coins < netCost) return { ok: false, msg: `购买点不足（需 ${netCost} 点）` };

    this.run.coins -= netCost;
    if (replaceCharmId !== undefined) {
      const idx = this.run.charms.indexOf(replaceCharmId);
      if (idx >= 0) this.run.charms.splice(idx, 1);
      if (replaceCharmId === 7) this.run.chengsheng = 0;
      if (replaceCharmId === 12) this.run.shuangxiu = 0;
      delete this.run.charmMeta[replaceCharmId];
    }
    this.run.charms.push(offer.id);
    if (offer.ascended || offer.sticker) {
      this.run.charmMeta[offer.id] = {
        level: offer.ascended ? 1 : undefined,
        sticker: offer.sticker,
        ttl: offer.sticker === 'fleeting' ? 3 : undefined,
      };
    }
    offer.sold = true;
    this.persist();
    const tag = offer.ascended ? `【${charmGradeLabel(def.tier, true)}】` : '';
    return { ok: true, ascendedHit: offer.ascended, msg: `购入${tag}【${def.name}】！` };
  }

  sellCharm(charmId: number): { ok: boolean; msg: string } {
    if (!this.run.charms.includes(charmId)) return { ok: false, msg: '未装备该符箓' };
    if (this.run.charmMeta[charmId]?.sticker === 'eternal') {
      return { ok: false, msg: '心魔绑定符无法出售' };
    }
    const refund = charmSellValue(charmId, isCharmAscended(this.run, charmId));
    this.run.charms = this.run.charms.filter((id) => id !== charmId);
    if (charmId === 7) this.run.chengsheng = 0;
    if (charmId === 12) this.run.shuangxiu = 0;
    delete this.run.charmMeta[charmId];
    this.run.coins += refund;
    this.persist();
    return { ok: true, msg: `出售【${CHARMS[charmId].name}】得 +${refund} 点` };
  }

  sellRelic(): { ok: boolean; msg: string } {
    if (this.run.bag === null) return { ok: false, msg: '未装备随身法器' };
    const rel = RELICS[this.run.bag];
    const refund = sellValue(rel.cost);
    this.run.bag = null;
    this.battle.bagUsed = false;
    this.run.coins += refund;
    this.persist();
    return { ok: true, msg: `出售法器【${rel.name}】得 +${refund} 点` };
  }

  buyShopCurio(
    curioIdx: number,
    mode: 'equip' | 'refine' = 'equip',
    chosenEl?: ElementType,
    chosenN?: number,
  ): { ok: boolean; msg: string } {
    const shop = this.run.shop;
    if (!shop) return { ok: false, msg: '黑市未开启' };
    const item = shop.curios[curioIdx];
    if (!item || item.sold) return { ok: false, msg: '该奇珍已售罄' };

    if (item.kind === 'scroll') {
      const sc = SCROLLS[item.id];
      if (this.run.coins < sc.cost) return { ok: false, msg: `购买点不足（需 ${sc.cost} 点）` };
      this.run.coins -= sc.cost;
      this.run.levels[sc.id] = (this.run.levels[sc.id] || 0) + 1;
      item.sold = true;
      this.persist();
      return { ok: true, msg: `研读【${sc.name}】：${sc.summary}` };
    }

    const rel = RELICS[item.id];
    const discount = mode === 'equip' && this.run.bag !== null ? sellValue(RELICS[this.run.bag].cost) : 0;
    const netCost = Math.max(0, rel.cost - discount);
    if (this.run.coins < netCost) return { ok: false, msg: `购买点不足（需 ${netCost} 点）` };
    this.run.coins -= netCost;
    item.sold = true;

    if (mode === 'refine') {
      const spirit = makeSpiritDie(rel.id, this.run, chosenEl, chosenN);
      this.run.nextDieId += 1;
      this.run.extraDice.push(spirit);
      this.persist();
      return { ok: true, msg: `炼化入池：新增【${spirit.el}${spirit.n}·${spirit.mark}】灵骰！` };
    }

    this.run.bag = rel.id;
    this.persist();
    return { ok: true, msg: `装备法器【${rel.name}】！` };
  }

  /** 黑市「炼器淬炼」：平价 7 点赌符箓升品（1/3 基础概率 + 气运 + 失败叠火候保底！） */
  quenchCharm(charmId: number): { ok: boolean; hit: boolean; msg: string } {
    const shop = this.run.shop;
    if (!shop || shop.quenchUsed) return { ok: false, hit: false, msg: '本场黑市已淬炼过' };
    if (!this.run.charms.includes(charmId)) return { ok: false, hit: false, msg: '未装备该符箓' };
    const cost = 7;
    if (this.run.coins < cost) return { ok: false, hit: false, msg: `购买点不足（需 ${cost} 点）` };
    this.run.coins -= cost;
    shop.quenchUsed = true;

    const danBonus = this.run.characterId === 'fenlu' && this.run.realm >= 1 ? 1 : 0;
    const baseNum = 1 + this.run.quenchPity + danBonus;
    const ev = rollChance(baseNum, 3, 'luck', { luckBonus: effectiveLuck(this.run), rng: this.rng });
    if (ev.hit) {
      this.run.quenchPity = 0;
      const meta = (this.run.charmMeta[charmId] = this.run.charmMeta[charmId] || {});
      meta.level = (meta.level || 0) + 1;
      this.persist();
      return {
        ok: true,
        hit: true,
        msg: `淬炼成功(${ev.label})！【${CHARMS[charmId].name}】晋升至 +${meta.level} 阶！`,
      };
    }

    this.run.quenchPity = Math.min(2, this.run.quenchPity + 1);
    let extra = `火候 +1（下次保底提升）`;
    if (this.run.characterId === 'fenlu' && this.run.realm >= 1) {
      this.run.elemBonusChips['火'] += 15;
      extra = '文武火候触发：火行全池永久 +15 点！';
    }
    this.persist();
    return { ok: true, hit: false, msg: `机缘未至(${ev.label})，${extra}` };
  }

  buyHeal(): { ok: boolean; msg: string } {
    const shop = this.run.shop;
    if (!shop || shop.healedThisShop) return { ok: false, msg: '本场回春丹已购' };
    if (this.run.hpHalf >= this.run.maxHpHalf) return { ok: false, msg: '道体气血已满' };
    const cost = healCost(this.run);
    if (this.run.coins < cost) return { ok: false, msg: `购买点不足（需 ${cost} 点）` };
    this.run.coins -= cost;
    this.run.heals += 1;
    this.run.hpHalf = Math.min(this.run.maxHpHalf, this.run.hpHalf + 4); // 回复 2.0 格
    shop.healedThisShop = true;
    this.persist();
    return { ok: true, msg: '服下回春丹，气血回复 +2.0 格！' };
  }

  refreshShop(): { ok: boolean; msg: string } {
    const shop = this.run.shop;
    if (!shop) return { ok: false, msg: '黑市未开启' };
    if (this.run.coins < shop.refreshCost) return { ok: false, msg: `购买点不足（需 ${shop.refreshCost} 点）` };
    this.run.coins -= shop.refreshCost;
    const diff = getDifficulty(this.run.realm);
    shop.charms = shopCharmOffers(this.run, this.run.shopCharmSlots || 3, diff.enableStickers, [], this.rng);
    shop.curios = curioChoices(this.run.shopSlots, [], this.rng);
    shop.refreshes += 1;
    shop.refreshCost += 2;
    this.persist();
    return { ok: true, msg: '黑市货架已刷新！' };
  }

  unlockShopCharmSlot(): { ok: boolean; msg: string } {
    const shop = this.run.shop;
    const cost = nextCharmSlotCost(this.run);
    if (!shop || cost === null) return { ok: false, msg: '符箓货架已全部解锁' };
    if (this.run.coins < cost) return { ok: false, msg: `购买点不足（需 ${cost} 点）` };
    this.run.coins -= cost;
    this.run.shopCharmSlots = 4;
    const diff = getDifficulty(this.run.realm);
    const extra = shopCharmOffers(
      this.run,
      1,
      diff.enableStickers,
      shop.charms.map((c) => c.id),
      this.rng,
    );
    shop.charms.push(...extra);
    this.persist();
    return { ok: true, msg: '解锁第 4 格符箓货架！' };
  }

  unlockShopSlot(): { ok: boolean; msg: string } {
    const shop = this.run.shop;
    const cost = nextSlotCost(this.run);
    if (!shop || cost === null) return { ok: false, msg: '货架已全部解锁' };
    if (this.run.coins < cost) return { ok: false, msg: `购买点不足（需 ${cost} 点）` };
    this.run.coins -= cost;
    this.run.shopSlots += 1;
    const extra = curioChoices(1, shop.curios, this.rng);
    shop.curios.push(...extra);
    this.persist();
    return { ok: true, msg: `解锁第 ${this.run.shopSlots} 格奇珍货架！` };
  }

  advanceToNextStage(): void {
    this.run.shop = null;
    this.run.stageIndex = this.battle.index + 1;
    this.handHistory = [];
    this.battle = this.createBattleState(this.run.stageIndex);
    this.persist();
  }

  retryCurrentStage(): void {
    // 战败重试本局，恢复至少满血开打本关
    this.run.hpHalf = Math.max(this.run.hpHalf, this.run.maxHpHalf);
    this.handHistory = [];
    this.battle = this.createBattleState(this.battle.index);
    this.persist();
  }
}
