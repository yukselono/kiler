/**
 * Uyarı katmanının (lib/alerts) girdi ve çıktı tipleri — veritabanından bağımsız.
 *
 * Akış: DB çalıştırıcısı hane verisini `AlertState`'e çevirir → `evaluate(state, today)` aday listesi üretir →
 * `reconcile(existing, candidates, now)` hangi kaydın açılacağını / güncelleneceğini / çözüleceğini söyler →
 * `schedule.ts` anlık e-posta ve haftalık özet zamanlamasını belirler.
 *
 * Yükler (payload) JSON'a çevrilebilir düz nesnelerdir (`type` takma adları; `undefined` yerine `null`),
 * böylece `alert.payload` (jsonb) sütununa doğrudan yazılabilir ve e-posta şablonu buradan okunur.
 */
import type { Params } from "@/lib/engine/params";
import type { DatePrecision, DateType, InfantFeeding, LotStatus, Priority, Season } from "@/lib/engine/types";
import type { StorageRiskKind, StorageRiskSeverity } from "@/lib/season/sensitivities";

/* ------------------------------------------------------------------ */
/* Kurallar, önem, kanal, durum                                        */
/* ------------------------------------------------------------------ */

/** SPEC §7.1 sırasıyla (sıralamada ikinci anahtar). *_FORECAST: Open-Meteo tahminine dayalı hava uyarıları. */
export const ALERT_RULES = [
  "EXPIRY_SOON",
  "USE_SOON",
  "EXPIRED_STT",
  "EXPIRED_TETT",
  "EXPIRED_SKT",
  "MISSING_CRITICAL",
  "BELOW_TARGET",
  "BAG_PACK",
  "NO_DATE",
  "CHECK_DUE",
  "SEASON_WINTER",
  "SEASON_SUMMER",
  "LOCATION_RISK",
  "FROST_FORECAST",
  "HEAT_FORECAST",
  "STORM_FORECAST",
  "CHILD_REACH",
  "AGE_MILESTONE",
  "ORDER_DUE",
  "QUAKE_NEARBY",
] as const;
export type AlertRule = (typeof ALERT_RULES)[number];

export type AlertSubjectType = "lot" | "target" | "check" | "household" | "person" | "order" | "order_line" | "quake";
export type AlertSeverity = "critical" | "high" | "medium" | "low";
export type AlertChannel = "instant" | "digest";

/** `alert.state` — açık → bildirildi → (ertelendi | görüldü) → çözüldü (SPEC §7.2) */
export type AlertLifecycleState = "open" | "notified" | "snoozed" | "acknowledged" | "resolved";

/** Sıralama: küçük olan önce. */
export const SEVERITY_RANK: Record<AlertSeverity, number> = { critical: 0, high: 1, medium: 2, low: 3 };

export type CheckKind = "recharge" | "battery_test" | "pressure" | "sensor_test" | "kit_review" | "freeze_test" | "drill";
export type OrderStatus = "placed" | "shipped" | "delivered" | "cancelled";

/* ------------------------------------------------------------------ */
/* Girdi                                                               */
/* ------------------------------------------------------------------ */

export interface AlertLot {
  id: string;
  /** Katalog kalemi slug'ı */
  slug: string;
  /** Gösterilecek ad (ürün adı, yoksa kalem adı) */
  name: string;
  category: string;
  quantity: number;
  unit: string;
  /** Paket kalorisi (ürün, yoksa katalog) — USE_SOON */
  kcalPerPack?: number | null;
  /** Yalnızca active | opened | in_bag lotlar değerlendirilir; diğerleri yok sayılır */
  status: LotStatus;
  dateType: DateType;
  /** YYYY-MM-DD (ay hassasiyetinde ayın son günü) */
  expiresOn: string | null;
  datePrecision: DatePrecision | null;
  openedOn: string | null;
  useWithinDaysAfterOpen: number | null;
  /** Lotun eklendiği gün (yerel), YYYY-MM-DD — NO_DATE bekleme süresi için */
  createdOn: string;
  locationId: string | null;
  /** Konum adı (konum listesinde bulunamazsa yedek) */
  locationName: string | null;
  /** Katalog hassasiyetleri (SPEC §8.2) */
  sensitivities: string[];
  maxStorageC: number | null;
  /** Bu lot tarih gerektiriyor mu (katalogda tarih türü `none` değil) — NO_DATE */
  needsDate: boolean;
}

