/**
 * İhtiyaç hesapları (SPEC §6): yaş ve yaş grupları, kalori bandı, emzirme/hamilelik ekleri,
 * kişi başı günlük içme suyu, bez bandı ve gıda payları. Hepsi saf fonksiyon; `today` dışarıdan verilir.
 */
import { ageInMonths, diffDays, normalizeTr } from "@/lib/dates";
import { pct } from "./format";
import type { DiaperBand, KcalBand, Params } from "./params";
import { fixFloat } from "./round";
import type { PersonInput, PetInput } from "./types";

/* ------------------------------------------------------------------ */
/* Yaş eşikleri                                                        */
/* ------------------------------------------------------------------ */

/** 0–24 ay (hariç): bebek. Kalori tablosuna girmez; mama/ek gıda bebek modülünde hesaplanır. */
export const INFANT_MAX_MONTHS = 24;
/** < 6 ay: içme suyu yok (anne sütü), ek gıda yok */
export const EARLY_INFANT_MAX_MONTHS = 6;
/** Yetişkin (telefon, kafa lambası, yetişkin başı kalemler): 18+ yaş */
export const ADULT_MIN_YEARS = 18;
/** Su tablosunda "yetişkin" değeri 13+ yaş için geçerli */
export const WATER_ADULT_MIN_YEARS = 13;
/** Çocuk: 2–12 yaş */
export const CHILD_MAX_YEARS = 12;
/** Bebek uyku tulumu ve oda termometresi: bez kullanan, 4 yaş altı */
export const SLEEPSACK_MAX_MONTHS = 48;
/** Maske: 2 yaş ve üstü */
export const MASK_MIN_YEARS = 2;
/** Emzirme ek kalorisi bu yaştan (ay) sonra biter */
export const BREASTFEEDING_EXTRA_MAX_MONTHS = 12;

export type AgeGroup = "infant" | "child" | "teen" | "adult";

export const AGE_GROUP_LABEL: Record<AgeGroup, string> = {
  infant: "bebek",
  child: "çocuk",
  teen: "genç",
  adult: "yetişkin",
};

type Born = Pick<PersonInput, "birthDate">;

export function ageMonthsAt(person: Born, today: string): number {
  return ageInMonths(person.birthDate, today);
}

export function ageYearsAt(person: Born, today: string): number {
  return Math.floor(ageMonthsAt(person, today) / 12);
}

/** < 24 ay */
export function isInfant(person: Born, today: string): boolean {
  return ageMonthsAt(person, today) < INFANT_MAX_MONTHS;
}

/** ≥ 18 yaş */
export function isAdult(person: Born, today: string): boolean {
  return ageYearsAt(person, today) >= ADULT_MIN_YEARS;
}

/** 2–12 yaş */
export function isChild(person: Born, today: string): boolean {
  return !isInfant(person, today) && ageYearsAt(person, today) <= CHILD_MAX_YEARS;
}

export function ageGroup(person: Born, today: string): AgeGroup {
  if (isInfant(person, today)) return "infant";
  const years = ageYearsAt(person, today);
  if (years <= CHILD_MAX_YEARS) return "child";
  if (years < ADULT_MIN_YEARS) return "teen";
  return "adult";
}

/* ------------------------------------------------------------------ */
/* Kalori                                                              */
/* ------------------------------------------------------------------ */

/** Yaşa uyan bant: alt sınırı (minAge) yaşa eşit ya da küçük olanların en büyüğü. */
export function kcalBand(table: KcalBand[], years: number): KcalBand | null {
  let best: KcalBand | null = null;
  for (const band of table) {
    if (band.minAge <= years && (!best || band.minAge > best.minAge)) best = band;
  }
  return best;
}

/** Kalori tablosundan günlük değer (hareketsiz). 0–24 ay: 0. Cinsiyet belirtilmemişse kadın/erkek ortalaması. */
export function baseKcalPerDay(person: PersonInput, today: string, params: Params): number {
  if (isInfant(person, today)) return 0;
  const band = kcalBand(params.food.kcalTable, ageYearsAt(person, today));
  if (!band) return 0;
  if (person.sex === "female") return band.female;
  if (person.sex === "male") return band.male;
  return fixFloat((band.female + band.male) / 2);
}

export interface ExtraKcal {
  kcal: number;
  /** Değerin geldiği katsayı */
  param?: string;
}

