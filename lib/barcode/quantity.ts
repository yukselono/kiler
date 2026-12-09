/**
 * Open Food Facts `quantity` alanını paket boyutuna çevirir (saf):
 *   "500 g" → 500 g · "1,5 L" → 1,5 L · "33 cl" → 330 ml · "6 x 1 L" → 6 L (6 × 1 L)
 *   "4x125g" → 500 g · "1.000 g" → 1000 g · "20.000 mAh" → 20000 mAh · "32 rulo" → 32 rulo
 * Metin okunamazsa `product_quantity` + `product_quantity_unit` alanlarına düşer.
 * Birimler uygulamanın kanonik birimleridir (lib/engine/units.ts): g, kg, ml, L, adet, mAh…
 */
import { normalizeTr } from "@/lib/dates";

export interface PackQuantity {
  /** Toplam paket boyutu (çoklu pakette adet × tek boyut) */
  packSize: number;
  packUnit: string;
  /** "6 x 1 L" gibi çoklu pakette adet ve tek boyut */
  count?: number;
  each?: number;
}

interface UnitDef {
  unit: string;
  factor: number;
  /** "1.500" gibi yazımda nokta/virgül ondalık mı (L, kg) yoksa binlik ayırıcı mı (g, ml, mAh…) */
  decimalUnit?: boolean;
}

const g: UnitDef = { unit: "g", factor: 1 };
const kg: UnitDef = { unit: "kg", factor: 1, decimalUnit: true };
const ml: UnitDef = { unit: "ml", factor: 1 };
const L: UnitDef = { unit: "L", factor: 1, decimalUnit: true };
const piece: UnitDef = { unit: "adet", factor: 1 };

/** normalizeTr uygulanmış birim yazımları → kanonik birim */
const UNITS: Record<string, UnitDef> = {
  g,
  gr: g,
  grs: g,
  gm: g,
  gram: g,
  grams: g,
  gramm: g,
  gramme: g,
  grammes: g,
  mg: { unit: "g", factor: 0.001 },
  kg,
  kgs: kg,
  kilo: kg,
  kilogram: kg,
  kilograms: kg,
  ml,
  mls: ml,
  mililitre: ml,
  millilitre: ml,
  milliliter: ml,
  milliliters: ml,
  cl: { unit: "ml", factor: 10 },
  dl: { unit: "ml", factor: 100 },
  l: L,
  lt: L,
  ltr: L,
  lit: L,
  litre: L,
  litres: L,
  liter: L,
  liters: L,
  litro: L,
  oz: { unit: "g", factor: 28.3495, decimalUnit: true },
  floz: { unit: "ml", factor: 29.5735, decimalUnit: true },
  lb: { unit: "g", factor: 453.592, decimalUnit: true },
  lbs: { unit: "g", factor: 453.592, decimalUnit: true },
  adet: piece,
  ad: piece,
  pcs: piece,
  pc: piece,
  piece: piece,
  pieces: piece,
  stk: piece,
  stuck: piece,
  units: piece,
  unit: piece,
  kapsul: piece,
  capsule: piece,
  capsules: piece,
  yaprak: piece,
  sheets: piece,
  tablet: { unit: "tablet", factor: 1 },
  tablets: { unit: "tablet", factor: 1 },
  tb: { unit: "tablet", factor: 1 },
  rulo: { unit: "rulo", factor: 1 },
  roll: { unit: "rulo", factor: 1 },
  rolls: { unit: "rulo", factor: 1 },
  paket: { unit: "paket", factor: 1 },
  pack: { unit: "paket", factor: 1 },
  packs: { unit: "paket", factor: 1 },
  kutu: { unit: "kutu", factor: 1 },
  box: { unit: "kutu", factor: 1 },
  sise: { unit: "şişe", factor: 1 },
  mah: { unit: "mAh", factor: 1 },
  wh: { unit: "Wh", factor: 1, decimalUnit: true },
};

function lookupUnit(raw: string): UnitDef | null {
  const key = normalizeTr(raw).replace(/[.\s]/g, "");
  return UNITS[key] ?? null;
}

/**
 * Sayı okuma: "1,5" ve "1.5" ondalık; "1.234,5" / "1,234.5" karışık yazım; "1.000" gibi tam üç haneli
 * grup, birim ondalık birim değilse (g, ml, mAh…) binlik ayırıcı sayılır.
 */
