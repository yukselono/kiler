/**
 * Kalori hedefli kayıtta "kaç paket, paketi kaç kalori" (saf; SPEC §5.4). Motor yalnızca ürünün ya da katalog kaleminin
 * paketini bilir; oysa "Kuru gıda" kaleminde 1 kg pirinç de 65 g hazır çorba da durur ve "100 adet" 100 paket değil
 * 100'lü tek paket olabilir. Bilgi sırası: ürünün kendi kalorisi → yapay zekânın birim
 * başına verdiği ağırlık (üzerinde yazan paketi aşamaz) ve kalori → ad ya da fişteki boyut → ada göre tipik paket → katalog kaleminin paketi (motor). Tipik değerler yaklaşıktır.
 */
import { normalizeTr } from "@/lib/dates";
import type { LotInput } from "@/lib/engine/types";
import { convertUnit, isCountUnit, isMeasureUnit, normalizeUnit } from "@/lib/engine/units";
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
  [/\b(etimek|eti mek|kizarmis ekmek|galeta|grissini)/, 390, 200],
  [/\bekmek/, 260, 350],
  [/\b(kraker|biskuvi|kurabiye|kek)/, 460, 150],
  [/\b(gofret|cikolata)/, 530, 80],
  [/\bcips/, 530, 100],
  [/\b(yulaf|musli|misir gevregi)/, 370, 500],
  [/\b(fistik|findik) ezmesi\b/, 600, 350],
  [/\bhelva/, 540, 350],
  [/\btahin.*\bpekmez|\bpekmez.*\btahin/, 440, 700],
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

