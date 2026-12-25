/**
 * Öneri motoru ve uyarı kurallarının ortak, veritabanından bağımsız tipleri.
 * Motor saf fonksiyonlardan oluşur: aynı girdi → aynı çıktı. `today` her zaman dışarıdan verilir.
 */

export type Priority = "kritik" | "onemli" | "iyi" | "doktora";
export type Outage = "power" | "water" | "gas" | "comms";
export type Season = "winter" | "summer";
export type DateType = "STT" | "TETT" | "SKT" | "check" | "none";
export type DatePrecision = "day" | "month" | "year";
export type LotStatus = "active" | "opened" | "consumed" | "discarded" | "donated" | "in_bag";
export type Sex = "female" | "male" | "unspecified";
export type Activity = "sedentary" | "moderate" | "active";
export type InfantFeeding = "breast" | "formula" | "mixed";
export type BatteryType = "AA" | "AAA" | "18650" | "USB" | "builtin";
export type ItemScope = "home" | "bag" | "both";

/** Ürün/kalem hassasiyetleri (SPEC §8.2). `odor_source`: koku yayan kimyasal/gaz (PET su ile aynı yerde olamaz). */
export type Sensitivity =
  | "freeze_damage"
  | "glass_crack"
  | "cold_performance"
  | "heat_sensitive"
  | "sunlight_sensitive"
  | "odor_absorbing"
  | "odor_source"
  | "humidity_sensitive"
  | "hazard_child"
  | "heavy";

export interface HouseholdInput {
  floor: "ground" | "mid" | "top";
  hasBoosterPump: boolean;
  heating: "combi" | "central" | "electric" | "stove";
  cooking: "gas" | "electric" | "induction";
  balcony: "none" | "open" | "closed";
  hasCar: boolean;
  /** 'MM-DD', varsayılan '10-15' */
  seasonWinterStart: string;
  /** 'MM-DD', varsayılan '05-15' */
  seasonSummerStart: string;
  /** Kamp ocağının valf tipi (lib/engine/valve.ts); yoksa katalogdaki kamp ocağının tipi */
  stoveValveType?: string | null;
}

export interface PersonInput {
  id: string;
  nickname: string;
  /** YYYY-MM-DD (hassasiyet ay/yıl ise ayın/yılın ilk günü) */
  birthDate: string;
  sex: Sex;
  activity?: Activity;
  /** Tahmini doğum tarihi (hamilelik) */
  pregnancyDue?: string | null;
  /** Emzirilen bebeğin kişi kimliği */
  breastfeedingForPersonId?: string | null;
  infantFeeding?: InfantFeeding | null;
  formulaMlPerDay?: number | null;
  usesDiapers?: boolean;
  dietFlags?: string[];
  hasRegularMeds?: boolean;
  complementaryFoodApproved?: boolean;
}

export interface PetInput {
  id: string;
  name?: string;
  species: string;
  weightKg?: number | null;
  foodGPerDay: number;
  waterLPerDay: number;
}

export interface DeviceInput {
  id: string;
  name: string;
  batteryType: BatteryType;
  batteryCount: number;
  runtimeHours: number;
  dailyUseHours: number;
}

export interface PlanInput {
  id?: string;
  name?: string;
  days: number;
  outages: Outage[];
  evacuation: boolean;
  seasonMode: "auto" | "both";
  /** Yedek pişirme için gazlı kamp ocağı kullanılacak mı */
  campStove: boolean;
  /** Seçilen riskler, düzeyleri konumdan çözülmüş (SPEC §5.23). Yoksa risk seçilmemiş genel plan. */
  risks?: readonly import("@/lib/risk/plan").ResolvedRisk[] | null;
}

export interface CatalogItemInput {
  slug: string;
  name: string;
  category: string;
  unit: string;
  defaultPriority: Priority;
  ruleKey?: string | null;
  scope?: ItemScope;
  packSize?: number | null;
  packUnit?: string | null;
  kcalPerPack?: number | null;
  defaultQuantity?: number | null;
  dateTypeDefault?: "STT" | "TETT" | "SKT" | "none";
  sensitivities?: string[];
  maxStorageC?: number | null;
  /** Gaz kartuşu / ocak valf tipi (lib/engine/valve.ts) */
  valveType?: string | null;
  /** Hanenin öncelik tercihi (catalog_pref.priority); varsa kuralın önerdiği önceliğe üstün gelir */
  preferredPriority?: Priority | null;
  note?: string | null;
}

/** Hanenin bir kalem için seçtiği ürün: paket yuvarlamada kullanılır. */
export interface PreferredPack {
  size: number;
  unit: string;
  name?: string;
  kcalPerPack?: number | null;
}

export interface PackInfo {
  /** Bir paketin büyüklüğü (`unit` cinsinden) */
  size: number;
  unit: string;
  /** Hedefi karşılayan paket sayısı (yukarı yuvarlanmış) */
  count: number;
  productName?: string;
}

export interface TraceStep {
  label: string;
  value: number | string;
  unit?: string;
  /** Katsayı hane ayarlarında elle değiştirildiyse true */
  overridden?: boolean;
  /** Adımın dayandığı katsayının yolu (ör. "water.adultLPerDay"); arayüz katsayı düzenleyicisine bağlayabilir */
  param?: string;
}

