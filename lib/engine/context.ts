/**
 * Motor bağlamı: girdiden bir kez türetilen değerler (etkin kesintiler, ısınma kaybı, pişirme imkânı,
 * mevsimler, kişi bilgileri, su ve kalori ihtiyacı, pilli cihazlar). Kurallar yalnızca bu bağlamı okur.
 */
import { addDays } from "@/lib/dates";
import { waterDays } from "@/lib/risk/plan";
import type { RiskKey, RiskLevel } from "@/lib/risk/risks";
import { DEFAULT_SEASON, seasonsForPlan } from "@/lib/season/calendar";
import {
  AGE_GROUP_LABEL,
  type AgeGroup,
  ageGroup,
  ageMonthsAt,
  baseKcalPerDay,
  breastfeedingExtraKcal,
  computeFoodShares,
  drinkingWaterLines,
  FOOD_SHARE_KEYS,
  FOOD_SHARE_RULE_KEY,
  type FoodShareKey,
  type FoodShareMap,
  INFANT_MAX_MONTHS,
  isPregnant,
  isVegetarian,
  type NeedLine,
  petWaterLine,
  pregnancyExtraKcal,
  type ShareSetKey,
} from "./needs";
import type { Params } from "./params";
import { fixFloat, roundKcal } from "./round";
import { resolveStoveValve, type StoveValve } from "./valve";
import type {
  BatteryType,
  CatalogItemInput,
  EngineInput,
  HouseholdInput,
  Outage,
  PersonInput,
  PetInput,
  PlanInput,
  PreferredPack,
  Season,
} from "./types";

export const OUTAGE_ORDER: readonly Outage[] = ["power", "water", "gas", "comms"];

export interface PersonCtx {
  person: PersonInput;
  /** `today` itibarıyla tam ay */
  months: number;
  years: number;
  group: AgeGroup;
  /** < 24 ay */
  infant: boolean;
  /** ≥ 18 yaş */
  adult: boolean;
  /** Kalori tablosundan günlük değer (0–24 ay: 0) */
  kcalBase: number;
  kcalBreastfeeding: number;
  kcalBreastfeedingParam?: string;
  kcalPregnancy: number;
  kcalPregnancyParam?: string;
  pregnant: boolean;
  vegetarian: boolean;
}

export interface WaterNeeds {
  /** Kişi (girdi sırasıyla, ekleri hemen arkasında) ve evcil hayvan satırları, L/gün */
  lines: NeedLine[];
  /** Günlük toplam (sıcak hava çarpanı hariç) */
  perDayBase: number;
  /** 1 ya da sıcak hava çarpanı (plan yazı kapsıyorsa) */
  heat: number;
  /** perDayBase × heat */
  perDay: number;
  /** min(gün, depolanan su tavanı) */
  storedDays: number;
  /** Tavanı aşan gün sayısı (arıtma kalemleri) */
  remainingDays: number;
  /** perDay × storedDays (yuvarlanmamış) */
  storedLitresRaw: number;
  /** perDay × remainingDays (yuvarlanmamış) */
  remainingLitres: number;
}

export interface FoodNeeds {
  /** Kişi kalori satırları ve ekleri (0–24 ay hariç) */
  lines: NeedLine[];
  /** Günlük toplam, stres payı hariç */
  basePerDay: number;
  stress: number;
  /** basePerDay × stres payı */
  perDay: number;
  /** round(perDay × gün) */
  total: number;
  /** Vejetaryen kişilerin kalori oranı (0..1) */
  vegetarianFraction: number;
  shareSet: ShareSetKey;
  baseShares: FoodShareMap;
  shares: FoodShareMap;
  adjustments: string[];
}

export interface DeviceNeed {
  name: string;
  batteryType: BatteryType;
  batteryCount: number;
  runtimeHours: number;
  dailyUseHours: number;
  /** Bu cihazdan kaç tane */
  count: number;
}

