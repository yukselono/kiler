/**
 * Uyarı metinleri (Türkçe). Başlıklar kısa; öneriler SPEC §7.1, §7.4, §8, §5.10'dan uyarlanmıştır.
 * Sayıların ardına ek getirmekten kaçınılır ("8 → 7 adet"), böylece ünlü uyumu sorun olmaz.
 */
import type { DateType } from "@/lib/engine/types";
import type { StorageRiskKind } from "@/lib/season/sensitivities";

export const ADVICE = {
  expirySoonFood: "Önce bunu tüketin; yerine yenisini alın.",
  expirySoonNonFood: "Yenisini alıp değiştirin.",
  expirySoonOpened: "Açıldıktan sonraki kullanım süresi doluyor; önce bunu tüketin.",
  expiredStt: "Tüketmeyin, atın.",
  expiredTett: "Kalite düşmüş olabilir; kontrol edip tüketin ya da yenileyin.",
  expiredSkt: "Son kullanma tarihi geçti; yenisiyle değiştirin.",
  expiredCheck: "Kontrol tarihi geçti; kontrol edin ya da yenileyin.",
  expiredNone: "Tarihi geçti; kontrol edip tüketin ya da yenileyin.",
  expiredOpenedPrefix: "Açıldıktan sonraki kullanım süresi doldu.",
  noDate: "Tur modunda tamamlayın.",
  childReach: "Yükseğe ya da kilitli bir dolaba taşıyın.",
  orderDue: "Sipariş geldi mi? Teslim aldıysanız tarihleri girip stoğa ekleyin.",
} as const;

/** EXPIRY_SOON önerisi: gıda tarihleri (STT/TETT) tüket-yenile, diğerleri değiştir. */
export function expirySoonAdvice(dateType: DateType, source: "label" | "opened"): string {
  if (source === "opened") return ADVICE.expirySoonOpened;
  return dateType === "STT" || dateType === "TETT" ? ADVICE.expirySoonFood : ADVICE.expirySoonNonFood;
}

export function expiredAdvice(dateType: DateType, source: "label" | "opened"): string {
  const base =
    dateType === "STT"
      ? ADVICE.expiredStt
      : dateType === "TETT"
        ? ADVICE.expiredTett
        : dateType === "SKT"
          ? ADVICE.expiredSkt
          : dateType === "check"
            ? ADVICE.expiredCheck
            : ADVICE.expiredNone;
  return source === "opened" ? `${ADVICE.expiredOpenedPrefix} ${base}` : base;
}

export const startUsingTitle = (name: string) => `${name}: tüketmeye başlayın`;

export function startUsingAdvice(tooMany: boolean): string {
  return tooMany
    ? "Bu miktar normal hızla tarihine yetişmez; daha sık kullanın ya da bir kısmını bağışlayın."
    : "Öne alıp kullanmaya başlayın, bittikçe yenisini alın.";
}

export function expirySoonTitle(name: string, daysLeft: number): string {
  return daysLeft === 0 ? `${name}: tarihi bugün doluyor` : `${name}: tarihine ${daysLeft} gün kaldı`;
}

export function expiredTitle(name: string, dateType: DateType, source: "label" | "opened"): string {
  if (source === "opened") return `${name}: açıldıktan sonraki süre doldu`;
  switch (dateType) {
    case "STT":
    case "TETT":
    case "SKT":
      return `${name}: ${dateType} geçti`;
    case "check":
      return `${name}: kontrol tarihi geçti`;
    default:
      return `${name}: tarihi geçti`;
  }
}

export const RISK_TITLE: Record<StorageRiskKind, string> = {
  freeze_damage: "donma riski",
  freeze_unknown: "donma testi gerekli",
  cold_performance: "soğukta performansı düşer",
  heat_sensitive: "aşırı sıcak konumda",
  sunlight_sensitive: "güneş alan konumda",
  odor_absorbing: "koku çekebilir",
  humidity_sensitive: "nemli konumda",
  heavy: "depremde düşebilir",
};

export const SEASON_TITLE = { winter: "Kış hazırlığı zamanı", summer: "Yaz hazırlığı zamanı" } as const;

export const FREEZE_TEST_TEXT =
  "Donma testi yapın: en soğuk gecede dolaba bir bardak su koyun; sabah donmuş mu bakın. Sonucu konum ayarlarına girin.";