/** Emzirme eki: bebek < 6 ay → +330, 6–12 ay → +400, 12+ ay → 0 (bebek `breastfeedingForPersonId` ile bulunur). */
export function breastfeedingExtraKcal(
  person: PersonInput,
  people: PersonInput[],
  today: string,
  params: Params,
): ExtraKcal {
  if (!person.breastfeedingForPersonId) return { kcal: 0 };
  const baby = people.find((p) => p.id === person.breastfeedingForPersonId);
  if (!baby) return { kcal: 0 };
  const months = ageMonthsAt(baby, today);
  if (months < EARLY_INFANT_MAX_MONTHS) return { kcal: params.food.breastfeeding0to6Kcal, param: "food.breastfeeding0to6Kcal" };
  if (months < BREASTFEEDING_EXTRA_MAX_MONTHS)
    return { kcal: params.food.breastfeeding6to12Kcal, param: "food.breastfeeding6to12Kcal" };
  return { kcal: 0 };
}

/** Tahmini doğum tarihine kalan gün; tarih yoksa ya da geçtiyse null. */
export function daysUntilDue(person: Pick<PersonInput, "pregnancyDue">, today: string): number | null {
  if (!person.pregnancyDue) return null;
  const days = diffDays(today, person.pregnancyDue);
  return days >= 0 ? days : null;
}

/** Hamile: tahmini doğum tarihi girilmiş ve henüz geçmemiş. */
export function isPregnant(person: Pick<PersonInput, "pregnancyDue">, today: string): boolean {
  return daysUntilDue(person, today) !== null;
}

/** Tamamlanmış gebelik haftası = 40 − doğuma kalan hafta (yukarı yuvarlanmış) = ⌊(280 − kalan gün) / 7⌋. */
export function gestationalWeek(person: Pick<PersonInput, "pregnancyDue">, today: string): number | null {
  const days = daysUntilDue(person, today);
  if (days === null) return null;
  return Math.floor((280 - days) / 7);
}

/** Hamilelik eki: 14–27. hafta (2. trimester) → +340, 28+ (3. trimester) → +450, öncesi 0. */
export function pregnancyExtraKcal(person: PersonInput, today: string, params: Params): ExtraKcal {
  const week = gestationalWeek(person, today);
  if (week === null) return { kcal: 0 };
  if (week >= 28) return { kcal: params.food.pregnancyT3Kcal, param: "food.pregnancyT3Kcal" };
  if (week >= 14) return { kcal: params.food.pregnancyT2Kcal, param: "food.pregnancyT2Kcal" };
  return { kcal: 0 };
}

const VEGETARIAN_FLAGS = new Set(["vegetarian", "vejetaryen", "vegan"]);

/** Beslenme notunda vejetaryen (ya da vegan) işaretli mi. */
export function isVegetarian(person: Pick<PersonInput, "dietFlags">): boolean {
  return (person.dietFlags ?? []).some((flag) => VEGETARIAN_FLAGS.has(normalizeTr(flag)));
}

/* ------------------------------------------------------------------ */
/* Su                                                                  */
/* ------------------------------------------------------------------ */

/** Gerekçe ve iz için bir ihtiyaç satırı. */
export interface NeedLine {
  /** Gerekçede görünen kısa etiket: "yetişkin", "emzirme ek", "bebek" */
  label: string;
  value: number;
  /** Değerin geldiği katsayı yolu ("elle" işareti için) */
  param?: string;
  /** Kişinin takma adı (iz satırlarında) */
  name?: string;
  personId?: string;
}

export function isFormulaFed(person: Pick<PersonInput, "infantFeeding">): boolean {
  return person.infantFeeding === "formula" || person.infantFeeding === "mixed";
}

/** Günlük mama (ml): kullanıcı girdiyse o, yoksa varsayılan. */
export function formulaMlPerDay(person: Pick<PersonInput, "formulaMlPerDay">, params: Params): number {
  return person.formulaMlPerDay ?? params.food.formulaDefaultMlPerDay;
}

/**
 * Kişinin günlük içme + yemek suyu satırları (L/gün):
 * 13+ yaş → yetişkin değeri; 2–12 → çocuk; 6–24 ay → bebek değeri; < 6 ay → 0 (anne sütü);
 * mama/karışık beslenen bebeğe mama suyu (ml/1000 × durulama payı); emziren kişiye ek su.
 */