/** Ürünün yapay zekâdan alınan ve saklanan bilgisi (lib/ai/food.ts) */
export interface FoodFact {
  /** Kayıttaki BİR birimin ağırlığı (g; sıvıda ml): "2 adet" makarnada paket, "100 adet" bisküvide tek bisküvi */
  unitG: number | null;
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

/** Bu sayıdan sonra "adet" büyük olasılıkla paketi değil parçayı sayar: az ve çok sayıdaki kayıt ayrı sorulur. */
const MANY = 20;

/** Aynı ürünün kayıtları aynı bilgiyi paylaşır. "2": bilgi artık paket değil birim başına; eski yanıtlar kullanılmaz. */
export function foodKey(slug: string, lot: Pick<FoodPackInput, "quantity" | "unit">, names: FoodNames, pack?: LotInput["product"]): string {
  const size = pack?.packSize && pack.packUnit ? `${pack.packSize} ${normalizeUnit(pack.packUnit)}` : "";
  const many = isCountUnit(lot.unit) && lot.quantity >= MANY ? "çok" : "";
  return ["2", slug, normalizeUnit(lot.unit), many, normalizeTr(names.product ?? ""), normalizeTr(names.receipt ?? ""), size].join("|").replace(/\s+/g, " ");
}

/** Ölçüyle hesaplanan, kalorisi sayılmayan kalemin birimi (su L, kum kg, powerbank Wh); tek tek sayılanda null. */
function measureOf(item: FoodItem): string | null {
  const unit = normalizeUnit(item.unit);
  if (unit === "kcal") return null;
  if (isMeasureUnit(unit)) return unit;
  return item.category === "Su" && !item.ruleKey ? "L" : null;
}

/** Kaydın ambalajı hakkında bilinenler: ürünün kendi paketi, adda ya da fişte yazan boyut, içindeki parça sayısı */
function packClues(lot: FoodPackInput, names: FoodNames) {
  const p = lot.product;
  const texts = [names.product, names.receipt].filter((s): s is string => !!s);
  const counted = !!p?.packSize && isCountUnit(p.packUnit);
  const own = p?.packSize && p.packUnit && !counted ? { size: p.packSize, unit: p.packUnit } : null;
  const written = texts.reduce<ReturnType<typeof packFromText>>((found, t) => found ?? packFromText(t), null);
  const ownG = own ? toGrams(own.size, own.unit) : null;
  const inPack = normalizeUnit(lot.unit) !== "adet" ? null : counted ? p!.packSize! : written?.combined ? null : piecesFromText(names.receipt);
  return {
    texts,
    counted,
    own,
    ownG,
    written,
    writtenG: ownG ?? (written ? toGrams(written.size, written.unit) : null),
    pieces: inPack && inPack > 1 ? inPack : 1,
    typical: typicalOf(texts),
  };
}

/** Suyun, kumun, mamanın boyu ürüne girilmemiş ama adında ya da fişte yazıyorsa ("6X1,5 L") katalogdaki tipik paket yerine o sayılır. */
function withWrittenSize<T extends FoodPackInput>(lot: T, item: FoodItem, names: FoodNames): T {
  const measure = measureOf(item);
  if (!measure || !isCountUnit(lot.unit)) return lot;
  const { own, written } = packClues(lot, names);
  if (own || !written || convertUnit(1, written.unit, measure) === null) return lot;
  return { ...lot, product: { ...lot.product, packSize: written.size, packUnit: written.unit } };
}

export interface UnitSize {
  size: number;
  unit: string;
  /** Ambalajda yazmıyor: tipik paketten ya da yapay zekâdan tahmin */
  approx: boolean;
}

const LIQUID = /\b(sut|sutu|ayran|kefir|meyve suyu|soda|sirke(si)?|yagi?|zeytinyagi|serbet)\b/;

/** Kayıttaki BİR birimin boyu ("6 adet" suda 9 L). Ölçüyle girilen, tek tek sayılan ya da boyu bilinmeyen kayıtta null. */
export function unitSize(lot: FoodPackInput, item: FoodItem & { packSize?: number | null; packUnit?: string | null }, names: FoodNames, facts: FoodFacts = {}): UnitSize | null {
  if (!isCountUnit(lot.unit)) return null;
  const { texts, own, written, writtenG, pieces, typical } = packClues(lot, names);
  if (isFoodRecord(item, lot.unit)) {
    const label = own ?? written;
    const liquid = label ? convertUnit(1, label.unit, "ml") !== null : LIQUID.test(normalizeTr(texts.join(" ")));
    const unit = liquid ? "ml" : "g";
    const factG = facts[foodKey(item.slug, lot, names, lot.product)]?.unitG;
    if (factG) return writtenG && writtenG <= factG ? { size: writtenG, unit, approx: false } : { size: factG, unit, approx: true };
    if (writtenG) return { size: writtenG / pieces, unit, approx: false };
    return typical ? { size: typical.size / pieces, unit, approx: true } : null;
  }
  const measure = measureOf(item);
  // Tek tek sayılan kalemde yalnızca ağırlık ve enerji: çöp poşetinin litresi içindekini değil hacmini anlatır
  if (!measure) return own && (convertUnit(1, own.unit, "g") !== null || convertUnit(1, own.unit, "Wh") !== null) ? { ...own, approx: false } : null;
  const known = own ?? written;
  if (known) return { size: known.size, unit: known.unit, approx: false };
  return item.packSize && item.packUnit && convertUnit(1, item.packUnit, measure) !== null ? { size: item.packSize, unit: item.packUnit, approx: true } : null;
}

/**
 * Ürün sayfasında "bir adet ne kadar?" sorulabilecek birimler: sayıyla girilen su, kum, powerbank ve kalorisi girilmemiş
 * gıda. Kalorisi girilen gıdada ikisi birlikte değişmeli (ürün düzenleme); tek tek sayılanda boyut sorulmaz: [].
 */
export function sizeUnits(lot: FoodPackInput, item: FoodItem): ("L" | "ml" | "kg" | "g" | "Wh" | "mAh")[] {
  const p = lot.product;
  if (!isCountUnit(lot.unit) || (p?.packSize && isCountUnit(p.packUnit))) return [];
  if (isFoodRecord(item, lot.unit)) return p?.kcalPerPack ? [] : ["g", "kg", "ml", "L"];
  const measure = measureOf(item);
  if (!measure) return [];
  if (convertUnit(1, measure, "L") !== null) return ["L", "ml"];
  return convertUnit(1, measure, "kg") !== null ? ["kg", "g", "L"] : ["mAh", "Wh"];
}

/**
 * Kaydı motorun doğru sayacağı biçime getirir: parça yerine paket, bilinen paket boyutu ve kalorisi. Ölçülen ama gıda
 * olmayan kayıtta (su, kum) yalnızca yazan boyut eklenir; pil gibi tek tek sayılan ve kaloriyle girilen kayıtta hiçbir
 * şey değişmez. Veritabanına yazılmaz.
 */
export function withFoodPack<T extends FoodPackInput>(lot: T, item: FoodItem, names: FoodNames, facts: FoodFacts = {}): T {
  if (!isFoodRecord(item, lot.unit)) return withWrittenSize(lot, item, names);
  const p = lot.product;
  const fact = facts[foodKey(item.slug, lot, names, p)];
  const ownItem = normalizeUnit(item.unit) !== "kcal";
  // Hanenin kendi kalemi yalnızca bilgisi alınmışsa hesaplanır; ad tablosu taze ekmeği stok sayardı
  if (!fact && ownItem) return lot;
  if (fact && !fact.shelfStable) return { ...lot, product: { packSize: 100, packUnit: convertUnit(1, lot.unit, "ml") !== null ? "ml" : "g", kcalPerPack: 0 } };

  const { counted, own, ownG, writtenG, pieces, typical } = packClues(lot, names);
  const ownKcal = p?.kcalPerPack && p.kcalPerPack > 0 ? p.kcalPerPack : null;
  const per100 = fact?.kcalPer100 ?? typical?.per100 ?? null;

  if (fact?.unitG && isCountUnit(lot.unit) && !(ownKcal && counted)) {
    // Bir birim, üzerinde yazan paketten ağır olamaz
    const unitG = writtenG ? Math.min(fact.unitG, writtenG) : fact.unitG;
    const kcal = ownKcal && ownG ? (ownKcal * unitG) / ownG : (ownKcal ?? (per100 === null ? null : (unitG * per100) / 100));
    if (kcal !== null || !ownItem) return { ...lot, product: kcal === null ? { packSize: unitG, packUnit: "g", kcalPerPack: null } : { packSize: null, packUnit: null, kcalPerPack: kcal } };
  }

  const grams = writtenG ?? typical?.size ?? null;
  let pack: NonNullable<LotInput["product"]>;
  if (ownKcal) pack = { packSize: own?.size ?? null, packUnit: own?.unit ?? null, kcalPerPack: ownKcal };
  else if (per100 !== null && !isCountUnit(lot.unit)) pack = { packSize: 100, packUnit: "g", kcalPerPack: per100 };
  else if (per100 !== null && grams !== null) pack = { packSize: grams, packUnit: "g", kcalPerPack: (grams * per100) / 100 };
  else pack = { packSize: grams, packUnit: grams === null ? null : "g", kcalPerPack: null };
  // Hacimle girilen kayıt (1 L süt) hacimle bölünsün: sıvıda 1 g ≈ 1 ml
  if (pack.packUnit === "g" && convertUnit(1, lot.unit, "ml") !== null) pack.packUnit = "ml";
  const product = pack.packSize || pack.kcalPerPack !== null ? pack : null;

  if (pieces === 1) return { ...lot, product };
  // Hanenin kendi kaleminde hedef "adet" olabilir: miktar değil, parçanın kalorisi bölünür
  if (ownItem) return pack.kcalPerPack == null ? lot : { ...lot, product: { packSize: null, packUnit: null, kcalPerPack: pack.kcalPerPack / pieces } };
  return { ...lot, quantity: lot.quantity / pieces, unit: "paket", product };
}