export interface Target {
  /** Katalog kalemi slug'ı */
  slug: string;
  quantity: number;
  unit: string;
  priority: Priority;
  /** "neden bu kadar?" açıklaması (Türkçe) */
  reason: string;
  trace: TraceStep[];
  pack?: PackInfo;
  note?: string;
}

export interface RotationMonth {
  /** YYYY-MM */
  month: string;
  items: { slug: string; quantity: number; unit: string }[];
}

export interface RotationPlan {
  months: RotationMonth[];
  /** Depolama hacmi tahmini (litre) */
  storageLitres: number;
  note: string;
}

export interface EngineInput {
  household: HouseholdInput;
  people: PersonInput[];
  pets: PetInput[];
  devices: DeviceInput[];
  plan: PlanInput;
  /** Varsayılanlar + hane üstüne yazımları birleştirilmiş katsayılar */
  params: import("./params").Params;
  /** Hanenin elle değiştirdiği katsayı yolları (gerekçede "elle" göstermek için), ör. "water.adultLPerDay" */
  overriddenParams?: string[];
  /** YYYY-MM-DD */
  today: string;
  catalog: CatalogItemInput[];
  /** slug → tercih edilen ürün paketi */
  preferredPacks?: Record<string, PreferredPack>;
}

export interface EngineResult {
  targets: Target[];
  seasons: Season[];
  effectiveOutages: Outage[];
  /** Planın sonu (today + days) YYYY-MM-DD */
  planEnd: string;
  /** 30+ gün planlarda döner kiler takvimi */
  rotation?: RotationPlan;
  notes: string[];
  /** Kalori ve su özeti (computeTargets her zaman doldurur) */
  summary?: EngineSummary;
}

export interface EngineSummary {
  /** Günlük toplam kalori (stres/soğuk payı dahil, 0–24 ay bebekler hariç) */
  kcalPerDay: number;
  /** Plan boyunca toplam kalori = round(kcalPerDay × gün) */
  kcalTotal: number;
  /** Günlük içme + yemek suyu (sıcak hava çarpanı dahil), L */
  drinkingLPerDay: number;
}

/* ---------------- Stok / eksik ---------------- */

export interface LotInput {
  id: string;
  /** Katalog kalemi slug'ı */
  slug: string;
  quantity: number;
  unit: string;
  status: LotStatus;
  dateType: DateType;
  expiresOn?: string | null;
  openedOn?: string | null;
  useWithinDaysAfterOpen?: number | null;
  product?: { packSize?: number | null; packUnit?: string | null; kcalPerPack?: number | null } | null;
  locationId?: string | null;
  needsCheck?: boolean;
  /** Ürünün valf tipi (gaz kartuşu); yoksa katalog kaleminin tipi varsayılır */
  valveType?: string | null;
}

export type LotStockState =
  | "valid" // plan sonuna kadar geçerli, tam sayılır
  | "expiring" // plan bitmeden dolacak ("yakında dolacak")
  | "expired" // tarihi geçmiş
  | "excluded" // tüketildi/atıldı vb. ya da bu plana sayılmaz
  | "unconvertible" // birim hedefe çevrilemedi
  | "implausible" // tek kayıt için gerçek olamayacak kadar çok kalori (yanlış miktar ya da birim)
  | "mismatch"; // gaz kartuşu ocağın valf tipine uymuyor (sayılmaz)

export interface LotContribution {
  lotId: string;
  state: LotStockState;
  /** Hedef biriminde katkı (sayılan kısım) */
  counted: number;
  /** Hedef biriminde ham miktar */
  amount: number;
  effectiveExpiry?: string | null;
}

export interface StockLine {
  slug: string;
  target: Target;
  /** Hedef birimindeki geçerli stok */
  current: number;
  /** Plan bitmeden dolacak miktar (sayılmayan) */
  expiringSoon: number;
  /** Tarihi geçmiş miktar: STT/SKT ya da açıldıktan sonraki süresi dolmuş (sayılmaz). TETT'liler `expiredTett`'te */
  expired: number;
  /** Tarihi geçmiş TETT'li miktar: "kontrol edip tüket" (sayılıp sayılmaması `params.stock.expiredTett`) */
  expiredTett: number;
  /** Ocağın valf tipine uymayan kartuş miktarı (sayılmaz; yalnızca kartuş kalemlerinde) */
  mismatched?: number;
  /** Uyumsuz kartuşlar için Türkçe açıklama ("3 adet kartuş ocağın valf tipine uymuyor…") */
  stockNote?: string;
  gap: number;
  /** Bu kalemin eksiğinden diğer gıdaların fazlasıyla karşılanan miktar (lib/engine/food-pool.ts); `gap` ve `ratio` bunu içerir */
  covered?: number;
  /** min(1, current/target) */
  ratio: number;
  lots: LotContribution[];
}

export interface ScoreResult {
  /** 0..1 */
  score: number;
  /** 0..1, yalnızca Kritik kalemler */
  criticalScore: number;
}