export interface AlertLocation {
  id: string;
  name: string;
  heated: boolean;
  winterMinC: number | null;
  summerMaxC: number | null;
  sunlight: boolean;
  humidity: "normal" | "humid";
  /** Yere yakın ve kapaksız/kilitsiz */
  floorLevelOpen: boolean;
  childLock: boolean;
  /** Üst dolap / yüksek raf */
  isHigh: boolean;
}

export interface AlertPerson {
  id: string;
  nickname: string;
  /** YYYY-MM-DD */
  birthDate: string;
  usesDiapers: boolean;
  infantFeeding: InfantFeeding | null;
  /** Günlük mama (ml); yoksa varsayılan — USE_SOON */
  formulaMlPerDay?: number | null;
  /** Ek kalori ve su — USE_SOON; sağlık bilgisi rızası yoksa boş gelir */
  pregnancyDue?: string | null;
  breastfeedingForPersonId?: string | null;
  /** Kayıtlı bez bedeni (SPEC §5.1); 3 ayda bir beden kontrolü mesajında gösterilir */
  diaperSize?: string | null;
}

/** Bir planın bir kalem için hedefi ve geçerli stoğu (motorun StockLine'ından düzleştirilmiş). */
export interface AlertStockLine {
  planId: string;
  planName: string;
  slug: string;
  name: string;
  priority: Priority;
  /** Hedef miktar */
  quantity: number;
  /** Geçerli stok (hedef biriminde) */
  current: number;
  unit: string;
  /** min(1, current / quantity) */
  ratio: number;
  /** Stokta olup sayılmayan miktar hakkında açıklama (ör. ocağın valf tipine uymayan kartuşlar; SPEC §6.4) */
  stockNote?: string | null;
  /** Acil çanta planının satırı */
  evacuation?: boolean;
  /** Çantada eksik ama evdeki stok karşılıyor — BAG_PACK */
  atHome?: boolean;
}

export interface AlertCheck {
  id: string;
  kind: CheckKind;
  /** "Powerbank şarjı", "CO dedektörü testi" … */
  label: string;
  nextDueOn: string | null;
  lastDoneOn: string | null;
  /** Lota bağlıysa: lot etkin değilse (tüketildi vb.) ya da listede yoksa kontrol atlanır */
  lotId?: string | null;
  locationId?: string | null;
}

export interface AlertOrderLine {
  id: string;
  orderId: string;
  title: string;
  /** Tahmini teslim günü YYYY-MM-DD */
  eta: string | null;
  receivedOn: string | null;
  orderStatus: OrderStatus;
  site: string;
  orderNo: string | null;
}

export interface AlertHousehold {
  /** 'MM-DD', varsayılan '10-15' */
  seasonWinterStart: string;
  /** 'MM-DD', varsayılan '05-15' */
  seasonSummerStart: string;
  /** IANA saat dilimi, varsayılan 'Europe/Istanbul' (evaluate kullanmaz; zamanlama fonksiyonlarına verilir) */
  timezone: string;
  /** Hanenin kurulduğu gün (YYYY-MM-DD, hane saat diliminde): yeni hanede kritik eksik bildirimi bekletilir */
  createdOn?: string | null;
}

/** Günlük hava tahmini (Open-Meteo, yaklaşık konum); değerler bilinmiyorsa null. */
export interface AlertWeatherDay {
  /** YYYY-MM-DD (konumun yerel günü) */
  date: string;
  /** °C */
  tMin: number | null;
  tMax: number | null;
  /** En güçlü rüzgâr, km/sa */
  windMax: number | null;
  /** Toplam yağış, mm */
  precip: number | null;
}

