/**
 * "Ana ekrana ekle" önerisi: tarayıcı tespiti ve kartın görünümü (lib/pwa-install.ts).
 */
import { describe, expect, it } from "vitest";
import { detectInstallPlatform, INSTALL_DISMISS_KEYS, type InstallCardInput, installCardView } from "@/lib/pwa-install";

const UA = {
  iphoneSafari:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
  iphoneChrome:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/126.0.6478.54 Mobile/15E148 Safari/604.1",
  iphoneInstagram:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 330.0.0.40.92",
  macSafari: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15",
  androidChrome: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36",
  androidFirefox: "Mozilla/5.0 (Android 14; Mobile; rv:127.0) Gecko/127.0 Firefox/127.0",
  desktopChrome: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
};

describe("detectInstallPlatform", () => {
  it("iOS Safari, iOS'taki diğer tarayıcılar ve uygulama içi tarayıcılar ayrılır", () => {
    expect(detectInstallPlatform(UA.iphoneSafari, 5)).toBe("ios-safari");
    expect(detectInstallPlatform(UA.iphoneChrome, 5)).toBe("ios-other");
    expect(detectInstallPlatform(UA.iphoneInstagram, 5)).toBe("ios-other");
  });

  it("masaüstü kipindeki iPad dokunmatik nokta sayısından tanınır; Mac Safari tanınmaz", () => {
    expect(detectInstallPlatform(UA.macSafari, 5)).toBe("ios-safari");
    expect(detectInstallPlatform(UA.macSafari, 0)).toBe("other");
  });

  it("Android Firefox menüden yüklenir; Chrome yalnızca yükleme olayıyla", () => {
    expect(detectInstallPlatform(UA.androidFirefox)).toBe("android-firefox");
    expect(detectInstallPlatform(UA.androidChrome)).toBe("other");
    expect(detectInstallPlatform(UA.desktopChrome)).toBe("other");
    expect(detectInstallPlatform("")).toBe("other");
  });
});

describe("installCardView", () => {
  const base: InstallCardInput = { platform: "other", standalone: false, canPrompt: false, installed: false, dismissed: false };

  it("yüklü pencerede, bu oturumda yüklendiyse ya da kapatıldıysa gösterilmez", () => {
    expect(installCardView({ ...base, canPrompt: true, standalone: true })).toBeNull();
    expect(installCardView({ ...base, canPrompt: true, installed: true })).toBeNull();
    expect(installCardView({ ...base, canPrompt: true, dismissed: true })).toBeNull();
    expect(installCardView({ ...base, platform: "ios-safari", dismissed: true })).toBeNull();
  });

  it("yükleme olayı varsa düğme; yoksa platforma göre adımlar ya da hiçbir şey", () => {
    expect(installCardView({ ...base, canPrompt: true })).toBe("prompt");
    expect(installCardView(base)).toBeNull();
    expect(installCardView({ ...base, platform: "ios-safari" })).toBe("ios-safari");
    expect(installCardView({ ...base, platform: "ios-other" })).toBe("ios-other");
    expect(installCardView({ ...base, platform: "android-firefox" })).toBe("android-firefox");
  });

  it("pano ve Ayarlar kartı ayrı anahtarla kapatılır", () => {
    expect(INSTALL_DISMISS_KEYS.pano).not.toBe(INSTALL_DISMISS_KEYS.ayarlar);
  });
});
