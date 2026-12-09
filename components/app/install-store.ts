"use client";

/**
 * Yükleme önerisinin tarayıcı durumu. Chrome `beforeinstallprompt` olayını sayfa yüklenir yüklenmez (çoğu zaman
 * React hazır olmadan) gönderir; bu yüzden olay modül yüklenirken yakalanır. Modül kök sağlayıcıdan
 * (components/providers.tsx) içe aktarılır, böylece kart sonradan hangi sayfada açılırsa açılsın olay kaybolmaz.
 */
import { useSyncExternalStore } from "react";
import { detectInstallPlatform, INSTALL_DISMISS_KEYS, type InstallPlacement, type InstallPlatform } from "@/lib/pwa-install";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform?: string }>;
}

export interface InstallState {
  platform: InstallPlatform;
  standalone: boolean;
  canPrompt: boolean;
  installed: boolean;
  dismissed: Record<InstallPlacement, boolean>;
}

const STANDALONE_QUERY = "(display-mode: standalone), (display-mode: fullscreen), (display-mode: minimal-ui)";

let deferred: BeforeInstallPromptEvent | null = null;
let installed = false;
let snapshot: InstallState | null = null;
const listeners = new Set<() => void>();

function changed() {
  snapshot = null;
  for (const l of listeners) l();
}

function readDismissed(placement: InstallPlacement): boolean {
  try {
    return localStorage.getItem(INSTALL_DISMISS_KEYS[placement]) === "1";
  } catch {
    return false; // depolama kapalı (gizli pencere): kart gösterilir, kapatma yalnızca bu oturumda geçerli olur
  }
}

const sessionDismissed = new Set<InstallPlacement>();

function compute(): InstallState {
  const nav = navigator as Navigator & { standalone?: boolean };
  return {
    platform: detectInstallPlatform(nav.userAgent, nav.maxTouchPoints ?? 0),
    standalone: nav.standalone === true || window.matchMedia?.(STANDALONE_QUERY).matches === true,
    canPrompt: deferred !== null,
    installed,
    dismissed: {
      pano: sessionDismissed.has("pano") || readDismissed("pano"),
      ayarlar: sessionDismissed.has("ayarlar") || readDismissed("ayarlar"),
    },
  };
}

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    // Tarayıcının kendi küçük bilgi çubuğu yerine karttaki düğme kullanılır.
    e.preventDefault();
    deferred = e as BeforeInstallPromptEvent;
    changed();
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    installed = true;
    changed();
  });
  // Başka sekmede kapatıldıysa burada da gizlensin.
  window.addEventListener("storage", (e) => {
    if (e.key && Object.values(INSTALL_DISMISS_KEYS).includes(e.key)) changed();
  });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): InstallState {
  return (snapshot ??= compute());
}

/** Sunucuda ve ilk (hidrasyon) çiziminde null: kart yalnızca tarayıcıda, durum okunduktan sonra görünür. */
function getServerSnapshot(): InstallState | null {
  return null;
}

export function useInstallState(): InstallState | null {
  return useSyncExternalStore<InstallState | null>(subscribe, getSnapshot, getServerSnapshot);
}

export function dismissInstallCard(placement: InstallPlacement) {
  sessionDismissed.add(placement);
  try {
    localStorage.setItem(INSTALL_DISMISS_KEYS[placement], "1");
  } catch {
    // depolama kapalı: yalnızca bu oturumda gizli kalır
  }
  changed();
}

/** Tarayıcının yükleme penceresini açar. Olay tek kullanımlıktır; kullanılınca düğme kalkar. */
export async function promptInstall(): Promise<"accepted" | "dismissed" | "unavailable"> {
  const event = deferred;
  if (!event) return "unavailable";
  deferred = null;
  changed();
  await event.prompt();
  const { outcome } = await event.userChoice;
  if (outcome === "accepted") {
    installed = true;
    changed();
  }
  return outcome;
}