export interface EngineContext {
  input: EngineInput;
  params: Params;
  today: string;
  household: HouseholdInput;
  plan: PlanInput;
  days: number;
  /** Suyun kesik sayıldığı gün: seçilen riskler suyu daha kısa kesiyorsa plan süresinden az */
  waterDays: number;
  /** Seçilen riskler; risk seçilmemiş planda ve çantada null */
  risks: ReadonlyMap<RiskKey, RiskLevel> | null;
  evacuation: boolean;
  /** today + days */
  planEnd: string;
  seasons: Season[];
  winter: boolean;
  summer: boolean;
  /** plan.outages ∪ türetilenler, sabit sırada */
  effectiveOutages: Outage[];
  /** Ev özelliklerinden türetilen kesintiler (hidrofor: elektrik → su) */
  derivedOutages: Outage[];
  powerOutage: boolean;
  waterOutage: boolean;
  gasOutage: boolean;
  commsOutage: boolean;
  /** Kesintide ısınma çalışmıyor */
  heatingLoss: boolean;
  /** Evin asıl ocağı bu kesintilerde çalışıyor mu */
  primaryCookingWorks: boolean;
  /** Pişirme imkânı: evden çıkış değil ve (kamp ocağı ya da asıl ocak çalışıyor) */
  cookingAvailable: boolean;
  /** Ev içinde gaz/yakıt yakılıyor (CO riski) */
  gasIndoors: boolean;
  people: PersonCtx[];
  pets: PetInput[];
  /** Tüm kişiler */
  persons: number;
  /** 18+ yaş */
  adults: number;
  /** 24 ay ve üstü (kalori tablosundakiler) */
  personsOver2: number;
  /** Bez kullananlar */
  diaperUsers: PersonCtx[];
  overridden: ReadonlySet<string>;
  /** Plana uygun (kapsamı filtrelenmiş, slug'a göre tekilleştirilmiş) katalog */
  catalog: CatalogItemInput[];
  /** Girdi kataloğunun tamamı (ör. kartuş boyutu aramak için) */
  catalogAll: CatalogItemInput[];
  catalogBySlug: ReadonlyMap<string, CatalogItemInput>;
  /** Plana uygun katalogdaki kural anahtarları */
  availableRuleKeys: ReadonlySet<string>;
  preferredPacks: Record<string, PreferredPack>;
  water: WaterNeeds;
  food: FoodNeeds;
  devices: DeviceNeed[];
  /** Hanede cihaz tanımlı değil, katsayılardaki varsayılan cihazlar kullanıldı */
  devicesAreDefault: boolean;
  /** Kamp ocağının valf tipi (hane ayarı ya da katalog varsayılanı) */
  stoveValve: StoveValve;
}

/** Ev planı: kapsam home|both; acil çanta planı: bag|both. Kapsam yoksa home. */
export function inPlanScope(item: Pick<CatalogItemInput, "scope">, evacuation: boolean): boolean {
  const scope = item.scope ?? "home";
  return evacuation ? scope === "bag" || scope === "both" : scope === "home" || scope === "both";
}

function personContext(person: PersonInput, people: PersonInput[], today: string, params: Params): PersonCtx {
  const months = ageMonthsAt(person, today);
  const group = ageGroup(person, today);
  const infant = months < INFANT_MAX_MONTHS;
  const bf = infant ? { kcal: 0 } : breastfeedingExtraKcal(person, people, today, params);
  const preg = infant ? { kcal: 0 } : pregnancyExtraKcal(person, today, params);
  return {
    person,
    months,
    years: Math.floor(months / 12),
    group,
    infant,
    adult: group === "adult",
    kcalBase: baseKcalPerDay(person, today, params),
    kcalBreastfeeding: bf.kcal,
    kcalBreastfeedingParam: bf.param,
    kcalPregnancy: preg.kcal,
    kcalPregnancyParam: preg.param,
    pregnant: isPregnant(person, today),
    vegetarian: isVegetarian(person),
  };
}

