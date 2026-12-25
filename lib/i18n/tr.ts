/**
 * Arayüz metinleri (Türkçe). SPEC §2: önce Türkçe; metinler burada tutulur, İngilizce sonra eklenir.
 * Sayfa kopyalarının büyük kısmı ve tüm enum etiketleri buradan gelir.
 */
import type { DateType, LotStatus, Outage, Priority } from "@/lib/engine/types";

export const APP_NAME = "Kiler";

export const priorityLabel: Record<Priority, string> = {
  kritik: "Kritik",
  onemli: "Önemli",
  iyi: "İyi olur",
  doktora: "Doktora sor",
};

export const priorityOrder: Priority[] = ["kritik", "onemli", "iyi", "doktora"];

export const lotStatusLabel: Record<LotStatus, string> = {
  active: "Stokta",
  opened: "Açıldı",
  consumed: "Tüketildi",
  discarded: "Atıldı",
  donated: "Bağışlandı",
  in_bag: "Çantada",
};

/** Lot alanlarının adları (lot geçmişi ve "Son hareketler") */
export const lotFieldLabel: Record<string, string> = {
  quantity: "Miktar",
  unit: "Birim",
  expiresOn: "Tarih",
  datePrecision: "Tarih hassasiyeti",
  dateType: "Tarih türü",
  status: "Durum",
  locationId: "Konum",
  productId: "Ürün",
  catalogItemId: "Kalem",
  openedOn: "Açılma tarihi",
  useWithinDaysAfterOpen: "Açıldıktan sonra (gün)",
  price: "Fiyat",
  note: "Not",
  needsCheck: "Kontrol gerekli",
  acquiredOn: "Alış tarihi",
};

export const dateTypeLabel: Record<DateType, string> = {
  STT: "STT",
  TETT: "TETT",
  SKT: "SKT",
  check: "Kontrol",
  none: "Tarih yok",
};

export const dateTypeHelp: Record<DateType, string> = {
  STT: "Son Tüketim Tarihi: geçince tüketilmez.",
  TETT: "Tavsiye Edilen Tüketim Tarihi: kalite süresi; geçmesi her zaman bozulduğu anlamına gelmez.",
  SKT: "Son kullanma tarihi (gıda dışı: ilaç, pil, yangın tüpü, sensör).",
  check: "Tarih yerine düzenli kontrol edilir.",
  none: "Tarih takibi yok.",
};

export const datePrecisionLabel = { day: "Gün", month: "Ay", year: "Yıl" } as const;

export const outageLabel: Record<Outage, string> = {
  power: "Elektrik",
  water: "Su",
  gas: "Doğalgaz",
  comms: "İletişim",
};

export const heatingLabel = {
  combi: "Kombi",
  central: "Merkezi kazan",
  electric: "Elektrikli",
  stove: "Soba",
} as const;

export const cookingLabel = {
  gas: "Doğalgaz",
  electric: "Elektrikli",
  induction: "İndüksiyon",
} as const;

export const floorLabel = { ground: "Zemin", mid: "Ara kat", top: "Üst kat" } as const;
export const balconyLabel = { none: "Yok", open: "Açık", closed: "Kapalı" } as const;
export const sexLabel = { female: "Kadın", male: "Erkek", unspecified: "Belirtilmedi" } as const;
export const activityLabel = { sedentary: "Hareketsiz", moderate: "Orta", active: "Hareketli" } as const;
export const infantFeedingLabel = { breast: "Anne sütü", formula: "Mama", mixed: "Karışık" } as const;
export const roleLabel = { owner: "Sahip", editor: "Düzenleyici", viewer: "İzleyici" } as const;
export const humidityLabel = { normal: "Normal", humid: "Nemli" } as const;
export const seasonLabel = { winter: "Kış", summer: "Yaz" } as const;
export const seasonModeLabel = { auto: "Otomatik (tarihe göre)", both: "İki mevsim için de hazırla" } as const;

export const batteryTypeLabel = {
  AA: "AA",
  AAA: "AAA",
  "18650": "18650",
  USB: "USB (şarjlı)",
  builtin: "Dahili",
} as const;

export const checkKindLabel = {
  recharge: "Şarj et",
  battery_test: "Pil testi",
  pressure: "Basınç kontrolü",
  sensor_test: "Sensör testi",
  kit_review: "Gözden geçir",
  freeze_test: "Donma testi",
  drill: "Aile tatbikatı",
} as const;

