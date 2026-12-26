/**
 * Birim dönüşümleri: L↔ml, kg↔g, Wh↔mAh (Wh = mAh × nominal gerilim / 1000).
 * Sayım birimleri (adet, paket, kutu…) ölçü birimine ancak paket boyutuyla çevrilir (bkz. gap.ts, pack.ts).
 */
import { fixFloat } from "./round";

type Dimension = "volume" | "mass" | "energy" | "charge" | "kcal";

const MEASURES: Record<string, { dim: Dimension; factor: number }> = {
  L: { dim: "volume", factor: 1 },
  ml: { dim: "volume", factor: 0.001 },
  kg: { dim: "mass", factor: 1 },
  g: { dim: "mass", factor: 0.001 },
  Wh: { dim: "energy", factor: 1 },
  mAh: { dim: "charge", factor: 1 },
  kcal: { dim: "kcal", factor: 1 },
};

const ALIASES: Record<string, string> = {
  l: "L",
  lt: "L",
  litre: "L",
  liter: "L",
  ltr: "L",
  ml: "ml",
  mililitre: "ml",
  kg: "kg",
  kilo: "kg",
  kilogram: "kg",
  g: "g",
  gr: "g",
  gram: "g",
  grm: "g",
  wh: "Wh",
  mah: "mAh",
  kcal: "kcal",
  kalori: "kcal",
};

/** Paket boyutuyla ölçüye çevrilebilen sayım birimleri */
export const COUNT_UNITS: ReadonlySet<string> = new Set([
  "adet",
  "paket",
  "kutu",
  "şişe",
  "koli",
  "rulo",
  "kavanoz",
  "poşet",
  "set",
  "takım",
  "çift",
  "tüp",
  "kartuş",
  "tablet",
  "görev",
]);

/** "LT" → "L", "Gr" → "g", "mah" → "mAh", "Şişe" → "şişe"; bilinmeyen birim olduğu gibi (kırpılmış) döner. */
export function normalizeUnit(unit: string | null | undefined): string {
  const trimmed = (unit ?? "").trim();
  const lower = trimmed.toLocaleLowerCase("tr-TR");
  if (ALIASES[lower]) return ALIASES[lower];
  if (COUNT_UNITS.has(lower)) return lower;
  return trimmed;
}

export function isCountUnit(unit: string | null | undefined): boolean {
  return COUNT_UNITS.has(normalizeUnit(unit));
}

export function isMeasureUnit(unit: string | null | undefined): boolean {
  return normalizeUnit(unit) in MEASURES;
}

/**
 * Ölçü birimleri arasında çevirir; çevrilemezse null. Aynı birim (normalize edilmiş) her zaman çevrilir.
 * Wh ↔ mAh için `nominalVoltage` (V) kullanılır: Wh = mAh × V / 1000.
 */
export function convertUnit(quantity: number, from: string, to: string, nominalVoltage = 3.7): number | null {
  const f = normalizeUnit(from);
  const t = normalizeUnit(to);
  if (f === t) return quantity;
  const a = MEASURES[f];
  const b = MEASURES[t];
  if (!a || !b) return null;
  if (a.dim === b.dim) return fixFloat((quantity * a.factor) / b.factor);
  if (a.dim === "charge" && b.dim === "energy") return fixFloat((quantity * nominalVoltage) / 1000 / b.factor);
  if (a.dim === "energy" && b.dim === "charge") return fixFloat((quantity * a.factor * 1000) / nominalVoltage);
  return null;
}
