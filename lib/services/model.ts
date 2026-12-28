/**
 * Veritabanı satırlarını öneri motorunun ve uyarı kurallarının saf girdilerine çevirir.
 * Bu dosya Next.js'e bağlı değildir: betikler (cron) ve testler de kullanır.
 */
import { and, asc, eq, inArray, isNull, or } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import {
  type CatalogItem,
  type CatalogPref,
  catalogItem,
  catalogPref,
  device,
  type Household,
  household,
  type Person,
  person,
  pet,
  type Plan,
  plan,
  type Product,
  product,
} from "@/lib/db/schema";
import { mergeParams, overriddenParamPaths, type Params } from "@/lib/engine/params";
import { productTitle } from "@/lib/inventory/title";
import { withoutHealthData } from "@/lib/person-fields";
import { type Place, resolveRisks } from "@/lib/risk/plan";
import type {
  CatalogItemInput,
  DeviceInput,
  EngineInput,
  HouseholdInput,
  Outage,
  PersonInput,
  PetInput,
  PlanInput,
  PreferredPack,
} from "@/lib/engine/types";

export interface CatalogEntry {
  item: CatalogItem;
  pref: CatalogPref | null;
  preferredProduct: Product | null;
  /** Hane tercihi uygulanmış öncelik */
  priority: CatalogItem["defaultPriority"];
  /** Hane tercihi uygulanmış mağaza */
  store: string;
}

export interface HouseholdModel {
  household: Household;
  people: Person[];
  pets: (typeof pet.$inferSelect)[];
  devices: (typeof device.$inferSelect)[];
  plans: Plan[];
  catalog: CatalogEntry[];
  bySlug: Map<string, CatalogEntry>;
  byId: Map<string, CatalogEntry>;
  params: Params;
  overriddenParams: string[];
}

/** Genel (haneden bağımsız) katalog kalemleri. Günlük iş bir çalıştırmada bir kez yükler (bkz. `loadCatalog`). */
export async function loadGlobalCatalog(db: Db): Promise<CatalogItem[]> {
  return db.select().from(catalogItem).where(isNull(catalogItem.householdId)).orderBy(asc(catalogItem.sort), asc(catalogItem.name));
}

/**
 * Hanenin görebildiği katalog: genel kalemler + haneye özel kalemler (+ hane tercihleri).
 * `globalItems` verilirse genel kalemler yeniden okunmaz; yalnızca haneye özel kalemler okunup `sort`'a göre
 * (kararlı) birleştirilir.
 */
export async function loadCatalog(db: Db, householdId: string, opts: { globalItems?: CatalogItem[] } = {}): Promise<CatalogEntry[]> {
  const itemsQuery = opts.globalItems
    ? db
        .select()
        .from(catalogItem)
        .where(eq(catalogItem.householdId, householdId))
        .orderBy(asc(catalogItem.sort), asc(catalogItem.name))
        .then((own) => [...opts.globalItems!, ...own].sort((a, b) => a.sort - b.sort))
    : db
        .select()
        .from(catalogItem)
        .where(or(isNull(catalogItem.householdId), eq(catalogItem.householdId, householdId)))
        .orderBy(asc(catalogItem.sort), asc(catalogItem.name));
  const [items, prefs] = await Promise.all([
    itemsQuery,
    db.select().from(catalogPref).where(eq(catalogPref.householdId, householdId)),
  ]);
  const prefByItem = new Map(prefs.map((p) => [p.catalogItemId, p]));
  const productIds = prefs.map((p) => p.preferredProductId).filter((x): x is string => !!x);
  const products = productIds.length ? await db.select().from(product).where(inArray(product.id, productIds)) : [];
  const productById = new Map(products.map((p) => [p.id, p]));
  return items.map((item) => {
    const pref = prefByItem.get(item.id) ?? null;
    return {
      item,
      pref,
      preferredProduct: pref?.preferredProductId ? (productById.get(pref.preferredProductId) ?? null) : null,
      priority: pref?.priority ?? item.defaultPriority,
      store: pref?.preferredSource ?? item.preferredSource ?? "Diğer",
    };
  });
}

export async function loadHouseholdModel(
  db: Db,
  householdId: string,
  opts: { globalItems?: CatalogItem[] } = {},
): Promise<HouseholdModel> {
  const [hh] = await db.select().from(household).where(eq(household.id, householdId));
  if (!hh) throw new Error(`Hane bulunamadı: ${householdId}`);
  const [people, pets, devices, plans, catalog] = await Promise.all([
    db.select().from(person).where(eq(person.householdId, householdId)).orderBy(asc(person.sort), asc(person.createdAt)),
    db.select().from(pet).where(eq(pet.householdId, householdId)).orderBy(asc(pet.createdAt)),
    db.select().from(device).where(eq(device.householdId, householdId)).orderBy(asc(device.createdAt)),
    db.select().from(plan).where(eq(plan.householdId, householdId)).orderBy(asc(plan.sort), asc(plan.createdAt)),
    loadCatalog(db, householdId, opts),
  ]);
  return {
    household: hh,
    // Sağlık bilgisi rızası yoksa (ör. rıza öncesinden kalan kayıtlar) sağlık alanları kullanılmaz.
    people: hh.healthConsentAt ? people : people.map(withoutHealthData),
    pets,
    devices,
    plans,
    catalog,
    bySlug: new Map(catalog.map((c) => [c.item.slug, c])),
    byId: new Map(catalog.map((c) => [c.item.id, c])),
    params: mergeParams(hh.params),
    overriddenParams: overriddenParamPaths(hh.params),
  };
}

