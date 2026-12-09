/**
 * Kamp ocağı ve gaz kartuşu valf tipleri (SPEC §6.4: "kartuş ve ocak valf tipi eşleşmeli").
 * Türkiye'de yaygın tipler; katalogda `valve_type`, ürünlerde `product.valve_type`, hanede `stove_valve_type`.
 * Saf modül: istemci bileşenleri de etiketleri buradan alır.
 */
import type { CatalogItemInput } from "./types";

export const VALVE_TYPES = ["msf1a", "delmeli", "vidali", "bayonet"] as const;
export type ValveType = (typeof VALVE_TYPES)[number];

export const valveTypeLabel: Record<ValveType, string> = {
  msf1a: "Bütan kartuş (MSF-1a)",
  delmeli: "Delmeli kartuş (190 g)",
  vidali: "Vidalı (EN 417 / Lindal)",
  bayonet: "Bayonet / valfli (CV)",
};

export const valveTypeHelp: Record<ValveType, string> = {
  msf1a: "Portatif (çantalı) kamp ocağının uzun, sprey kutusu biçimli kartuşu; genelde 220–227 g.",
  delmeli: "Ocağın iğnesiyle delinerek takılan kartuş (C206 tipi); takılınca bitene kadar çıkarılmaz.",
  vidali: "Vidalı valfli kartuş (230 g, 450 g); dağ ocakları ve gaz lambalarının çoğu.",
  bayonet: "Çevirerek takılan valfli kartuş (CV 300 / CV 470 tipi).",
};

export function isValveType(v: unknown): v is ValveType {
  return typeof v === "string" && (VALVE_TYPES as readonly string[]).includes(v);
}

/** Bilinen tipse etiketi, değilse metnin kendisi ("—" boşsa). */
export function valveLabel(v: string | null | undefined): string {
  if (!v) return "—";
  return isValveType(v) ? valveTypeLabel[v] : v;
}

/** Ocağa takılan tüketim kalemleri: stokta yalnızca ocağın valf tipine uyanlar sayılır. */
export const VALVE_CONSUMABLE_RULES: ReadonlySet<string> = new Set(["cooking.gas", "water.boil_gas"]);
export const STOVE_RULE = "cooking.stove";

export function isValveConsumable(item: Pick<CatalogItemInput, "ruleKey"> | undefined | null): boolean {
  return !!item?.ruleKey && VALVE_CONSUMABLE_RULES.has(item.ruleKey);
}

export interface StoveValve {
  /** Ocağın valf tipi; bilinmiyorsa null (eşleştirme yapılmaz) */
  type: string | null;
  /** household: hane ayarı · catalog: katalogdaki kamp ocağının varsayılanı */
  source: "household" | "catalog" | null;
}

/** Hanenin ayarı → katalogdaki kamp ocağının valf tipi → bilinmiyor. */
export function resolveStoveValve(
  householdValve: string | null | undefined,
  catalog: readonly Pick<CatalogItemInput, "ruleKey" | "valveType">[],
): StoveValve {
  if (householdValve) return { type: householdValve, source: "household" };
  const stove = catalog.find((i) => i.ruleKey === STOVE_RULE && i.valveType);
  return stove?.valveType ? { type: stove.valveType, source: "catalog" } : { type: null, source: null };
}

/** Lotun valf tipi: ürünün tipi → katalog kaleminin varsayılanı → bilinmiyor. */
export function lotValveType(lotValve: string | null | undefined, item: Pick<CatalogItemInput, "valveType"> | undefined | null): string | null {
  return lotValve || item?.valveType || null;
}

/** Kartuş ocağa uyuyor mu? Ocak ya da kartuşun tipi bilinmiyorsa uyduğu varsayılır. */
export function valveMatches(stove: string | null | undefined, cartridge: string | null | undefined): boolean {
  if (!stove || !cartridge) return true;
  return stove === cartridge;
}
