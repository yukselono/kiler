/**
 * Kalori hedefli kayıtta "kaç paket, paketi kaç kalori" (saf; SPEC §5.4). Motor yalnızca ürünün ya da katalog kaleminin
 * paketini bilir; oysa "Kuru gıda" kaleminde 1 kg pirinç de 65 g hazır çorba da durur ve "100 adet" 100 paket değil
 * 100'lü tek paket olabilir. Bilgi sırası: ürünün kendi kalorisi → üründe yazan boyut → ad ya da fişteki boyut →
 * ada göre tipik paket → katalog kaleminin paketi (motor). Tipik değerler yaklaşıktır.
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

export interface FoodPackInput {
  quantity: number;
  unit: string;
  product?: LotInput["product"];
}

/**
 * Kaydı motorun doğru sayacağı biçime getirir: parça yerine paket, bilinen paket boyutu ve kalorisi. Kalori hedefli
 * olmayan kalemde (su, pil, tuz) ve kaloriyle girilen kayıtta hiçbir şey değişmez; veritabanına yazılmaz.
 */
export function withFoodPack<T extends FoodPackInput>(
  lot: T,
  itemUnit: string,
  names: { product?: string | null; receipt?: string | null },
): T {
  if (normalizeUnit(itemUnit) !== "kcal" || normalizeUnit(lot.unit) === "kcal") return lot;
  const p = lot.product;
  const texts = [names.product, names.receipt].filter((s): s is string => !!s);
  const counted = !!p?.packSize && isCountUnit(p.packUnit);
  const pieces = normalizeUnit(lot.unit) === "adet" ? (counted ? p!.packSize! : piecesFromText(names.receipt)) : null;
  const quantity = pieces && pieces > 1 ? lot.quantity / pieces : lot.quantity;
  const unit = quantity === lot.quantity ? lot.unit : "paket";

  const own = p?.packSize && p.packUnit && !counted ? { size: p.packSize, unit: p.packUnit } : null;
  const written = own ?? texts.reduce<ReturnType<typeof packFromText>>((found, t) => found ?? packFromText(t), null);
  if (p?.kcalPerPack && p.kcalPerPack > 0) {
    return { ...lot, quantity, unit, product: { ...p, packSize: own?.size ?? null, packUnit: own?.unit ?? null } };
  }
  const typical = typicalOf(texts);
  const grams = written ? toGrams(written.size, written.unit) : null;
  if (typical) {
    const size = grams ?? typical.size;
    return { ...lot, quantity, unit, product: { ...p, packSize: size, packUnit: "g", kcalPerPack: (size * typical.per100) / 100 } };
  }
  return { ...lot, quantity, unit, product: written ? { ...p, packSize: written.size, packUnit: written.unit } : counted ? null : (p ?? null) };
}
