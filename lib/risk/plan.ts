/**
 * Konumdan risk düzeyi, risklerden plan önerisi (SPEC §5.23). Saf fonksiyonlar; sunucu, motor ve form aynı hesabı kullanır.
 *
 * Riskler toplanmaz, en büyük ihtiyaç alınır: süre en uzun süren risktir, kesintiler risklerin birleşimidir.
 */
import { findProvince } from "@/data/provinces.tr";
import { DISTRICT_RISKS, PGA_HIGH, PGA_MID, PROVINCE_RISK_ORDER, PROVINCE_RISKS } from "@/data/risk.tr";
import type { HouseholdInput, Outage } from "@/lib/engine/types";
import { countryOf } from "./countries";
import { type PlanRisks, RISK_KEYS, type RiskChoice, type RiskKey, type RiskLevel, RISKS } from "./risks";

export interface Place {
  /** lib/risk/countries.ts kodu */
  country: string;
  city?: string | null;
  district?: string | null;
}

/** Düzeyin nereden geldiği. `none`: bu konum için veri yok. */
export type RiskSource = "district" | "province" | "national" | "none" | "user";

export const riskSourceLabel: Record<RiskSource, string> = {
  district: "ilçe verisi",
  province: "il geneli",
  national: "her yerde aynı",
  none: "veri yok",
  user: "sizin seçiminiz",
};

export interface PlaceRisk {
  /** null: bu konumda uygulanmaz (ör. denizi olmayan ilde tsunami) */
  level: RiskLevel | null;
  source: RiskSource;
}

export interface ResolvedRisk {
  key: RiskKey;
  level: RiskLevel;
  source: RiskSource;
}

export const BASE_DAYS = 3;
export const MAX_SUGGESTED_DAYS = 14;

const LEVELS: readonly RiskLevel[] = ["low", "mid", "high"];
const LETTER: Record<string, RiskLevel | null> = { D: "low", O: "mid", Y: "high", "-": null };
const rank = (l: RiskLevel) => LEVELS.indexOf(l);
export const atLeast = (level: RiskLevel, min: RiskLevel) => rank(level) >= rank(min);

export function quakeLevel(pga: number): RiskLevel {
  return pga >= PGA_HIGH ? "high" : pga >= PGA_MID ? "mid" : "low";
}

/** Risk verisi olan ilin adı; eski serbest metin kayıtlarını da tanır ("Ankara / Çankaya"). */
export function provinceName(place: Place): string | null {
  return place.country === "TR" ? (findProvince(place.city)?.name ?? null) : null;
}

export function districtOptions(place: Place): string[] {
  const province = provinceName(place);
  return Object.keys((province && DISTRICT_RISKS[province]) || {}).sort((a, b) => a.localeCompare(b, "tr"));
}

/** Önce ilçe, sonra il, sonra ülke geneli; her risk ayrı aranır. Veri yoksa "düşük" değil "orta" sayılır. */
export function placeRisk(key: RiskKey, place: Place): PlaceRisk {
  if (RISKS[key].national) return { level: "mid", source: "national" };
  const name = provinceName(place);
  const province = name ? PROVINCE_RISKS[name] : undefined;
  if (!name || !province) return { level: "mid", source: "none" };
  const district = place.district ? DISTRICT_RISKS[name]?.[place.district] : undefined;
  if (key === "deprem") return { level: quakeLevel((district ?? province).pga), source: district ? "district" : "province" };
  if (key === "tsunami" && district) return { level: LETTER[district.tsunami], source: "district" };
  const letter = province.levels[(PROVINCE_RISK_ORDER as readonly string[]).indexOf(key)];
  return { level: LETTER[letter] ?? null, source: "province" };
}

/**
 * Konuma göre seçili gelen riskler: orta ve yüksek olanlar. Savaş hiçbir yerde kendiliğinden seçilmez (resmî veri yok);
 * tsunami yalnızca kıyı ilçesi biliniyorsa seçilir (il düzeyi iç ilçeleri de kapsar).
 */
export function suggestedRisks(place: Place): PlanRisks {
  const out: PlanRisks = {};
  for (const key of RISK_KEYS) {
    if (key === "savas") continue;
    const r = placeRisk(key, place);
    if (r.source === "national" || r.source === "none" || !r.level || r.level === "low") continue;
    if (key === "tsunami" && r.source !== "district") continue;
    out[key] = "auto";
  }
  return out;
}

