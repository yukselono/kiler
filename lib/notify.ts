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
  /** Tüm e-postalardan çıkıldı */
  unsubscribed: boolean;
}

export const DEFAULT_NOTIFY: NotifySettings = {
  instant: true,
  digest: true,
  digestDay: 0,
  digestHour: 10,
  quietStart: 22,
  quietEnd: 8,
  unsubscribed: false,
};

export function resolveNotify(partial?: Partial<NotifySettings> | null): NotifySettings {
  return { ...DEFAULT_NOTIFY, ...(partial ?? {}) };
}