export const orderStatusLabel = {
  placed: "Verildi",
  shipped: "Kargoda",
  delivered: "Teslim alındı",
  cancelled: "İptal",
} as const;

export const severityLabel = {
  critical: "Kritik",
  high: "Yüksek",
  medium: "Orta",
  low: "Düşük",
} as const;

export const alertRuleLabel: Record<string, string> = {
  EXPIRY_SOON: "Tarihi yaklaşıyor",
  USE_SOON: "Tüketmeye başlayın",
  EXPIRED_STT: "STT geçti",
  EXPIRED_TETT: "TETT geçti",
  EXPIRED_SKT: "SKT geçti",
  MISSING_CRITICAL: "Kritik eksik",
  BELOW_TARGET: "Hedefin altında",
  BAG_PACK: "Acil çantaya koyun",
  NO_DATE: "Tarih girilmemiş",
  CHECK_DUE: "Bakım zamanı",
  SEASON_WINTER: "Kış hazırlığı",
  SEASON_SUMMER: "Yaz hazırlığı",
  LOCATION_RISK: "Riskli konum",
  FROST_FORECAST: "Don uyarısı",
  HEAT_FORECAST: "Sıcak hava uyarısı",
  STORM_FORECAST: "Fırtına uyarısı",
  CHILD_REACH: "Çocuğun erişebileceği yerde",
  AGE_MILESTONE: "Yaş eşiği",
  ORDER_DUE: "Sipariş teslim günü",
  QUAKE_NEARBY: "Yakında deprem",
};

export const CATEGORIES = [
  "Su",
  "Gıda",
  "Bebek",
  "Hijyen",
  "Sağlık",
  "Pişirme",
  "Isınma",
  "Enerji",
  "İletişim",
  "Para & belge",
  "Güvenlik",
  "Yapılacak",
] as const;

export const STORES = [
  "Migros",
  "Hepsiburada",
  "Eczane",
  "Bauhaus",
  "Su bayii",
  "Bebek mağazası",
  "Diğer",
] as const;

/** Mağaza / temin yeri serbest metindir; `STORES` yalnızca öneri olarak gösterilir. */
export const STORE_NAME_MAX = 60;

export const DURATION_PRESETS = [
  { days: 3, label: "3 gün" },
  { days: 7, label: "1 hafta" },
  { days: 14, label: "2 hafta" },
  { days: 30, label: "1 ay" },
  { days: 90, label: "3 ay" },
  { days: 365, label: "1 yıl" },
] as const;

export function durationLabel(days: number): string {
  const preset = DURATION_PRESETS.find((d) => d.days === days);
  return preset ? preset.label : `${days} gün`;
}

export const sensitivityLabel: Record<string, string> = {
  freeze_damage: "Donmaya hassas",
  glass_crack: "Cam (çatlayabilir)",
  cold_performance: "Soğukta performans düşer",
  heat_sensitive: "Isıya hassas",
  sunlight_sensitive: "Güneşe hassas",
  odor_absorbing: "Koku çeker",
  odor_source: "Koku/kimyasal kaynağı",
  humidity_sensitive: "Neme hassas",
  hazard_child: "Çocuk için tehlikeli",
  heavy: "Ağır",
};

export const DISCLAIMER =
  "Öneriler genel hazırlık amaçlıdır, tıbbi ya da beslenme tavsiyesi değildir. Bebek maması, ek gıdaya geçiş ve ilaçlar için ürün etiketine, doktorunuza ya da eczacınıza danışın. Uygulama ilaç dozu hesaplamaz ve önermez.";

/** Sayıları Türkçe biçimde gösterir: 69300 → "69.300", 10.5 → "10,5" */
export function formatNumber(n: number, maxFractionDigits = 1): string {
  return new Intl.NumberFormat("tr-TR", { maximumFractionDigits: maxFractionDigits }).format(n);
}

export function formatMoney(n: number | null | undefined): string {
  if (n == null) return "—";
  return new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY", maximumFractionDigits: 2 }).format(n);
}

export function formatQuantity(quantity: number, unit: string): string {
  return `${formatNumber(quantity, 2)} ${unit}`;
}
