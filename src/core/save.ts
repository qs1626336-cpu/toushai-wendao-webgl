import { platform } from '../platform';
import type { CharacterId, RunState, SaveProfile } from './types';

const PROFILE_KEY = 'toushai_wendao_profile_v1';
const CHECKPOINT_KEY = 'toushai_wendao_run_v1';

export function createDefaultProfile(): SaveProfile {
  return {
    version: 1,
    unlockedRealms: {
      xuanfu: 0, // 初始开放：玄符道 · 炼气
      lingguang: -1,
      tianji: -1,
      fenlu: -1,
      duohuo: -1,
    },
    clearedRealms: {
      xuanfu: -1,
      lingguang: -1,
      tianji: -1,
      fenlu: -1,
      duohuo: -1,
    },
    achievements: [],
    records: {
      maxStage: 0,
      bestHit: 0,
      totalClears: 0,
    },
    settings: {
      musicOn: true,
      soundOn: true,
      devUnlockAll: false,
    },
  };
}

export function loadProfile(): SaveProfile {
  const def = createDefaultProfile();
  const raw = platform.getStorage(PROFILE_KEY);
  if (!raw) return def;
  try {
    const parsed = JSON.parse(raw) as Partial<SaveProfile>;
    return {
      ...def,
      ...parsed,
      unlockedRealms: { ...def.unlockedRealms, ...(parsed.unlockedRealms || {}) },
      clearedRealms: { ...def.clearedRealms, ...(parsed.clearedRealms || {}) },
      records: { ...def.records, ...(parsed.records || {}) },
      settings: { ...def.settings, ...(parsed.settings || {}) },
      achievements: Array.isArray(parsed.achievements) ? parsed.achievements : [],
    };
  } catch {
    return def;
  }
}

export function saveProfile(profile: SaveProfile): void {
  platform.setStorage(PROFILE_KEY, JSON.stringify(profile));
}

export function saveRunCheckpoint(run: RunState | null): void {
  if (!run) {
    platform.removeStorage(CHECKPOINT_KEY);
    return;
  }
  platform.setStorage(CHECKPOINT_KEY, JSON.stringify(run));
}

export function loadRunCheckpoint(): RunState | null {
  const raw = platform.getStorage(CHECKPOINT_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as RunState;
    if (!parsed || typeof parsed.characterId !== 'string' || typeof parsed.stageIndex !== 'number') {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function isCharacterRealmUnlocked(
  profile: SaveProfile,
  charId: CharacterId,
  realm: number,
): boolean {
  if (profile.settings.devUnlockAll) return true;
  return (profile.unlockedRealms[charId] ?? -1) >= realm;
}