export function resolveRisks(risks: PlanRisks, place: Place): ResolvedRisk[] {
  return RISK_KEYS.flatMap((key): ResolvedRisk[] => {
    const choice: RiskChoice | undefined = risks[key];
    if (!choice) return [];
    if (choice !== "auto") return [{ key, level: choice, source: "user" }];
    const r = placeRisk(key, place);
    // Seçilmiş ama konumda uygulanmayan risk (ör. il değişti): hane çıkarana kadar en düşük düzeyde kalır
    return [{ key, level: r.level ?? "low", source: r.source }];
  });
}

export function riskDays(r: Pick<ResolvedRisk, "key" | "level">): number {
  return RISKS[r.key].days[rank(r.level)];
}

/** Riskin kestiği hizmetler; düşük düzeyde yaygın kesinti beklenmez. Hidroforlu binada elektrik suyu da keser. */
export function riskOutages(r: Pick<ResolvedRisk, "key" | "level">, home?: Pick<HouseholdInput, "hasBoosterPump">): readonly Outage[] {
  if (r.level === "low") return [];
  const outages = RISKS[r.key].outages;
  return home?.hasBoosterPump && outages.includes("power") && !outages.includes("water") ? [...outages, "water"] : outages;
}

/** Su kesen risk suyun yettiği günü belirler; süreyi uzatan başka bir risk (ör. salgın) su stoğunu büyütmez. */
export function waterDays(risks: readonly ResolvedRisk[], days: number, home: Pick<HouseholdInput, "hasBoosterPump">, outages: readonly Outage[]): number {
  if (!risks.length) return days;
  const longest = Math.max(...risks.map(riskDays));
  const cutting = risks.filter((r) => riskOutages(r, home).includes("water"));
  // Su kesintisini hane kendisi işaretlediyse bütün süre için sayılır
  if (!cutting.length) return outages.includes("water") ? days : Math.min(days, BASE_DAYS);
  const water = Math.max(...cutting.map(riskDays));
  return water >= longest ? days : Math.min(days, Math.max(BASE_DAYS, water));
}

/** Evden çıkış beklenen riskler. Selde yalnızca zemin katta (üst katta kalınır). */
export function exitRisks(risks: readonly ResolvedRisk[], home: Pick<HouseholdInput, "floor">): RiskKey[] {
  return risks
    .filter((r) => {
      const from = RISKS[r.key].exitFrom;
      return !!from && atLeast(r.level, from) && (r.key !== "sel" || home.floor === "ground");
    })
    .map((r) => r.key);
}

export interface PlanSuggestion {
  days: number;
  /** Süreyi belirleyen riskler; boşsa taban ya da ülkenin resmî önerisi */
  causes: RiskKey[];
  outages: Outage[];
  /** Çıkış çantası önerilir mi; nedeni `exits` (boşsa konum verisi yok) */
  bag: boolean;
  exits: RiskKey[];
}

const OUTAGE_ORDER: readonly Outage[] = ["power", "water", "gas", "comms"];

export function planSuggestion(risks: PlanRisks, place: Place, home: Pick<HouseholdInput, "floor">): PlanSuggestion {
  const resolved = resolveRisks(risks, place);
  const base = Math.max(BASE_DAYS, countryOf(place.country).days ?? 0);
  const longest = Math.max(base, ...resolved.map(riskDays));
  const outages = new Set(resolved.flatMap((r) => [...riskOutages(r)]));
  const exits = exitRisks(resolved, home);
  return {
    days: Math.min(MAX_SUGGESTED_DAYS, longest),
    causes: longest > base ? resolved.filter((r) => riskDays(r) === longest).map((r) => r.key) : [],
    // Risk seçilmemişse genel 72 saat planı: elektrik ve su
    outages: resolved.length ? OUTAGE_ORDER.filter((o) => outages.has(o)) : ["power", "water"],
    bag: exits.length > 0 || provinceName(place) === null,
    exits,
  };
}

/** "Deprem, sel ve taşkın ve salgın" yerine "Deprem, Sel ve taşkın, Salgın" */
export function riskNames(keys: readonly RiskKey[]): string {
  const names = keys.map((k) => RISKS[k].short);
  const text = names.length > 1 ? `${names.slice(0, -1).join(", ")} ve ${names.at(-1)}` : (names[0] ?? "");
  return text.charAt(0).toLocaleUpperCase("tr") + text.slice(1);
}
