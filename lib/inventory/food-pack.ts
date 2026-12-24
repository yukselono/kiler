/**
 * Kalori hedefli kayıtta "kaç paket, paketi kaç kalori" (saf; SPEC §5.4). Motor yalnızca ürünün ya da katalog kaleminin
 * paketini bilir; oysa "Kuru gıda" kaleminde 1 kg pirinç de 65 g hazır çorba da durur ve "100 adet" 100 paket değil
 * 100'lü tek paket olabilir. Bilgi sırası: ürünün kendi kalorisi → üründe yazan boyut → yapay zekânın
 * verdiği paket bilgisi → ad ya da fişteki boyut → ada göre tipik paket → katalog kaleminin paketi (motor). Tipik değerler yaklaşıktır.
 */
import { normalizeTr } from "@/lib/dates";
import type { LotInput } from "@/lib/engine/types";
import { convertUnit, isCountUnit, normalizeUnit } from "@/lib/engine/units";
import { packFromText } from "@/lib/paste/parse";

interface Typical {
  /** 100 g (ya da 100 ml) kalorisi */
  per100: number;
  /** Boyutu yazmayan paketin tipik ağırlığı (g ya da ml) */
  size: number;
}

/** Sıra önemli: "mercimek çorbası" çorbadır, "nohutlu bulgur pilavı" bulgur değildir. null: katalog kalemi yeterince iyi. */
const TYPICAL: readonly [RegExp, number, number][] = [
  [/\bcorba/, 340, 65],
  [/\b(pilavi?|pilaki(si)?)\b/, 150, 300],
  [/\b(ton|sardalya)\b/, 175, 160],
  [/\bhaslanmis\b/, 105, 400],
  [/\b(makarna|spagetti|eriste|sehriye|kuskus)/, 355, 500],
  [/\bnoodle/, 450, 75],
  [/\bekmek/, 260, 350],
  [/\b(etimek|galeta|grissini)/, 390, 200],
  [/\b(kraker|biskuvi|kurabiye|kek)/, 460, 150],
  [/\b(gofret|cikolata)/, 530, 80],
  [/\bcips/, 530, 100],
  [/\b(yulaf|musli|misir gevregi)/, 370, 500],
  [/\b(fistik|findik) ezmesi\b/, 600, 350],
  [/\bhelva/, 540, 350],
  [/\btahin/, 630, 300],
  [/\bpekmez/, 290, 380],
  [/\brecel/, 250, 380],
  [/\bsalca/, 80, 700],
  [/\b(ketcap|hardal|sos|sosu)\b/, 100, 400],
  [/\bmayonez/, 650, 350],
  [/\btursu/, 15, 680],
  [/\bzeytin(i|ler)?\b/, 170, 400],
  [/\b(pirinc|un|unu)\b/, 350, 1000],
  [/\bbulgur/, 345, 1000],
  [/\b(irmik|nisasta(si)?)\b/, 350, 500],
  [/\b(cay|cayi|kahve(si)?|tuz|tuzu|sirke(si)?|baharat|karabiber|kimyon|nane|kekik|soda|maden suyu)\b/, 0, 500],
  [/\b(sut|sutu)\b/, 60, 1000],
  [/\bmeyve suyu\b/, 45, 1000],
];

function typicalOf(names: readonly string[]): Typical | null {
  for (const name of names) {
    const n = normalizeTr(name);
    const hit = TYPICAL.find(([re]) => re.test(n));
    if (hit) return { per100: hit[1], size: hit[2] };
  }
  return null;
}

