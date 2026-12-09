/**
 * Senkron durumunun ekran okuyucuya duyurusu (components/tur/sync-status.tsx). Durum düğmesinin metni sık
 * değişir ("Eşitlendi · 3 dk önce", bekleyen sayısı, her dakikaki otomatik eşitleme); her değişiklik
 * okunursa gürültü olur. Bu yüzden yalnızca anlamlı geçişler duyurulur: bağlantı koptu, hata, oturum
 * doldu, erişim kalktı ve bunlardan sonra yeniden eşitlenince. "Eşitleniyor" ara durumu duyurulmaz.
 */
import type { SyncPhase } from "./sync";

/** Duyuru açısından durum: "syncing" ara durum sayılır ve önceki durumu değiştirmez. */
export type AnnounceState = "idle" | "offline" | "error" | "auth" | "forbidden";

/** Bağlantı ve senkron evresinden duyuru durumu; ara durumda (eşitleniyor) null. */
export function announceState(phase: SyncPhase, online: boolean): AnnounceState | null {
  if (!online || phase === "offline") return "offline";
  if (phase === "syncing") return null;
  return phase;
}

/**
 * Önceki duyuru durumundan yenisine geçişte okunacak metin; okunacak bir şey yoksa null.
 * `prev` null: ilk görüntüleme (sayfa açılışında duyuru yapılmaz).
 */
export function syncAnnouncement(prev: AnnounceState | null, next: AnnounceState, pending = 0): string | null {
  if (prev === null || prev === next) return null;
  switch (next) {
    case "offline":
      // Bağlantı kopması zaten çevrimdışı şeridinde (components/app/offline-banner.tsx, role="status") okunur.
      return null;
    case "error":
      return pending > 0 ? `Eşitlenemedi. ${pending} değişiklik cihazda bekliyor.` : "Eşitlenemedi; daha sonra yeniden denenecek.";
    case "auth":
      return "Oturumunuzun süresi doldu. Eşitlemek için yeniden giriş yapın.";
    case "forbidden":
      return "Bu haneye erişiminiz yok; cihazdaki tur verileri silindi.";
    case "idle":
      return prev === "offline" ? "Bağlantı geldi; değişiklikler eşitlendi." : "Değişiklikler eşitlendi.";
  }
}
