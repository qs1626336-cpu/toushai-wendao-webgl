import type { PlatformAdapter, SafeAreaInsets } from './types';

function measureSafeArea(): SafeAreaInsets {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return { top: 0, right: 0, bottom: 0, left: 0 };
  }
  let top = 0;
  let right = 0;
  let bottom = 0;
  let left = 0;

  const probe = document.getElementById('safeProbe');
  if (probe) {
    const cs = getComputedStyle(probe);
    top = parseFloat(cs.paddingTop) || 0;
    right = parseFloat(cs.paddingRight) || 0;
    bottom = parseFloat(cs.paddingBottom) || 0;
    left = parseFloat(cs.paddingLeft) || 0;
  }

  // 移动端横屏（iPhone 灵动岛/刘海/Safari 边缘手势控件）额外保证左右对称安全留白
  const isTouchMobile =
    (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches) ||
    Math.min(window.innerWidth, window.innerHeight) <= 520;

  if (isTouchMobile) {
    const lr = Math.max(left, right, 28);
    return {
      top: Math.max(top, 4),
      right: lr,
      bottom: Math.max(bottom, 6),
      left: lr,
    };
  }

  return {
    top: Math.max(top, 8),
    right: Math.max(right, 12),
    bottom: Math.max(bottom, 8),
    left: Math.max(left, 12),
  };
}

export const webPlatform: PlatformAdapter = {
  name: 'web',
  getStorage(key: string): string | null {
    try {
      return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
    } catch {
      return null;
    }
  },
  setStorage(key: string, value: string): void {
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(key, value);
    } catch {
      // ignore
    }
  },
  removeStorage(key: string): void {
    try {
      if (typeof localStorage !== 'undefined') localStorage.removeItem(key);
    } catch {
      // ignore
    }
  },
  getSafeArea(): SafeAreaInsets {
    return measureSafeArea();
  },
  vibrateLight(): void {
    try {
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        navigator.vibrate(12);
      }
    } catch {
      // ignore
    }
  },
  submitScore(): void {
    // Web preview no-op
  },
  isAdReady(): boolean {
    return false;
  },
  async showRewardedAd(): Promise<boolean> {
    return false;
  },
};