/** Paketin içindeki parça sayısı: "ÇAY 100'LÜ", "GOFRET 24 ADET" → 100, 24 */
export function piecesFromText(text: string | null | undefined): number | null {
  const m = text ? normalizeTr(text).match(/(?<![\d.,])(\d{1,3})\s*(?:['’`]?\s*l[iu]|ad(?:et)?)(?![a-z\d])/) : null;
  const n = m ? Number(m[1]) : 0;
  return n > 1 ? n : null;
}

const toGrams = (size: number, unit: string): number | null => {
  const g = convertUnit(size, unit, "g") ?? convertUnit(size, unit, "ml");
  return g !== null && g > 0 ? g : null;
};

/** Ürünün yapay zekâdan alınan ve saklanan paket bilgisi (lib/ai/food.ts) */
export interface FoodFact {
  /** "adet" paketin içindeki parçayı sayıyorsa paketteki parça sayısı */
  pieces: number | null;
  /** Bir paketin net ağırlığı (g; sıvıda ml) */
  packG: number | null;
  kcalPer100: number | null;
  shelfStable: boolean;
}
export type FoodFacts = Readonly<Record<string, FoodFact>>;

export interface FoodNames {
  product?: string | null;
  receipt?: string | null;
}

export interface FoodPackInput {
  quantity: number;
  unit: string;
  product?: LotInput["product"];
}

type FoodItem = { slug: string; unit: string; category: string; ruleKey?: string | null };

/** Kalorisi hesaplanan kayıt: kalori hedefli kalem ya da hanenin kendi açtığı gıda kalemi. Kaloriyle girilen kayıt zaten bellidir. */
export function isFoodRecord(item: Omit<FoodItem, "slug">, lotUnit: string): boolean {
  if (normalizeUnit(lotUnit) === "kcal") return false;
  return normalizeUnit(item.unit) === "kcal" || (item.category === "Gıda" && !item.ruleKey);
}

/** Aynı ürünün kayıtları aynı bilgiyi paylaşır; miktar anahtara girmez. */
export function foodKey(slug: string, lotUnit: string, names: FoodNames, pack?: LotInput["product"]): string {
  const size = pack?.packSize && pack.packUnit ? `${pack.packSize} ${normalizeUnit(pack.packUnit)}` : "";
  return [slug, normalizeUnit(lotUnit), normalizeTr(names.product ?? ""), normalizeTr(names.receipt ?? ""), size].join("|").replace(/\s+/g, " ");
}

/**
 * Kaydı motorun doğru sayacağı biçime getirir: parça yerine paket, bilinen paket boyutu ve kalorisi. Gıda olmayan
 * (su, pil, tuz) ve kaloriyle girilen kayıtta hiçbir şey değişmez; veritabanına yazılmaz.
 */
export function withFoodPack<T extends FoodPackInput>(lot: T, item: FoodItem, names: FoodNames, facts: FoodFacts = {}): T {
  if (!isFoodRecord(item, lot.unit)) return lot;
  const p = lot.product;
  const fact = facts[foodKey(item.slug, lot.unit, names, p)];
  // Hanenin kendi kalemi yalnızca bilgisi alınmışsa hesaplanır; ad tablosu taze ekmeği stok sayardı
  if (!fact && normalizeUnit(item.unit) !== "kcal") return lot;
  const texts = [names.product, names.receipt].filter((s): s is string => !!s);
  const counted = !!p?.packSize && isCountUnit(p.packUnit);
  const inPack = normalizeUnit(lot.unit) !== "adet" ? null : counted ? p!.packSize! : fact ? fact.pieces : piecesFromText(names.receipt);
  const pieces = inPack && inPack > 1 ? inPack : 1;

  const own = p?.packSize && p.packUnit && !counted ? { size: p.packSize, unit: p.packUnit } : null;
  const written = own ?? texts.reduce<ReturnType<typeof packFromText>>((found, t) => found ?? packFromText(t), null);
  const typical = typicalOf(texts);
  const grams = (own ? toGrams(own.size, own.unit) : null) ?? fact?.packG ?? (written ? toGrams(written.size, written.unit) : null) ?? typical?.size ?? null;
  const per100 = fact?.kcalPer100 ?? typical?.per100 ?? null;

  let pack: NonNullable<LotInput["product"]>;
  if (fact && !fact.shelfStable) pack = { packSize: 100, packUnit: "g", kcalPerPack: 0 };
  else if (p?.kcalPerPack && p.kcalPerPack > 0) pack = { packSize: own?.size ?? null, packUnit: own?.unit ?? null, kcalPerPack: p.kcalPerPack };
  else if (per100 !== null && grams !== null) pack = { packSize: grams, packUnit: "g", kcalPerPack: (grams * per100) / 100 };
  else pack = { packSize: grams ?? null, packUnit: grams === null ? null : "g", kcalPerPack: null };
  // Hacimle girilen kayıt (1 L süt) hacimle bölünsün: sıvıda 1 g ≈ 1 ml
  if (pack.packUnit === "g" && convertUnit(1, lot.unit, "ml") !== null) pack.packUnit = "ml";

  if (pieces === 1) return { ...lot, product: pack.packSize || pack.kcalPerPack !== null ? pack : null };
  // Hanenin kendi kaleminde hedef "adet" olabilir: miktar değil, parçanın kalorisi bölünür
  if (normalizeUnit(item.unit) !== "kcal") return pack.kcalPerPack == null ? lot : { ...lot, product: { ...pack, packSize: null, packUnit: null, kcalPerPack: pack.kcalPerPack / pieces } };
  return { ...lot, quantity: lot.quantity / pieces, unit: "paket", product: pack.packSize || pack.kcalPerPack !== null ? pack : null };
}
