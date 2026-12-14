/**
 * Katalog tohumu (data/seed/catalog.tr.yaml) okuyucu. Yalnızca sunucu/betik/test tarafında kullanılır.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import YAML from "yaml";
import type { CatalogItemInput, Priority } from "@/lib/engine/types";

export interface CatalogSeedItem {
  slug: string;
  name: string;
  category: string;
  unit: string;
  default_priority: Priority;
  preferred_source?: string | null;
  date_type_default?: "STT" | "TETT" | "SKT" | "none";
  sensitivities?: string[];
  max_storage_c?: number | null;
  check?: { kind: CheckKind; interval_days: number } | null;
  rule_key?: string | null;
  scope?: "home" | "bag" | "both";
  pack?: { size: number; unit: string } | null;
  kcal_per_pack?: number | null;
  default_quantity?: number | null;
  storage_hint?: { text?: string; summer?: string; winter?: string } | null;
  valve_type?: string | null;
  note?: string | null;
}

export type CheckKind = "recharge" | "battery_test" | "pressure" | "sensor_test" | "kit_review" | "freeze_test";

export interface LocationSeedItem {
  name: string;
  heated: boolean;
  winter_min_c: number | null;
  summer_max_c: number | null;
  sunlight: boolean;
  humidity: "normal" | "humid";
  floor_level_open: boolean;
  child_lock: boolean;
  is_high: boolean;
  /** Balkonda: evde balkon yoksa karşılamada seçili gelmez */
  balcony?: boolean;
}

// Yollar statik olsun: derleyici yalnızca bu iki dosyayı sunucu paketine ekler (değişken yol tüm projeyi izletir).
function readSeed(name: "catalog.tr.yaml" | "locations.tr.yaml"): string {
  return name === "catalog.tr.yaml"
    ? readFileSync(path.join(process.cwd(), "data", "seed", "catalog.tr.yaml"), "utf8")
    : readFileSync(path.join(process.cwd(), "data", "seed", "locations.tr.yaml"), "utf8");
}

export function loadCatalogSeed(): CatalogSeedItem[] {
  const items = YAML.parse(readSeed("catalog.tr.yaml")) as CatalogSeedItem[];
  const seen = new Set<string>();
  for (const item of items) {
    if (seen.has(item.slug)) throw new Error(`Katalogda tekrarlanan slug: ${item.slug}`);
    seen.add(item.slug);
  }
  return items;
}

export function loadLocationTemplates(): LocationSeedItem[] {
  return YAML.parse(readSeed("locations.tr.yaml")) as LocationSeedItem[];
}

/** YAML satırı → motorun beklediği katalog girdisi */
export function toCatalogInput(item: CatalogSeedItem): CatalogItemInput {
  return {
    slug: item.slug,
    name: item.name,
    category: item.category,
    unit: item.unit,
    defaultPriority: item.default_priority,
    ruleKey: item.rule_key ?? null,
    scope: item.scope ?? "home",
    packSize: item.pack?.size ?? null,
    packUnit: item.pack?.unit ?? null,
    kcalPerPack: item.kcal_per_pack ?? null,
    defaultQuantity: item.default_quantity ?? null,
    dateTypeDefault: item.date_type_default ?? "none",
    sensitivities: item.sensitivities ?? [],
    maxStorageC: item.max_storage_c ?? null,
    valveType: item.valve_type ?? null,
    note: item.note ?? null,
  };
}

/** YAML satırı → catalog_item tablosu satırı (household_id = null: genel katalog) */
export function toCatalogRow(item: CatalogSeedItem, sort: number) {
  return {
    slug: item.slug,
    name: item.name,
    category: item.category,
    unit: item.unit,
    defaultPriority: item.default_priority,
    preferredSource: item.preferred_source ?? null,
    dateTypeDefault: item.date_type_default ?? "none",
    checkKind: item.check?.kind ?? null,
    checkIntervalDays: item.check?.interval_days ?? null,
    sensitivities: item.sensitivities ?? [],
    maxStorageC: item.max_storage_c ?? null,
    valveType: item.valve_type ?? null,
    ruleKey: item.rule_key ?? null,
    scope: item.scope ?? "home",
    packSize: item.pack?.size ?? null,
    packUnit: item.pack?.unit ?? null,
    kcalPerPack: item.kcal_per_pack ?? null,
    defaultQuantity: item.default_quantity ?? null,
    storageHint: item.storage_hint ?? null,
    note: item.note ?? null,
    householdId: null,
    sort,
  } as const;
}