export interface AlertWeather {
  days: AlertWeatherDay[];
  /** İl adı (gösterim için) */
  place: string | null;
}

/** Hanenin il merkezine yakın, hissedilecek büyüklükteki deprem (son 72 saat; yükleyici süzer). */
export interface AlertQuake {
  /** "afad:737085" */
  id: string;
  source: "afad" | "emsc";
  /** ISO (UTC) */
  occurredAt: string;
  magnitude: number;
  /** Hanenin il merkezine uzaklık (km) */
  distanceKm: number;
  depthKm: number | null;
  /** "Merkez (Bolu)" */
  place: string;
}

export interface AlertState {
  household: AlertHousehold;
  /** Hava tahmini; konum seçilmemişse ya da tahmin alınamadıysa null / yok (hava kuralları çalışmaz) */
  weather?: AlertWeather | null;
  people: AlertPerson[];
  /** Kuru mama hızı için — USE_SOON */
  pets?: { species: string; foodGPerDay: number }[];
  /** Hanenin girdiği tüketim hızları (`paceKey` → ayda) — USE_SOON */
  useRates?: Record<string, number>;
  locations: AlertLocation[];
  /** Hanenin lotları (her durumda olabilir; etkin olmayanlar yok sayılır) */
  lots: AlertLot[];
  stockLines: AlertStockLine[];
  checks: AlertCheck[];
  orderLines: AlertOrderLine[];
  /** mergeParams(household.params) — `params.alerts`, bez bantları ve tüketim planı için gıda ve su katsayıları kullanılır */
  params: Params;
  /** Yakındaki depremler (SPEC §5.18); konum seçilmemişse boş */
  quakes?: AlertQuake[];
}

/* ------------------------------------------------------------------ */
/* Yükler (e-posta ve uygulama içi gösterim için)                      */
/* ------------------------------------------------------------------ */

export type AlertLotRef = {
  lotId: string;
  slug: string;
  name: string;
  category: string;
  quantity: number;
  unit: string;
  /** "4 adet" */
  quantityText: string;
  status: LotStatus;
  dateType: DateType;
  expiresOn: string | null;
  datePrecision: DatePrecision | null;
  /** "TETT 23 Ara 2026" · "SKT Ağu 2027" · "Tarih yok" */
  dateText: string;
  locationId: string | null;
  locationName: string | null;
  /** E-posta satırı: "Ton balığı — 4 adet — TETT 23 Ara 2026 — Merdiven altı" */
  line: string;
};

/** EXPIRY_SOON ve EXPIRED_* */
export type ExpiryPayload = {
  lot: AlertLotRef;
  /** Etkin son gün: açıldıysa min(etiket tarihi, açılış + X gün) */
  effectiveExpiry: string;
  /** "23 Ara 2026" */
  effectiveExpiryText: string;
  /** "label": etiketteki tarih; "opened": açıldıktan sonraki kullanım süresi */
  expirySource: "label" | "opened";
  /** Kalan gün; geçtiyse negatif */
  daysLeft: number;
  /** "13 gün kaldı" · "bugün doluyor" · "2 gün geçti" */
  daysLeftText: string;
  /** EXPIRY_SOON eşiği (gün); EXPIRED_* için 0 */
  thresholdDays: number;
  advice: string;
};

/** USE_SOON: tüketmeye başlama zamanı (SPEC §5.21) */
export type UseSoonPayload = {
  lot: AlertLotRef;
  effectiveExpiry: string;
  effectiveExpiryText: string;
  /** Hesaplanan en geç başlangıç günü */
  startOn: string;
  /** Bu hızla son tarihe kadar yetişmez */
  tooMany: boolean;
  advice: string;
};

export type NoDatePayload = {
  lot: AlertLotRef;
  /** Lot eklendiğinden beri geçen gün */
  daysWithoutDate: number;
  advice: string;
};

