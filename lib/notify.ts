/** Üye başına (kişisel) bildirim ayarları — membership.notify (SPEC §5.12, §7.3). */
export interface NotifySettings {
  /** Anlık e-postalar açık mı */
  instant: boolean;
  /** Haftalık özet açık mı */
  digest: boolean;
  /** Özet günü: 0 = Pazar … 6 = Cumartesi */
  digestDay: number;
  /** Özet saati (yerel, 0–23) */
  digestHour: number;
  /** Sessiz saat başlangıcı (yerel saat, 0–23) */
  quietStart: number;
  /** Sessiz saat bitişi (yerel saat, 0–23) */
  quietEnd: number;
  /** Tüm e-postalardan çıkıldı (yalnızca e-posta; anlık bildirimleri `push` belirler) */
  unsubscribed: boolean;
  /**
   * Anlık uyarılar, abone olunan cihazlara Web Push bildirimi olarak da gönderilsin mi (e-postaya ek olarak).
   * Cihaz aboneliği ayrıca gerekir (Ayarlar → Bildirimler → "Bu cihaza anlık bildirim gönder").
   */
  push: boolean;
  /**
   * Hanenin iline yakın, hissedilecek büyüklükte deprem olunca anlık bildirim (SPEC §5.18). Sessiz saatlerde de
   * gelir; cihaz aboneliği ve `push` gerekir.
   */
  quake: boolean;
}

export const DEFAULT_NOTIFY: NotifySettings = {
  instant: true,
  digest: true,
  digestDay: 0,
  digestHour: 10,
  quietStart: 22,
  quietEnd: 8,
  unsubscribed: false,
  push: true,
  quake: true,
};

export function resolveNotify(partial?: Partial<NotifySettings> | null): NotifySettings {
  return { ...DEFAULT_NOTIFY, ...(partial ?? {}) };
}
