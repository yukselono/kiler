"use client";

import { WifiOff } from "lucide-react";
import { useSyncExternalStore } from "react";

function subscribe(cb: () => void) {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
}

export function useOnline() {
  return useSyncExternalStore(
    subscribe,
    () => navigator.onLine,
    () => true,
  );
}

export function OfflineBanner() {
  const online = useOnline();
  if (online) return null;
  return (
    // Açık temada tam doygun uyarı zemini koyu metinle 4,5:1'i tutturmaz; zemin açılır (opak kalsın diye karışım).
    <div
      role="status"
      className="no-print sticky top-0 z-50 flex items-center justify-center gap-2 border-b border-warning/50 bg-[color-mix(in_oklch,var(--warning)_30%,var(--background))] px-3 py-2 text-sm font-medium text-warning-foreground dark:bg-warning"
    >
      <WifiOff className="size-4" aria-hidden />
      Çevrimdışısınız. Tur modundaki değişiklikler kaydedilir, bağlantı gelince eşitlenir.
    </div>
  );
}
