/**
 * Senkron durumunun ekran okuyucu duyurusu (lib/offline/announce.ts): yalnızca anlamlı geçişler okunur.
 */
import { describe, expect, it } from "vitest";
import { announceState, syncAnnouncement } from "@/lib/offline/announce";

describe("announceState", () => {
  it("bağlantı yoksa çevrimdışı; eşitleniyor ara durumdur", () => {
    expect(announceState("idle", false)).toBe("offline");
    expect(announceState("syncing", false)).toBe("offline");
    expect(announceState("offline", true)).toBe("offline");
    expect(announceState("syncing", true)).toBeNull();
    expect(announceState("error", true)).toBe("error");
    expect(announceState("auth", true)).toBe("auth");
  });
});

describe("syncAnnouncement", () => {
  it("ilk görüntülemede ve durum aynı kaldıkça okunmaz", () => {
    expect(syncAnnouncement(null, "error")).toBeNull();
    expect(syncAnnouncement("idle", "idle")).toBeNull();
    expect(syncAnnouncement("error", "error", 3)).toBeNull();
  });

  it("çevrimdışına geçiş burada okunmaz (çevrimdışı şeridi okur), dönüşte eşitlendiği söylenir", () => {
    expect(syncAnnouncement("idle", "offline")).toBeNull();
    expect(syncAnnouncement("offline", "idle")).toBe("Bağlantı geldi; değişiklikler eşitlendi.");
    expect(syncAnnouncement("error", "idle")).toBe("Değişiklikler eşitlendi.");
  });

  it("hata, oturum ve erişim sorunları okunur", () => {
    expect(syncAnnouncement("idle", "error", 3)).toBe("Eşitlenemedi. 3 değişiklik cihazda bekliyor.");
    expect(syncAnnouncement("idle", "error", 0)).toMatch(/^Eşitlenemedi/);
    expect(syncAnnouncement("idle", "auth")).toMatch(/giriş yapın/);
    expect(syncAnnouncement("idle", "forbidden")).toMatch(/erişiminiz yok/);
  });
});