/** MISSING_CRITICAL ve BELOW_TARGET */
export type StockPayload = {
  planId: string;
  planName: string;
  slug: string;
  name: string;
  priority: Priority;
  target: number;
  current: number;
  gap: number;
  unit: string;
  /** 0..1 */
  ratio: number;
  /** Karşılanma yüzdesi (aşağı yuvarlanmış) */
  percent: number;
  /** Eşik yüzdesi: MISSING_CRITICAL 100, BELOW_TARGET belowTargetRatio × 100 */
  thresholdPercent: number;
};

/** BAG_PACK: evde olup çantaya konmamış ürünler (plan başına tek uyarı) */
export type BagPackPayload = {
  planId: string;
  planName: string;
  names: string[];
};

export type CheckPayload = {
  checkId: string;
  kind: CheckKind;
  label: string;
  nextDueOn: string;
  nextDueText: string;
  lastDoneOn: string | null;
  lastDoneText: string | null;
  /** Bugün − son tarih (0 = bugün) */
  daysOverdue: number;
  lot: AlertLotRef | null;
  locationId: string | null;
  locationName: string | null;
};

export type StorageRiskRef = {
  kind: StorageRiskKind;
  severity: StorageRiskSeverity;
  seasonal: boolean;
  message: string;
};

export type SeasonRiskItem = {
  lot: AlertLotRef;
  risks: StorageRiskRef[];
};

export type SeasonUnknownLocation = {
  locationId: string;
  locationName: string;
  /** Bu konumdaki donmaya hassas (freeze_damage / glass_crack) etkin lot sayısı */
  sensitiveLotCount: number;
  message: string;
};

export type SeasonChecklistItem = { key: string; text: string };

/** SEASON_WINTER ve SEASON_SUMMER (kontrol listesi: SPEC §8.3) */
export type SeasonPayload = {
  season: Season;
  year: number;
  /** Hazırlık günü, ör. 2026-10-15 */
  startDate: string;
  startDateText: string;
  /** Uyarının açık kaldığı pencerenin sonu (hariç) */
  windowEnd: string;
  /** Riskli konumdaki hassas lotlar (kış: donma / soğuk; yaz: sıcak / güneş) */
  items: SeasonRiskItem[];
  /** Kış: ısıtılmayan ve sıcaklığı bilinmeyen konumlar → donma testi. Yaz: boş. */
  unknownLocations: SeasonUnknownLocation[];
  checklist: SeasonChecklistItem[];
};

export type LocationRiskPayload = {
  lot: AlertLotRef;
  locationId: string;
  locationName: string;
  risk: StorageRiskRef;
  /** Mevsimsel riskin mevsimi (mevsimsel değilse null) */
  season: Season | null;
  /** Risk penceresinin başladığı yıl (kış 2026 = Ekim 2026 – Mart 2027) */
  seasonYear: number | null;
};

export type WeatherKind = "frost" | "heat" | "storm";

export type WeatherDayRef = AlertWeatherDay & {
  /** "11 Ara 2026" */
  dateText: string;
};

/** Tahmine göre riskli lot ve nedeni */
export type WeatherRiskItem = {
  lot: AlertLotRef;
  reason: string;
};

/** FROST_FORECAST, HEAT_FORECAST, STORM_FORECAST */
export type WeatherPayload = {
  weather: WeatherKind;
  place: string | null;
  /** Koşulun beklendiği günler (bugün ve sonraki 2 gün içinde) */
  days: WeatherDayRef[];
  firstDate: string;
  firstDateText: string;
  /** Don: en düşük sıcaklık · sıcak: en yüksek sıcaklık · fırtına: en güçlü rüzgâr (km/sa) */
  extreme: number;
  /** Fırtına: en yüksek günlük yağış (mm) */
  maxPrecip: number | null;
  items: WeatherRiskItem[];
  advice: string[];
};

export type ChildReachPayload = {
  lot: AlertLotRef;
  locationId: string;
  locationName: string;
  children: { personId: string; nickname: string; ageMonths: number }[];
  advice: string;
};

