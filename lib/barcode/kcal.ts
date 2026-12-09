/**
 * Open Food Facts besin değerlerinden paket kalorisi (saf; SPEC §5.3: kalori hedefi paket sayısına çevrilir).
 *   kcal/paket = energy-kcal_100g × paket (g ya da ml) / 100
 * Yedekler: kJ ÷ 4,184; porsiyon kalorisi × paket / porsiyon miktarı. Paket ölçüsü g/kg/ml/L değilse null.
 */

/** kJ → kcal */
export const KJ_PER_KCAL = 4.184;
/** 100 g'da en çok ~900 kcal olabilir (saf yağ); üstü hatalı veri sayılır */
const MAX_KCAL_PER_100 = 950;
/** Paket başına üst sınır (25 kg pirinç ≈ 90.000 kcal) */
const MAX_KCAL_PER_PACK = 200_000;

function num(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string" && v.trim()) {
    const n = Number(v.trim().replace(",", "."));
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** Paket boyutunu gram ya da mililitreye çevirir (besin değerleri 100 g / 100 ml başınadır). */
export function packAmountGramsOrMl(packSize: number | null | undefined, packUnit: string | null | undefined): number | null {
  if (!packSize || !(packSize > 0) || !packUnit) return null;
  switch (packUnit) {
    case "g":
    case "ml":
      return packSize;
    case "kg":
    case "L":
      return packSize * 1000;
    default:
      return null;
  }
}

/** 100 g (ml) başına kcal: energy-kcal_100g → (veri 100 g başınaysa) energy-kcal → kJ alanlarından. */
export function kcalPer100(nutriments: Record<string, unknown>, nutritionDataPer?: unknown): number | null {
  const direct = num(nutriments["energy-kcal_100g"]);
  if (direct !== null && direct > 0) return direct;
  if (nutritionDataPer === "100g") {
    const v = num(nutriments["energy-kcal"]);
    if (v !== null && v > 0) return v;
  }
  const kj = num(nutriments["energy-kj_100g"]) ?? num(nutriments["energy_100g"]);
  if (kj !== null && kj > 0) return kj / KJ_PER_KCAL;
  return null;
}

export interface OffNutritionInput {
  nutriments?: unknown;
  nutritionDataPer?: unknown;
  /** Porsiyon miktarı (g ya da ml; OFF `serving_quantity`) */
  servingQuantity?: unknown;
  packSize: number | null | undefined;
  packUnit: string | null | undefined;
}

/** Paket kalorisi (tam sayı kcal) ya da hesaplanamıyorsa null. */
export function offKcalPerPack(input: OffNutritionInput): number | null {
  if (!input.nutriments || typeof input.nutriments !== "object") return null;
  const n = input.nutriments as Record<string, unknown>;
  const amount = packAmountGramsOrMl(input.packSize, input.packUnit);
  if (!amount) return null;

  let per100 = kcalPer100(n, input.nutritionDataPer);
  if (per100 === null) {
    const perServing = num(n["energy-kcal_serving"]);
    const serving = num(input.servingQuantity);
    if (perServing !== null && perServing > 0 && serving !== null && serving > 0) per100 = (perServing / serving) * 100;
  }
  if (per100 === null || !(per100 > 0) || per100 > MAX_KCAL_PER_100) return null;
  const kcal = Math.round((per100 * amount) / 100);
  if (!(kcal > 0) || kcal > MAX_KCAL_PER_PACK) return null;
  return kcal;
}
