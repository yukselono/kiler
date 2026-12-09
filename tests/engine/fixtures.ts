/**
 * Örnek hane (SPEC §6.7): Yetişkin A (erkek, 40), Yetişkin B (kadın, 35, emziriyor), Bebek (6 ay, anne sütü, bez).
 * Plan: 14 gün; elektrik + su kesintisi; kış; gazlı kamp ocağı. `today` kış ortasında: 2026-12-01.
 */
import { loadCatalogSeed, toCatalogInput } from "@/lib/catalog/seed";
import { DEFAULT_PARAMS, mergeParams, overriddenParamPaths, type ParamsOverride } from "@/lib/engine/params";
import type {
  CatalogItemInput,
  EngineInput,
  EngineResult,
  HouseholdInput,
  PersonInput,
  PlanInput,
  Target,
} from "@/lib/engine/types";

export const TODAY = "2026-12-01";

export const CATALOG: CatalogItemInput[] = loadCatalogSeed().map(toCatalogInput);

export const HOUSEHOLD: HouseholdInput = {
  floor: "mid",
  hasBoosterPump: false,
  heating: "combi",
  cooking: "electric",
  balcony: "closed",
  hasCar: true,
  seasonWinterStart: "10-15",
  seasonSummerStart: "05-15",
};

export const ADULT_A: PersonInput = {
  id: "p-a",
  nickname: "Yetişkin A",
  birthDate: "1986-12-01",
  sex: "male",
};

export const ADULT_B: PersonInput = {
  id: "p-b",
  nickname: "Yetişkin B",
  birthDate: "1991-12-01",
  sex: "female",
  breastfeedingForPersonId: "p-baby",
};

export const BABY: PersonInput = {
  id: "p-baby",
  nickname: "Bebek",
  birthDate: "2026-06-01",
  sex: "female",
  infantFeeding: "breast",
  usesDiapers: true,
};

export const PEOPLE: PersonInput[] = [ADULT_A, ADULT_B, BABY];

export const PLAN: PlanInput = {
  days: 14,
  outages: ["power", "water"],
  evacuation: false,
  seasonMode: "auto",
  campStove: true,
};

export interface FixtureOptions {
  today?: string;
  plan?: Partial<PlanInput>;
  household?: Partial<HouseholdInput>;
  people?: PersonInput[];
  params?: ParamsOverride;
  catalog?: CatalogItemInput[];
  devices?: EngineInput["devices"];
  pets?: EngineInput["pets"];
  preferredPacks?: EngineInput["preferredPacks"];
}

export function fixtureInput(opts: FixtureOptions = {}): EngineInput {
  return {
    household: { ...HOUSEHOLD, ...opts.household },
    people: opts.people ?? PEOPLE,
    pets: opts.pets ?? [],
    devices: opts.devices ?? [],
    plan: { ...PLAN, ...opts.plan },
    params: opts.params ? mergeParams(opts.params) : structuredClone(DEFAULT_PARAMS),
    overriddenParams: overriddenParamPaths(opts.params),
    today: opts.today ?? TODAY,
    catalog: opts.catalog ?? CATALOG,
    preferredPacks: opts.preferredPacks,
  };
}

export function bySlug(result: EngineResult | Target[]): Record<string, Target> {
  const targets = Array.isArray(result) ? result : result.targets;
  return Object.fromEntries(targets.map((t) => [t.slug, t]));
}

/** Hedefi döner; yoksa testi anlamlı bir mesajla düşürür. */
export function target(result: EngineResult | Target[], slug: string): Target {
  const t = bySlug(result)[slug];
  if (!t) throw new Error(`Hedef yok: ${slug}`);
  return t;
}
