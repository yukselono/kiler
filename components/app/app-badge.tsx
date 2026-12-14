"use client";

import { useEffect } from "react";

type BadgeNavigator = Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };

/**
 * Uygulama simgesindeki rozeti hanenin açık önemli (anlık) uyarı sayısına eşitler (Badging API; destekleyen
 * yüklü uygulamalarda). Bildirim gelince service worker da günceller (app/sw.ts).
 */
export function AppBadge({ count }: { count: number }) {
  useEffect(() => {
    const nav = navigator as BadgeNavigator;
    const p = count > 0 ? nav.setAppBadge?.(count) : nav.clearAppBadge?.();
    p?.catch(() => undefined);
  }, [count]);
  return null;
}
