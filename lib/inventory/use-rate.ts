/**
 * Ürüne göre tüketim hızı (saf; SPEC §5.21): ayda kaç paket (kg ve L: 1 birim = 1 paket).
 * Tablo iki kişilik ev içindir, kişi sayısına oranlanır. Önce ada bakılır (ilk eşleşen kural geçerli), bulunamazsa katalog kalemine.
 */
import { ageInMonths, normalizeTr } from "@/lib/dates";

/** Orta hız: tanınmayan ürün. Katsayılar'daki değer buna oranlanıp bütün hızları birlikte ölçekler. */
export const BASE_RATE = 2;
/** Tablodaki hızların kişi sayısı */
export const BASE_PEOPLE = 2;
const BABY_MONTHS = 12;

/** Sıra önemli: "mercimek çorbası" çorbadır, "tuzlu kraker" tuz değildir. Ad sadeleştirilmiş gelir (ğ → g, ı → i). */
const BY_NAME: readonly [RegExp, number][] = [
  [/\b(kedi|kopek|kus|kemirgen|bebek|devam sutu)\b/, 0], // 0: katalog kalemine bak
  [/\bcorba/, 4],
  [/\b(pilavi?|pilaki(si)?|haslanmis|konserve(si)?)\b/, 2],
  [/\b(ton baligi|ton)\b/, 4],
  [/\b(makarna|spagetti|noodle|eriste)/, 4],
  [/\b(etimek|galeta|kraker|biskuvi|grissini|gofret|cikolata|gevrek ekmek)/, 4],
  [/\bkahvaltilik\b/, 4],
  [/\bsut(u)?\b/, 8],
  [/\b(yulaf|musli|misir gevregi)/, 1],
  [/\b(ezmesi|helva(si)?|zeytin(i)?)\b/, 1],
  [/\bsalca/, 1],
  [/\b(tahin|pekmez|recel)/, 0.5],
  [/\bbal(i)?\b/, 0.5],
  [/\b(zeytinyagi|yag(i)?)\b/, 1],
  [/\bpirinc/, 1.5],
  [/\b(bulgur|sehriye|mercimek|un|unu|seker(i)?)\b/, 1],
  [/\b(irmik|nisasta(si)?)\b/, 0.5],
  [/\b(tuz|tuzu|sirke(si)?|baharat|karabiber|pul biber|kimyon|nane|kekik)\b/, 0.3],
  [/\b(cay|cayi|kahve(si)?)\b/, 1],
  [/\b(kayisi(si)?|uzum(u)?|incir(i)?|hurma(si)?|gun kurusu|ceviz|badem|findik|fistik|kuruyemis)\b/, 1],
];

const BY_SLUG: Record<string, number> = {
  "hazir-yemek-konservesi": 4,
  "protein-konservesi": 4,
  "baklagil-konservesi": 2,
  "kuru-gida": 2,
  "kuru-baklagil": 1,
  "pismesiz-karbonhidrat": 4,
  "enerji-yogun": 1,
  "kahvaltilik-sut": 4,
  "kuru-meyve": 1,
  "sivi-yag": 1,
  "seker-bal": 1,
  tuz: 0.3,
  "kedi-mamasi-kuru": 2,
  "kopek-mamasi-kuru": 6,
  "evcil-hayvan-mamasi": 1,
  "bebek-mamasi": 4,
  "ek-gida-kavanoz": 20,
};

export function monthlyRate(slug: string, name: string): number {
  // Katalog adındaki örnekler ("Kuru gıda (pirinç, makarna)") tek ürünmüş gibi eşleşmesin
  const n = normalizeTr(name.replace(/\([^)]*\)/g, " "));
  const byName = BY_NAME.find(([re]) => re.test(n))?.[1];
  return byName || (BY_SLUG[slug] ?? BASE_RATE);
}

/** Hız kişi sayısına oranlanır mı? Hayvan ve bebek maması evdeki kişi sayısıyla artmaz. */
export const scalesWithPeople = (slug: string, category: string): boolean => category !== "Bebek" && !/^(kedi|kopek|evcil)-/.test(slug);

/** Kilerden yiyen kişi sayısı: 12 aydan küçük bebekler sayılmaz; kişi girilmemişse iki kişi varsayılır. */
export function eaterCount(people: readonly { birthDate: string }[], today: string): number {
  return people.filter((p) => ageInMonths(p.birthDate, today) >= BABY_MONTHS).length || BASE_PEOPLE;
}
