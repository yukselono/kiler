/** Gerekçe metinleri için Türkçe sayı biçimi (69300 → "69.300", 10.5 → "10,5", 0.96 → "0,96"). */
import { formatNumber } from "@/lib/i18n/tr";
import { fixFloat } from "./round";

export function fmt(n: number, maxFractionDigits = 2): string {
  return formatNumber(fixFloat(n), maxFractionDigits);
}

/** Pay → yüzde: 0.35 → "%35", 0.4375 → "%43,75" */
export function pct(share: number, maxFractionDigits = 2): string {
  return `%${fmt(share * 100, maxFractionDigits)}`;
}

export function capitalizeTr(s: string): string {
  return s ? s.charAt(0).toLocaleUpperCase("tr-TR") + s.slice(1) : s;
}
