/**
 * "Ana ekrana ekle" önerisinin saf mantığı (components/app/install-card.tsx): tarayıcı tespiti ve kartın hangi
 * hâliyle gösterileceği. Tarayıcı API'si kullanmaz; birim testleri: tests/pwa/install.test.ts.
 */

/**
 * ios-safari: Paylaş → Ana Ekrana Ekle. ios-other: iOS'ta başka tarayıcı ya da uygulama içi tarayıcı (Safari'de
 * açılması önerilir). android-firefox: `beforeinstallprompt` yok, menüden yüklenir. other: yalnızca tarayıcı
 * yükleme olayı (`beforeinstallprompt`) gelirse gösterilir (Chrome, Edge, Samsung İnternet…).
 */
export type InstallPlatform = "ios-safari" | "ios-other" | "android-firefox" | "other";

/** Kartın görünümü; null: gösterme. */
export type InstallCardView = "prompt" | "ios-safari" | "ios-other" | "android-firefox" | null;

/** Kartın gösterildiği yer: her birinin kapatılması ayrı saklanır. */
export type InstallPlacement = "pano" | "ayarlar";

export const INSTALL_DISMISS_KEYS: Record<InstallPlacement, string> = {
  pano: "kiler:yukleme-onerisi:pano",
  ayarlar: "kiler:yukleme-onerisi:ayarlar",
};

const IOS_DEVICE = /iPhone|iPad|iPod/;
/** iOS'ta Safari dışındaki tarayıcılar ve uygulama içi tarayıcılar (Facebook, Instagram, Google uygulaması…). */
const IOS_NOT_SAFARI = /CriOS|FxiOS|EdgiOS|OPiOS|OPT\/|YaBrowser|DuckDuckGo|FBAN|FBAV|Instagram|Line\/|GSA\/|Twitter/;

/**
 * Kullanıcı aracısından platform. iPadOS 13+ masaüstü Safari gibi görünür ("Macintosh"); dokunmatik nokta
 * sayısıyla ayrılır.
 */
export function detectInstallPlatform(userAgent: string, maxTouchPoints = 0): InstallPlatform {
  const ipadDesktopMode = /Macintosh/.test(userAgent) && maxTouchPoints > 1;
  if (IOS_DEVICE.test(userAgent) || ipadDesktopMode) return IOS_NOT_SAFARI.test(userAgent) ? "ios-other" : "ios-safari";
  if (/Android/.test(userAgent) && /Firefox\//.test(userAgent)) return "android-firefox";
  return "other";
}

export interface InstallCardInput {
  platform: InstallPlatform;
  /** Uygulama zaten yüklü pencerede çalışıyor (display-mode: standalone ya da iOS navigator.standalone) */
  standalone: boolean;
  /** Tarayıcının yükleme olayı yakalandı ve henüz kullanılmadı */
  canPrompt: boolean;
  /** Bu oturumda yüklendi (appinstalled ya da kabul edilen yükleme penceresi) */
  installed: boolean;
  /** Bu yerdeki kart daha önce kapatıldı */
  dismissed: boolean;
}

export function installCardView(s: InstallCardInput): InstallCardView {
  if (s.standalone || s.installed || s.dismissed) return null;
  if (s.canPrompt) return "prompt";
  if (s.platform === "other") return null;
  return s.platform;
}