export function toHouseholdInput(hh: Household): HouseholdInput {
  return {
    floor: hh.floor,
    hasBoosterPump: hh.hasBoosterPump,
    heating: hh.heating,
    cooking: hh.cooking,
    balcony: hh.balcony,
    hasCar: hh.hasCar,
    seasonWinterStart: hh.seasonWinterStart,
    seasonSummerStart: hh.seasonSummerStart,
    stoveValveType: hh.stoveValveType,
  };
}

export function toPersonInput(p: Person): PersonInput {
  return {
    id: p.id,
    nickname: p.nickname,
    birthDate: p.birthDate,
    sex: p.sex,
    activity: p.activity,
    pregnancyDue: p.pregnancyDue,
    breastfeedingForPersonId: p.breastfeedingForPersonId,
    infantFeeding: p.infantFeeding,
    formulaMlPerDay: p.formulaMlPerDay,
    usesDiapers: p.usesDiapers,
    dietFlags: p.dietFlags,
    hasRegularMeds: p.hasRegularMeds,
    complementaryFoodApproved: p.complementaryFoodApproved,
  };
}

export function toPetInput(p: HouseholdModel["pets"][number]): PetInput {
  return {
    id: p.id,
    name: p.name,
    species: p.species,
    weightKg: p.weightKg,
    foodGPerDay: p.foodGPerDay,
    waterLPerDay: p.waterLPerDay,
  };
}

export function toDeviceInput(d: HouseholdModel["devices"][number]): DeviceInput {
  return {
    id: d.id,
    name: d.name,
    batteryType: d.batteryType,
    batteryCount: d.batteryCount,
    runtimeHours: d.runtimeHours,
    dailyUseHours: d.dailyUseHours,
  };
}

export const placeOf = (h: Pick<Household, "country" | "city" | "district">): Place => ({ country: h.country, city: h.city, district: h.district });

export function toPlanInput(p: Pick<Plan, "id" | "name" | "days" | "outages" | "evacuation" | "seasonMode" | "campStove"> & Partial<Pick<Plan, "risks">>, place?: Place): PlanInput {
  return {
    id: p.id,
    name: p.name,
    days: p.days,
    outages: p.outages.filter((o): o is Outage => ["power", "water", "gas", "comms"].includes(o)),
    evacuation: p.evacuation,
    seasonMode: p.seasonMode,
    campStove: p.campStove,
    risks: p.risks && place && !p.evacuation ? resolveRisks(p.risks, place) : null,
  };
}

export function toCatalogItemInput(entry: CatalogEntry): CatalogItemInput {
  const { item } = entry;
  return {
    slug: item.slug,
    name: item.name,
    category: item.category,
    unit: item.unit,
    defaultPriority: entry.priority,
    ruleKey: item.ruleKey,
    scope: item.scope,
    packSize: item.packSize,
    packUnit: item.packUnit,
    kcalPerPack: item.kcalPerPack,
    defaultQuantity: item.defaultQuantity,
    dateTypeDefault: item.dateTypeDefault,
    sensitivities: item.sensitivities,
    maxStorageC: item.maxStorageC,
    valveType: item.valveType,
    preferredPriority: entry.pref?.priority ?? null,
    note: entry.pref?.note ?? item.note,
  };
}

export function preferredPacks(catalog: CatalogEntry[]): Record<string, PreferredPack> {
  const out: Record<string, PreferredPack> = {};
  for (const c of catalog) {
    const p = c.preferredProduct;
    if (p?.packSize && p.packUnit) {
      out[c.item.slug] = {
        size: p.packSize,
        unit: p.packUnit,
        name: productTitle(p),
        kcalPerPack: p.kcalPerPack,
      };
    }
  }
  return out;
}

/** Bir plan için motor girdisi. Haneye özel (kuralı olmayan) kalemler motora gitmez; onlar elle hedeflenir. */
export function buildEngineInput(model: HouseholdModel, p: Plan | PlanInput, today: string): EngineInput {
  const planInput = "householdId" in p ? toPlanInput(p as Plan, placeOf(model.household)) : (p as PlanInput);
  return {
    household: toHouseholdInput(model.household),
    people: model.people.map(toPersonInput),
    pets: model.pets.map(toPetInput),
    devices: model.devices.map(toDeviceInput),
    plan: planInput,
    params: model.params,
    overriddenParams: model.overriddenParams,
    today,
    catalog: model.catalog.filter((c) => c.item.ruleKey).map(toCatalogItemInput),
    preferredPacks: preferredPacks(model.catalog),
  };
}

export function activePlans(model: HouseholdModel): Plan[] {
  return model.plans.filter((p) => p.active);
}

/** Ana ev planı: tahliye olmayan ilk etkin plan. */
export function primaryPlan(model: HouseholdModel): Plan | null {
  return model.plans.find((p) => p.active && !p.evacuation) ?? model.plans.find((p) => !p.evacuation) ?? model.plans[0] ?? null;
}

export async function getPlan(db: Db, householdId: string, planId: string) {
  const [row] = await db
    .select()
    .from(plan)
    .where(and(eq(plan.id, planId), eq(plan.householdId, householdId)));
  return row ?? null;
}