export type MilestoneItemKey =
  | "complementary_food"
  | "water_start"
  | "formula_stage"
  | "uht_milk"
  | "leave_baby_module"
  | "diaper_count"
  | "size_check"
  | "kcal_band";

/** DB çalıştırıcısının hedefleri yeniden hesapladıktan sonra dolduracağı fark ("hedef 112 → 98"). */
export type TargetDiff = {
  planId: string | null;
  planName: string | null;
  slug: string;
  name: string;
  from: number;
  to: number;
  unit: string;
};

export type MilestonePayload = {
  personId: string;
  nickname: string;
  birthDate: string;
  /** Eşik kodu: "m12", "y4" */
  milestone: string;
  unit: "month" | "year";
  value: number;
  milestoneDate: string;
  milestoneDateText: string;
  /** Bugünkü yaş (tam ay) */
  ageMonths: number;
  items: { key: MilestoneItemKey; message: string }[];
  /** Yer tutucu: evaluate boş bırakır, DB çalıştırıcısı doldurur */
  targetDiffs: TargetDiff[];
};

export type OrderDuePayload = {
  orderId: string;
  /** Bugün gelmesi beklenen, teslim alınmamış satırlar */
  lineIds: string[];
  titles: string[];
  site: string;
  orderNo: string | null;
  eta: string;
  etaText: string;
  advice: string;
};

export interface AlertPayloadMap {
  EXPIRY_SOON: ExpiryPayload;
  USE_SOON: UseSoonPayload;
  EXPIRED_STT: ExpiryPayload;
  EXPIRED_TETT: ExpiryPayload;
  EXPIRED_SKT: ExpiryPayload;
  MISSING_CRITICAL: StockPayload;
  BELOW_TARGET: StockPayload;
  BAG_PACK: BagPackPayload;
  NO_DATE: NoDatePayload;
  CHECK_DUE: CheckPayload;
  SEASON_WINTER: SeasonPayload;
  SEASON_SUMMER: SeasonPayload;
  LOCATION_RISK: LocationRiskPayload;
  FROST_FORECAST: WeatherPayload;
  HEAT_FORECAST: WeatherPayload;
  STORM_FORECAST: WeatherPayload;
  CHILD_REACH: ChildReachPayload;
  AGE_MILESTONE: MilestonePayload;
  ORDER_DUE: OrderDuePayload;
  QUAKE_NEARBY: QuakePayload;
}

/** QUAKE_NEARBY */
export interface QuakePayload {
  quakeId: string;
  source: "afad" | "emsc";
  occurredAt: string;
  magnitude: number;
  distanceKm: number;
  depthKm: number | null;
  place: string;
}

/* ------------------------------------------------------------------ */
/* Çıktı                                                               */
/* ------------------------------------------------------------------ */

/** Yerel gün + saat: bu andan önce gönderilmez (ORDER_DUE: teslim günü 18:00). */
export interface NotBefore {
  /** YYYY-MM-DD (hane saat diliminde) */
  date: string;
  /** 0–23 (yerel) */
  hour: number;
}

export type AlertCandidateOf<R extends AlertRule> = {
  rule: R;
  subjectType: AlertSubjectType;
  subjectId: string;
  /** Tekilleştirme anahtarının parçası: aynı (kural, nesne, eşik) için tek kayıt */
  threshold: string;
  severity: AlertSeverity;
  channel: AlertChannel;
  /** Kısa Türkçe başlık */
  title: string;
  /** Türkçe açıklama + öneri (DB'de `payload.message` olarak saklanır, bkz. toAlertFields) */
  message?: string;
  payload: AlertPayloadMap[R];
  notBefore?: NotBefore;
};

/** Kurala göre ayrışan birleşim: `if (c.rule === "EXPIRY_SOON") c.payload.daysLeft` */
export type AlertCandidate = { [R in AlertRule]: AlertCandidateOf<R> }[AlertRule];

export type AlertPayload = AlertCandidate["payload"];