export function parseOffNumber(raw: string, unit: UnitDef | null = null): number | null {
  const s = raw.trim();
  if (!/^\d+(?:[.,]\d+)*$/.test(s)) return null;
  const lastDot = s.lastIndexOf(".");
  const lastComma = s.lastIndexOf(",");
  let normalized: string;
  if (lastDot >= 0 && lastComma >= 0) {
    const decimalSep = lastDot > lastComma ? "." : ",";
    const thousandSep = decimalSep === "." ? "," : ".";
    normalized = s.split(thousandSep).join("").replace(decimalSep, ".");
  } else if (lastDot >= 0 || lastComma >= 0) {
    const sep = lastDot >= 0 ? "." : ",";
    const groups = s.split(sep);
    const thousands = groups.length > 1 && groups.slice(1).every((x) => x.length === 3) && groups[0].length <= 3 && !unit?.decimalUnit;
    if (thousands) normalized = groups.join("");
    else if (groups.length === 2) normalized = `${groups[0]}.${groups[1]}`;
    else return null;
  } else {
    normalized = s;
  }
  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
}

function round(n: number): number {
  return Math.round(n * 1000) / 1000;
}

const NUM = String.raw`(\d+(?:[.,]\d+)*)`;
const UNIT = String.raw`(fl\.?\s?oz|[a-zA-ZçğıöşüÇĞİÖŞÜ]+\.?)`;
const MULTI_COUNT_FIRST = new RegExp(String.raw`(\d{1,3})\s*[x×*]\s*${NUM}\s*${UNIT}`, "gu");
const MULTI_COUNT_LAST = new RegExp(String.raw`${NUM}\s*${UNIT}\s*[x×*]\s*(\d{1,3})(?!\d)`, "gu");
const SINGLE = new RegExp(String.raw`${NUM}\s*${UNIT}`, "gu");

function clean(text: string): string {
  return text
    .replace(/℮/g, " ")
    .replace(/(\d)\s*e\b/g, "$1") // "500 g e" ve "500e" gibi tahmini işaret
    .replace(/\s+/g, " ")
    .trim();
}

function make(count: number | null, eachRaw: string, unitRaw: string): PackQuantity | null {
  const unit = lookupUnit(unitRaw);
  if (!unit) return null;
  const each = parseOffNumber(eachRaw, unit);
  if (each == null || each <= 0) return null;
  const eachSize = round(each * unit.factor);
  if (count != null && count > 1) {
    return { packSize: round(count * eachSize), packUnit: unit.unit, count, each: eachSize };
  }
  return { packSize: eachSize, packUnit: unit.unit };
}

/** Serbest metinden paket boyutu; okunamazsa null. */
export function parseQuantityText(text: string | null | undefined): PackQuantity | null {
  if (!text) return null;
  const s = clean(String(text));
  if (!s) return null;
  for (const m of s.matchAll(MULTI_COUNT_FIRST)) {
    const r = make(Number(m[1]), m[2], m[3]);
    if (r) return r;
  }
  for (const m of s.matchAll(MULTI_COUNT_LAST)) {
    const r = make(Number(m[3]), m[1], m[2]);
    if (r) return r;
  }
  for (const m of s.matchAll(SINGLE)) {
    const r = make(null, m[1], m[2]);
    if (r) return r;
  }
  return null;
}

/**
 * Open Food Facts ürününden paket boyutu: önce `quantity` metni, sonra sayısal
 * `product_quantity` + `product_quantity_unit`.
 */
export function parseOffQuantity(
  quantity: string | null | undefined,
  productQuantity?: number | string | null,
  productQuantityUnit?: string | null,
): PackQuantity | null {
  const fromText = parseQuantityText(quantity);
  if (fromText) return fromText;
  if (productQuantity == null || !productQuantityUnit) return null;
  const unit = lookupUnit(productQuantityUnit);
  const n = typeof productQuantity === "number" ? productQuantity : parseOffNumber(String(productQuantity), unit);
  if (!unit || n == null || !Number.isFinite(n) || n <= 0) return null;
  return { packSize: round(n * unit.factor), packUnit: unit.unit };
}