function waterNeeds(input: EngineInput, hot: boolean, days: number): WaterNeeds {
  const { params, today } = input;
  const w = params.water;
  const lines: NeedLine[] = [
    ...input.people.flatMap((p) => drinkingWaterLines(p, today, params)),
    ...input.pets.filter((pet) => pet.waterLPerDay > 0).map(petWaterLine),
  ];
  const perDayBase = fixFloat(lines.reduce((sum, l) => sum + l.value, 0));
  const heat = hot ? w.heatMultiplier : 1;
  const perDay = fixFloat(perDayBase * heat);
  const storedDays = Math.max(0, Math.min(days, w.storedDaysCap));
  const remainingDays = Math.max(0, days - storedDays);
  return {
    lines,
    perDayBase,
    heat,
    perDay,
    storedDays,
    remainingDays,
    storedLitresRaw: fixFloat(perDay * storedDays),
    remainingLitres: fixFloat(perDay * remainingDays),
  };
}

function foodNeeds(
  people: PersonCtx[],
  params: Params,
  days: number,
  cookingAvailable: boolean,
  availableKeys: ReadonlySet<FoodShareKey>,
): FoodNeeds {
  const lines: NeedLine[] = [];
  let vegetarianKcal = 0;
  for (const pc of people) {
    if (pc.infant) continue;
    const name = pc.person.nickname || AGE_GROUP_LABEL[pc.group];
    const base = { name, personId: pc.person.id };
    lines.push({
      ...base,
      label: pc.person.sex === "unspecified" ? `${name} (kadın/erkek ortalaması)` : name,
      value: pc.kcalBase,
      param: "food.kcalTable",
    });
    if (pc.kcalBreastfeeding > 0) {
      lines.push({ ...base, label: "emzirme ek", value: pc.kcalBreastfeeding, param: pc.kcalBreastfeedingParam });
    }
    if (pc.kcalPregnancy > 0) {
      lines.push({ ...base, label: "hamilelik ek", value: pc.kcalPregnancy, param: pc.kcalPregnancyParam });
    }
    if (pc.vegetarian) vegetarianKcal += pc.kcalBase + pc.kcalBreastfeeding + pc.kcalPregnancy;
  }
  const basePerDay = fixFloat(lines.reduce((sum, l) => sum + l.value, 0));
  const stress = params.food.stressMultiplier;
  const perDay = fixFloat(basePerDay * stress);
  const total = roundKcal(perDay * days);
  const vegetarianFraction = basePerDay > 0 ? fixFloat(vegetarianKcal / basePerDay) : 0;
  const shares = computeFoodShares({ days, cookingAvailable, vegetarianFraction, availableKeys, params });
  return {
    lines,
    basePerDay,
    stress,
    perDay,
    total,
    vegetarianFraction,
    shareSet: shares.setKey,
    baseShares: shares.base,
    shares: shares.shares,
    adjustments: shares.adjustments,
  };
}

function deviceNeeds(input: EngineInput, adults: number): { devices: DeviceNeed[]; isDefault: boolean } {
  if (input.devices.length > 0) {
    return {
      devices: input.devices.map((d) => ({
        name: d.name,
        batteryType: d.batteryType,
        batteryCount: d.batteryCount,
        runtimeHours: d.runtimeHours,
        dailyUseHours: d.dailyUseHours,
        count: 1,
      })),
      isDefault: false,
    };
  }
  const devices = input.params.energy.defaultDevices
    .map((d) => ({
      name: d.name,
      batteryType: d.batteryType as BatteryType,
      batteryCount: d.batteryCount,
      runtimeHours: d.runtimeHours,
      dailyUseHours: d.dailyUseHours,
      count: d.per === "adult" ? adults : d.per,
    }))
    .filter((d) => d.count > 0);
  return { devices, isDefault: true };
}

