/**
 * Kesinti modu (çevrimdışı çalışan acil durum ekranı) ortak tipleri. Sunucuya bağlı değildir.
 */
import type { AutonomyNeeds } from "@/lib/engine/autonomy";
import type { Params } from "@/lib/engine/params";
import type { CatalogItemInput, Outage } from "@/lib/engine/types";
import type { FoodFacts } from "@/lib/inventory/food-pack";

export const OUTAGE_TYPES = ["elektrik", "su", "dogalgaz", "iletisim", "deprem"] as const;
export type OutageType = (typeof OUTAGE_TYPES)[number];

export const OUTAGE_TYPE_LABEL: Record<OutageType, string> = {
  elektrik: "Elektrik",
  su: "Su",
  dogalgaz: "Doğalgaz",
  iletisim: "İletişim",
  deprem: "Deprem / tahliye",
};

/** Kesinti türü → motorun kesintileri. Deprem: hepsi birden (evde kalınırsa). */
export function toEngineOutages(types: readonly OutageType[]): Outage[] {
  const out = new Set<Outage>();
  for (const t of types) {
    if (t === "elektrik") out.add("power");
    else if (t === "su") out.add("water");
    else if (t === "dogalgaz") out.add("gas");
    else if (t === "iletisim") out.add("comms");
    else for (const o of ["power", "water", "gas", "comms"] as const) out.add(o);
  }
  return (["power", "water", "gas", "comms"] as const).filter((o) => out.has(o));
}

export function isOutageType(x: unknown): x is OutageType {
  return typeof x === "string" && (OUTAGE_TYPES as readonly string[]).includes(x);
}

/** Kişi başı günlük pay (su ve kalori). */
export interface RationLine {
  personId: string;
  nickname: string;
  /** "yetişkin", "çocuk", "bebek"… */
  group: string;
  /** İçme + yemek suyu, L/gün (sıcak hava çarpanı dahil) */
  waterL: number;
  /** Kalori, kcal/gün (stres/soğuk payı dahil); 0–24 ay bebeklerde 0 */
  kcal: number;
  note?: string;
}

export interface PetRation {
  name: string;
  waterL: number;
  foodG: number;
}

/**
 * Sunucuda hazırlanıp cihaza (IndexedDB) yazılan kesinti kiti: hanenin günlük ihtiyaçları, kişi başı pay,
 * çevrimdışı katalogda olmayan motor alanları (kural anahtarı, paket kalorisi). Lotlar ve konumlar ayrıca
 * senkron deposundan (tur modu ile aynı) okunur.
 */
export interface OutageKit {
  version: 1;
  householdId: string;
  /** ISO zaman: cihazdaki kopyadan yeniyse onun yerine geçer */
  generatedAt: string;
  /** Hazırlandığı gün (YYYY-MM-DD) */
  today: string;
  needs: AutonomyNeeds;
  params: Params;
  rations: RationLine[];
  pets: PetRation[];
  /** catalogItemId → motor girdisi (yalnızca su, gıda, kartuş, powerbank ve pil kalemleri) */
  items: Record<string, CatalogItemInput>;
  /** productId → paket kalorisi (stoktaki ürünler) */
  productKcal: Record<string, number>;
  /** Gıdaların saklanan paket bilgisi (`foodKey` → bilgi); cihazdaki eski kitte yoktur */
  foodFacts?: FoodFacts;
  /** Ana ev planı (kamp ocağı var mı; plana bağlantı) */
  homePlan: { id: string; name: string; days: number; campStove: boolean } | null;
}

/** Cihazdaki kesinti oturumu (Dexie `outage`). */
export interface OutageSession {
  id: "current";
  householdId: string;
  types: OutageType[];
  startedAt: string;
  endedAt: string | null;
  /** İşaretlenen kontrol listesi maddeleri */
  done: string[];
}