/** SPEC §8.3 kış hazırlığı kontrol listesi. Bebek TOG maddesi yalnızca 0–3 yaş çocuk varsa eklenir. */
export function winterChecklist(hasSmallChild: boolean): { key: string; text: string }[] {
  const items = [
    {
      key: "move_inside",
      text: "Donmaya hassas ürünleri (konserve, cam kavanoz, su, UHT süt, ıslak mendil) ısıtılmayan ve donan konumlardan içeri alın.",
    },
    {
      key: "freeze_test",
      text: "Sıcaklığı bilinmeyen konumlarda donma testi yapın: en soğuk gecede dolaba bir bardak su koyun; sabah donmuş mu bakın.",
    },
    { key: "co_detector", text: "CO dedektörünü test edin ve pilini kontrol edin." },
    { key: "bedding", text: "Battaniye ve uyku tulumlarını gözden geçirin." },
  ];
  if (hasSmallChild) {
    items.push({ key: "baby_tog", text: "Bebek uyku tulumunu (2,5 / 3,5 TOG) ve bedenini kontrol edin." });
  }
  items.push({
    key: "gas_inside",
    text: "Gaz kartuşlarını ve çakmakları içeride, çocukların erişemeyeceği bir yerde tutun.",
  });
  return items;
}

/** SPEC §8.3 yaz hazırlığı kontrol listesi. */
export function summerChecklist(heatMultiplierText: string): { key: string; text: string }[] {
  return [
    {
      key: "move_cool",
      text: "Isıya hassas ürünleri (konserve, yağlı gıdalar, gaz kartuşu, pil, powerbank, ilaç, çikolata) balkondan ve güneşten uzak, serin bir yere taşıyın.",
    },
    { key: "rancidity", text: "Yağlı ürünlerde (fıstık ezmesi, tahin, yulaf) acılaşma kontrolü yapın." },
    { key: "water_sun", text: "Su şişelerini güneşten uzak tutun." },
    {
      key: "water_heat",
      text: `Sıcak havada su ihtiyacı artar; su hedefi sıcak hava çarpanıyla (×${heatMultiplierText}) hesaplanır, su stoğunu kontrol edin.`,
    },
  ];
}

/* ---------------- Yaş kilometre taşları (SPEC §5.10) ---------------- */

export const MILESTONE_TEXT = {
  complementary_food:
    "Ek gıdaya geçiş yaklaşıyor (4–6 ay). Doktorunuzla konuşun; onaylarsa ek gıda kalemleri (kavanoz mama, tahıl maması) listeye eklenebilir.",
  water_start: "Su ihtiyacı başlıyor (az miktar); su hedefi güncellendi.",
  formula_stage: "Stoktaki mamanın numarası bebeğin yaşına uyuyor mu? Etiketi kontrol edin (devam sütü).",
  uht_milk: "UHT süt hedefe eklendi.",
  leave_baby_module: "Bebek modülünden çıktı; kalori hedefi yaş tablosuna göre hesaplanıyor.",
  size_check_diapers: "Stoktaki bezler hâlâ doğru bedende mi? Uyku tulumunun bedenini de kontrol edin.",
  size_check_sleepsack: "Uyku tulumunun bedenini kontrol edin.",
  kcal_band: "Kalori bandı değişti; gıda hedefleri yeniden hesaplandı.",
} as const;

/** Bez beden kontrolü: kayıtlı beden varsa mesajda gösterilir (SPEC §5.10). */
export function diaperSizeCheckText(sizeLabel: string | null | undefined): string {
  if (!sizeLabel) return MILESTONE_TEXT.size_check_diapers;
  return `Stoktaki bezler hâlâ doğru bedende mi? Kayıtlı beden: ${sizeLabel}. Beden değiştiyse Ayarlar → Kişiler'den güncelleyin. Uyku tulumunun bedenini de kontrol edin.`;
}

export function diaperCountText(from: number, to: number): string {
  return `Günlük bez varsayımı: ${from} → ${to} adet.`;
}

export function milestoneTitle(nickname: string, unit: "month" | "year", value: number): string {
  return unit === "month" ? `${nickname} ${value} aylık oldu` : `${nickname} ${value} yaşına girdi`;
}