export function buildContext(input: EngineInput): EngineContext {
  const { household, plan, params, today } = input;
  const days = Math.max(0, plan.days);
  const evacuation = plan.evacuation;
  const planEnd = addDays(today, days);
  const seasons = seasonsForPlan(today, days, plan.seasonMode, {
    seasonWinterStart: household.seasonWinterStart || DEFAULT_SEASON.seasonWinterStart,
    seasonSummerStart: household.seasonSummerStart || DEFAULT_SEASON.seasonSummerStart,
  });

  // Kesintiler (SPEC §5.2): hidrofor varsa elektrik kesintisi suyu da keser.
  const outages = new Set<Outage>(plan.outages);
  const derivedOutages: Outage[] = [];
  if (outages.has("power") && household.hasBoosterPump && !outages.has("water")) {
    outages.add("water");
    derivedOutages.push("water");
  }
  const effectiveOutages = OUTAGE_ORDER.filter((o) => outages.has(o));
  const powerOutage = outages.has("power");
  const waterOutage = outages.has("water");
  const gasOutage = outages.has("gas");
  const commsOutage = outages.has("comms");

  const heatingLoss =
    (powerOutage && (household.heating === "combi" || household.heating === "central" || household.heating === "electric")) ||
    (gasOutage && (household.heating === "combi" || household.heating === "central"));
  const risks = plan.risks && !evacuation ? new Map(plan.risks.map((r) => [r.key, r.level])) : null;
  const waterNeedDays = risks ? waterDays(plan.risks!, days, household, effectiveOutages) : days;
  const primaryCookingWorks = household.cooking === "gas" ? !gasOutage : !powerOutage;
  const cookingAvailable = !evacuation && (plan.campStove || primaryCookingWorks);
  const gasIndoors =
    household.cooking === "gas" ||
    (plan.campStove && !evacuation) ||
    household.heating === "combi" ||
    household.heating === "stove";

  const people = input.people.map((p) => personContext(p, input.people, today, params));
  const adults = people.filter((p) => p.adult).length;

  const seen = new Set<string>();
  const catalog = input.catalog.filter((item) => {
    if (!inPlanScope(item, evacuation) || seen.has(item.slug)) return false;
    seen.add(item.slug);
    return true;
  });
  const availableRuleKeys = new Set(catalog.map((i) => i.ruleKey).filter((k): k is string => !!k));
  const availableShareKeys = new Set(FOOD_SHARE_KEYS.filter((k) => availableRuleKeys.has(FOOD_SHARE_RULE_KEY[k])));
  const { devices, isDefault } = deviceNeeds(input, adults);

  return {
    input,
    params,
    today,
    household,
    plan,
    days,
    waterDays: waterNeedDays,
    risks,
    evacuation,
    planEnd,
    seasons,
    winter: seasons.includes("winter"),
    summer: seasons.includes("summer"),
    effectiveOutages,
    derivedOutages,
    powerOutage,
    waterOutage,
    gasOutage,
    commsOutage,
    heatingLoss,
    primaryCookingWorks,
    cookingAvailable,
    gasIndoors,
    people,
    pets: input.pets,
    persons: people.length,
    adults,
    personsOver2: people.filter((p) => !p.infant).length,
    diaperUsers: people.filter((p) => p.person.usesDiapers),
    overridden: new Set(input.overriddenParams ?? []),
    catalog,
    catalogAll: input.catalog,
    catalogBySlug: new Map(catalog.map((i) => [i.slug, i])),
    availableRuleKeys,
    preferredPacks: input.preferredPacks ?? {},
    // Yaz dönemi ya da yüksek sıcak riski: ikisi birden olsa da çarpan bir kez uygulanır
    water: waterNeeds(input, seasons.includes("summer") || risks?.get("sicak") === "high", waterNeedDays),
    food: foodNeeds(people, params, days, cookingAvailable, availableShareKeys),
    devices,
    devicesAreDefault: isDefault,
    stoveValve: resolveStoveValve(household.stoveValveType, input.catalog),
  };
}
