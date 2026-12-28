/**
 * Fişteki kısa adın marketteki tam ürüne çevrilmesi (SPEC §5.15): marketler, aday ürünler ve adayın satıra uygulanması.
 * Saf ve istemci/sunucu ortak; aramayı lib/ai/lookup.ts yapar.
 */
import { normalizeTr } from "@/lib/dates";
import { convertUnit, isCountUnit } from "@/lib/engine/units";
import { formatNumber } from "@/lib/i18n/tr";
import { productTitle } from "@/lib/inventory/title";
import type { ReceiptLine } from "./lines";

/** Ürün sayfaları web aramasında çıkan marketler. Listede olmayan (BİM, yerel market) bütün internette aranır. */
export const MARKETS = [
  { id: "migros", name: "Migros", match: /migros/, domains: ["migros.com.tr"] },
  { id: "carrefoursa", name: "CarrefourSA", match: /carrefour/, domains: ["carrefoursa.com"] },
  { id: "a101", name: "A101", match: /\ba ?101\b/, domains: ["a101.com.tr"] },
  { id: "sok", name: "ŞOK", match: /\bsok\b/, domains: ["sokmarket.com.tr"] },
  { id: "macrocenter", name: "Macrocenter", match: /macro ?center/, domains: ["macrocenter.com.tr"] },
  { id: "getir", name: "Getir", match: /getir/, domains: ["getir.com"] },
  { id: "trendyol", name: "Trendyol", match: /trendyol/, domains: ["trendyol.com"] },
  { id: "hepsiburada", name: "Hepsiburada", match: /hepsiburada/, domains: ["hepsiburada.com"] },
  { id: "amazon", name: "Amazon", match: /amazon/, domains: ["amazon.com.tr"] },
] as const;
export const ANY_MARKET = "hepsi";
export type MarketId = (typeof MARKETS)[number]["id"] | typeof ANY_MARKET;
export const MARKET_IDS = [ANY_MARKET, ...MARKETS.map((m) => m.id)] as [MarketId, ...MarketId[]];

/** Fişteki mağaza adından market; "5M MİGROS TİCARET A.Ş." → migros */
export function detectMarket(store: string | null): MarketId {
  const n = normalizeTr(store ?? "");
  return MARKETS.find((m) => m.match.test(n))?.id ?? ANY_MARKET;
}

/** Tek aramada sorulan en çok farklı ürün */
export const LOOKUP_MAX_LINES = 24;

export const LOOKUP_KINDS = ["kutu", "şişe", "paket"] as const;
export const LOOKUP_SIZE_UNITS = ["g", "kg", "ml", "L", "adet"] as const;

/** Marketin sitesinde bulunan ürün */
export interface LookupCandidate {
  name: string;
  brand: string | null;
  /** Satılan bir paketteki, ayrı saklanan kapalı kap sayısı: 6 × 75 g ton balığında 6 */
  units: number;
  kind: (typeof LOOKUP_KINDS)[number];
  /** Bir kabın net miktarı */
  size: number;
  sizeUnit: (typeof LOOKUP_SIZE_UNITS)[number];
  kcalPer100: number | null;
  /** Sitede yazan fiyat (TL) */
  price: number | null;
  url: string;
}

export interface LookupResult {
  /** En uygun aday başta; boş: bulunamadı */
  candidates: LookupCandidate[];
  /** false: birden çok çeşit uyuyor, kullanıcı seçmeli */
  sure: boolean;
}

export interface LookupQuestion {
  text: string;
  name: string | null;
  brand: string | null;
  /** Bir paketin fişteki fiyatı */
  unitPrice: number | null;
  /** Fişte yazan paket boyutu ("393 g") */
  size: string | null;
}

type Line = Pick<ReceiptLine, "text" | "name" | "brand" | "count" | "packSize" | "packUnit" | "totalPrice" | "category">;

export function lookupQuestion(l: Line): LookupQuestion {
  return {
    text: l.text,
    name: l.name,
    brand: l.brand,
    unitPrice: l.totalPrice === null ? null : Math.round((l.totalPrice / l.count) * 100) / 100,
    size: l.packSize !== null && l.packUnit ? `${l.packSize} ${l.packUnit}` : null,
  };
}

/** Aynı yazılı ve aynı fiyatlı satırlar bir kez sorulur. */
export const questionKey = (q: LookupQuestion) => `${normalizeTr(q.text)}|${q.unitPrice ?? ""}`;

const near = (a: number, b: number, tolerance: number) => Math.abs(a - b) <= Math.max(a, b) * tolerance;

/** Fişte yazan boyut esastır: ne toplamı ne tek kabı uyan aday başka bir boydur. */
export function fitsPrintedSize(c: Pick<LookupCandidate, "units" | "size" | "sizeUnit">, l: Pick<ReceiptLine, "packSize" | "packUnit">): boolean {
  if (l.packSize === null || !l.packUnit || isCountUnit(l.packUnit)) return true;
  const one = convertUnit(c.size, c.sizeUnit, l.packUnit);
  return one === null || near(one, l.packSize, 0.1) || near(one * c.units, l.packSize, 0.1);
}

export interface RowProduct {
  name: string;
  brand: string | null;
  packSize: number | null;
  packUnit: string | null;
  kcalPerPack: number | null;
  url: string;
}

const round = (n: number, digits: number) => Math.round(n * 10 ** digits) / 10 ** digits;

/** Adayın satıra uygulanmış hali: 1 × (6 × 75 g ton) → 6 kutu, kutusu 75 g */
export function applyCandidate(l: Line, c: LookupCandidate): { quantity: number; unit: string; product: RowProduct } {
  // "4X1 L" yazan üründe 4 adet sanılmış olabilir: satırın tamamı bir paketin fiyatıysa paket birdir
  const single = l.count > 1 && c.price !== null && l.totalPrice !== null && near(c.price, l.totalPrice, 0.03);
  const packs = single ? 1 : l.count;
  const base = { name: c.name, brand: c.brand, url: c.url };
  if (c.sizeUnit === "adet") {
    // Tablet, pil, bez tek tek sayılır; gıdada içindeki parça sayısı stok miktarı değildir
    if (l.category === "Gıda") return { quantity: packs * c.units, unit: c.kind, product: { ...base, packSize: null, packUnit: null, kcalPerPack: null } };
    return { quantity: packs * c.units * c.size, unit: "adet", product: { ...base, packSize: c.size, packUnit: "adet", kcalPerPack: null } };
  }
  const grams = convertUnit(c.size, c.sizeUnit, "g") ?? convertUnit(c.size, c.sizeUnit, "ml");
  return {
    quantity: packs * c.units,
    unit: c.kind,
    product: { ...base, packSize: c.size, packUnit: c.sizeUnit, kcalPerPack: c.kcalPer100 === null || grams === null ? null : round((grams * c.kcalPer100) / 100, 0) },
  };
}

/** "6 × 75 g"; tek kapta "450 g" */
export function candidateSize(c: Pick<LookupCandidate, "units" | "size" | "sizeUnit">): string {
  const one = `${formatNumber(c.size, 2)} ${c.sizeUnit}`;
  return c.units > 1 ? `${c.units} × ${one}` : one;
}

export const candidateTitle = (c: Pick<LookupCandidate, "name" | "brand">) => productTitle(c);