export function drinkingWaterLines(person: PersonInput, today: string, params: Params): NeedLine[] {
  const w = params.water;
  const months = ageMonthsAt(person, today);
  const base = { name: person.nickname, personId: person.id };
  const lines: NeedLine[] = [];
  if (months >= INFANT_MAX_MONTHS) {
    const years = Math.floor(months / 12);
    if (years >= WATER_ADULT_MIN_YEARS) {
      lines.push({
        ...base,
        label: years >= ADULT_MIN_YEARS ? AGE_GROUP_LABEL.adult : AGE_GROUP_LABEL.teen,
        value: w.adultLPerDay,
        param: "water.adultLPerDay",
      });
    } else {
      lines.push({ ...base, label: AGE_GROUP_LABEL.child, value: w.childLPerDay, param: "water.childLPerDay" });
    }
  } else {
    const formula = isFormulaFed(person);
    if (months >= EARLY_INFANT_MAX_MONTHS) {
      lines.push({ ...base, label: AGE_GROUP_LABEL.infant, value: w.infantLPerDay, param: "water.infantLPerDay" });
    } else if (!formula) {
      lines.push({ ...base, label: person.infantFeeding === "breast" ? "bebek (anne sütü)" : "bebek", value: 0 });
    }
    if (formula) {
      lines.push({
        ...base,
        label: "mama suyu",
        value: fixFloat((formulaMlPerDay(person, params) / 1000) * w.formulaRinseMultiplier),
        param: "water.formulaRinseMultiplier",
      });
    }
  }
  if (person.breastfeedingForPersonId) {
    lines.push({ ...base, label: "emzirme ek", value: w.breastfeedingExtraLPerDay, param: "water.breastfeedingExtraLPerDay" });
  }
  return lines;
}

export function petWaterLine(pet: PetInput): NeedLine {
  const name = pet.name?.trim() || pet.species;
  return { label: `evcil hayvan (${name})`, value: pet.waterLPerDay, name };
}

/* ------------------------------------------------------------------ */
/* Bez                                                                 */
/* ------------------------------------------------------------------ */

export interface DiaperBandInfo {
  perDay: number;
  fromMonths: number;
  /** Üst sınır (ay, hariç); null = sınırsız */
  toMonths: number | null;
}

/** Yaşa (ay) göre bez bandı; bantların üst sınırı hariçtir (6 aylık bebek 6–12 ay bandındadır). */
export function diaperBandFor(months: number, bands: DiaperBand[]): DiaperBandInfo {
  const sorted = [...bands].sort((a, b) => (a.maxMonths ?? Infinity) - (b.maxMonths ?? Infinity));
  let from = 0;
  for (const band of sorted) {
    if (band.maxMonths === null || months < band.maxMonths) {
      return { perDay: band.perDay, fromMonths: from, toMonths: band.maxMonths };
    }
    from = band.maxMonths;
  }
  const last = sorted[sorted.length - 1];
  return { perDay: last?.perDay ?? 0, fromMonths: from, toMonths: null };
}

export function diaperBandLabel(info: DiaperBandInfo): string {
  return info.toMonths === null ? `${info.fromMonths}+ ay` : `${info.fromMonths}–${info.toMonths} ay`;
}

/* ------------------------------------------------------------------ */
/* Gıda payları                                                        */
/* ------------------------------------------------------------------ */

export const FOOD_SHARE_KEYS = [
  "ready",
  "protein",
  "cannedLegumes",
  "dry",
  "legumes",
  "nocookCarbs",
  "dense",
  "breakfast",
  "driedFruit",
  "oil",
  "sugar",
] as const;

export type FoodShareKey = (typeof FOOD_SHARE_KEYS)[number];
export type FoodShareMap = Record<FoodShareKey, number>;
export type ShareSetKey = "shares" | "sharesLong" | "sharesVeryLong";

/** Pay anahtarı → kural anahtarı (`cannedLegumes` yalnızca vejetaryen kaydırmasından pay alır) */
export const FOOD_SHARE_RULE_KEY: Record<FoodShareKey, string> = {
  ready: "food.ready",
  protein: "food.protein",
  cannedLegumes: "food.canned_legumes",
  dry: "food.dry",
  legumes: "food.legumes",
  nocookCarbs: "food.nocook_carbs",
  dense: "food.dense",
  breakfast: "food.breakfast",
  driedFruit: "food.dried_fruit",
  oil: "food.oil",
  sugar: "food.sugar",
};

export const FOOD_SHARE_LABEL: Record<FoodShareKey, string> = {
  ready: "hazır yemek konservesi",
  protein: "protein konservesi",
  cannedLegumes: "baklagil konservesi",
  dry: "pişirme gerektiren kuru gıda",
  legumes: "kuru baklagil",
  nocookCarbs: "pişirmesiz karbonhidrat",
  dense: "enerjisi yoğun gıda",
  breakfast: "kahvaltılık ve süt",
  driedFruit: "kuru meyve",
  oil: "sıvı yağ",
  sugar: "şeker / bal",
};

