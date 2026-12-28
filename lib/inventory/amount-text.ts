/** Toplam miktarın yazılışı (saf ve küçük: tarayıcı paketine girer, hesap `amounts.ts`te). */
import { convertUnit, normalizeUnit } from "@/lib/engine/units";
import { formatNumber } from "@/lib/i18n/tr";

export interface Amount {
  value: number;
  unit: string;
  /** Ambalajda yazmıyor, tahmin */
  approx: boolean;
}

/** Büyük birim: 1.500 g → 1,5 kg, 750 ml → 750 ml, 0,5 L → 500 ml */
function readable(value: number, unit: string): [number, string] {
  for (const [small, big] of [["g", "kg"], ["ml", "L"]] as const) {
    const n = convertUnit(value, unit, small);
    if (n !== null) return n >= 1000 ? [n / 1000, big] : [n, small];
  }
  return [value, unit];
}

/** "≈ 1,5 kg", "54 L", "5.330 kcal"; sayı ile birim satır sonunda ayrılmaz */
export function amountText(a: Amount): string {
  const [n, unit] = readable(a.value, normalizeUnit(a.unit));
  const text = unit === "kcal" && n >= 1000 ? formatNumber(Math.round(n / 10) * 10, 0) : formatNumber(n, n >= 100 || unit === "g" || unit === "ml" ? 0 : n >= 10 ? 1 : 2);
  return `${a.approx ? "≈\u00a0" : ""}${text}\u00a0${unit}`;
}