/** < 30 gün → shares, 30–89 → sharesLong, 90+ → sharesVeryLong (eşikler katsayıdır). */
export function shareSetFor(days: number, params: Params): ShareSetKey {
  if (days >= params.food.veryLongMinDays) return "sharesVeryLong";
  if (days >= params.food.rotatingPantryMinDays) return "sharesLong";
  return "shares";
}

/** Çıkarılan payları kalan pozitif paylara oranla dağıtır (toplam korunur). */
function redistribute(shares: FoodShareMap, remove: readonly FoodShareKey[]): FoodShareMap {
  const out = { ...shares };
  let removed = 0;
  for (const key of remove) {
    removed += out[key];
    out[key] = 0;
  }
  if (removed <= 0) return out;
  const rest = FOOD_SHARE_KEYS.filter((k) => !remove.includes(k) && out[k] > 0);
  const restSum = rest.reduce((sum, k) => sum + out[k], 0);
  if (restSum <= 0) return out;
  for (const key of rest) out[key] = out[key] + (removed * out[key]) / restSum;
  return out;
}

export interface FoodShareResult {
  setKey: ShareSetKey;
  /** Katsayılardaki paylar (cannedLegumes = 0) */
  base: FoodShareMap;
  /** Pişirme, vejetaryen ve katalog düzeltmelerinden sonra */
  shares: FoodShareMap;
  /** Türkçe açıklamalar (gerekçeye eklenir) */
  adjustments: string[];
}

/**
 * Gıda payları:
 * 1. Plan süresine göre pay seti.
 * 2. Pişirme yoksa kuru gıda ve kuru baklagil payı sıfırlanıp kalan pozitif paylara oranla dağıtılır.
 * 3. Vejetaryen kalori oranı f: protein payının f kadarı yarı yarıya baklagil konservesi ve enerjisi yoğun gıdaya kayar.
 * 4. Bu planın kataloğunda kalemi olmayan payların (ör. acil çantada kahvaltılık) kalan paylara dağıtılması.
 */
export function computeFoodShares(opts: {
  days: number;
  cookingAvailable: boolean;
  vegetarianFraction: number;
  /** Katalogda kalemi olan pay anahtarları; verilmezse hepsi var sayılır */
  availableKeys?: ReadonlySet<FoodShareKey>;
  params: Params;
}): FoodShareResult {
  const setKey = shareSetFor(opts.days, opts.params);
  const raw = opts.params.food[setKey];
  const base: FoodShareMap = {
    ready: raw.ready,
    protein: raw.protein,
    cannedLegumes: 0,
    dry: raw.dry,
    legumes: raw.legumes,
    nocookCarbs: raw.nocookCarbs,
    dense: raw.dense,
    breakfast: raw.breakfast,
    driedFruit: raw.driedFruit,
    oil: raw.oil,
    sugar: raw.sugar,
  };
  let shares: FoodShareMap = { ...base };
  const adjustments: string[] = [];

  if (!opts.cookingAvailable) {
    const removed = shares.dry + shares.legumes;
    if (removed > 0) {
      shares = redistribute(shares, ["dry", "legumes"]);
      adjustments.push(
        `Pişirme imkânı yok: pişirme gerektiren kuru gıda ve baklagil payı (${pct(removed)}) diğer gıdalara oranla dağıtıldı.`,
      );
    }
  }

  const f = Math.min(1, Math.max(0, opts.vegetarianFraction));
  if (f > 0 && shares.protein > 0) {
    const moved = shares.protein * f;
    shares.protein -= moved;
    shares.cannedLegumes += moved / 2;
    shares.dense += moved / 2;
    adjustments.push(
      `Vejetaryen kişilerin kalori payı ${pct(f)}: protein konservesi payının bu kadarı (${pct(moved)}) yarı yarıya baklagil konservesine ve enerjisi yoğun gıdaya kaydırıldı.`,
    );
  }

  if (opts.availableKeys) {
    const available = opts.availableKeys;
    const missing = FOOD_SHARE_KEYS.filter((k) => shares[k] > 0 && !available.has(k));
    if (missing.length > 0) {
      const removed = missing.reduce((sum, k) => sum + shares[k], 0);
      shares = redistribute(shares, missing);
      adjustments.push(
        `Bu planda olmayan kalemlerin payı (${missing.map((k) => FOOD_SHARE_LABEL[k]).join(", ")}: ${pct(removed)}) diğer gıdalara oranla dağıtıldı.`,
      );
    }
  }

  // 12 hane: kayan nokta gürültüsünü siler (0,4375 tam kalır) ama payların toplamını 1'den kaydırmaz
  for (const key of FOOD_SHARE_KEYS) shares[key] = fixFloat(shares[key], 12);
  return { setKey, base, shares, adjustments };
}
