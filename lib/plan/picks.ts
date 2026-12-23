/**
 * Kalori hedefli kalemler için somut ürün önerisi (saf; SPEC §5.3): "17.378 kcal eksik" → hangi üründen kaç adet.
 * Kaloriler Türkiye'de satılan markaların etiketlerinden yaklaşık ortalamadır; dayanma süresi kapalı pakette tipik
 * değerdir. Marka önerilmez, ambalajdaki kalori ve tarih esastır.
 */

/** Saklama kolaylığı: 3 = oda sıcaklığında, kırılmaz, ışığa kapalı; 1 = ısıya, neme ya da kırılmaya duyarlı */
type Ease = 1 | 2 | 3;

export interface PickOption {
  /** Listedeki satırın ve stoktaki ürünün adı; değiştirilirse eski satırlar tanınmaz */
  title: string;
  kcal: number;
  size: number;
  unit: "g" | "ml" | "L";
  /** Kapalı pakette tipik dayanma süresi (ay) */
  months: number;
  ease: Ease;
  tip: string;
  /** Et ya da balık içerir */
  meat?: true;
}

const CAN = "Teneke, oda sıcaklığında";
const JAR = "Kapalı kutuda, kuru yerde saklayın";

export const FOOD_PICKS: Readonly<Record<string, readonly PickOption[]>> = {
  "hazir-yemek-konservesi": [
    { title: "Barbunya pilaki 400 g", kcal: 470, size: 400, unit: "g", months: 30, ease: 3, tip: CAN },
    { title: "Fasulye pilaki 400 g", kcal: 495, size: 400, unit: "g", months: 30, ease: 3, tip: CAN },
    { title: "Hazır kuru fasulye 400 g", kcal: 450, size: 400, unit: "g", months: 30, ease: 3, tip: CAN },
    { title: "Yaprak sarma 400 g", kcal: 590, size: 400, unit: "g", months: 24, ease: 3, tip: CAN },
    { title: "Etli kuru fasulye 400 g", kcal: 465, size: 400, unit: "g", months: 24, ease: 3, tip: CAN, meat: true },
    { title: "Hazır nohutlu bulgur pilavı 250 g", kcal: 430, size: 250, unit: "g", months: 15, ease: 2, tip: "Hafif poşet, delinmeye duyarlı" },
  ],
  "protein-konservesi": [
    { title: "Ton balığı 160 g", kcal: 280, size: 160, unit: "g", months: 36, ease: 3, tip: CAN, meat: true },
    { title: "Sardalya 125 g", kcal: 285, size: 125, unit: "g", months: 36, ease: 3, tip: CAN, meat: true },
    { title: "Kavurma konservesi 160 g", kcal: 570, size: 160, unit: "g", months: 24, ease: 3, tip: CAN, meat: true },
  ],
  "baklagil-konservesi": [
    { title: "Haşlanmış nohut 400 g", kcal: 430, size: 400, unit: "g", months: 24, ease: 3, tip: CAN },
    { title: "Haşlanmış kuru fasulye 400 g", kcal: 410, size: 400, unit: "g", months: 24, ease: 3, tip: CAN },
    { title: "Haşlanmış barbunya 800 g", kcal: 650, size: 800, unit: "g", months: 24, ease: 2, tip: "Büyük kutu, açılınca hemen tüketin" },
  ],
  "kuru-gida": [
    { title: "Makarna 500 g", kcal: 1775, size: 500, unit: "g", months: 24, ease: 3, tip: "Kolay saklanır, 10 dakikada pişer" },
    { title: "Pirinç 1 kg", kcal: 3500, size: 1000, unit: "g", months: 24, ease: 2, tip: JAR },
    { title: "Pilavlık bulgur 1 kg", kcal: 3450, size: 1000, unit: "g", months: 24, ease: 2, tip: JAR },
  ],
  "kuru-baklagil": [
    { title: "Kırmızı mercimek 1 kg", kcal: 3450, size: 1000, unit: "g", months: 24, ease: 3, tip: "Islatmadan, çabuk pişer" },
    { title: "Yeşil mercimek 1 kg", kcal: 3400, size: 1000, unit: "g", months: 24, ease: 3, tip: "Islatmadan pişer" },
    { title: "Kuru nohut 1 kg", kcal: 3600, size: 1000, unit: "g", months: 24, ease: 2, tip: "Islatmak ve uzun pişirmek gerekir" },
    { title: "Kuru fasulye 1 kg", kcal: 3350, size: 1000, unit: "g", months: 24, ease: 2, tip: "Islatmak ve uzun pişirmek gerekir" },
  ],
  "pismesiz-karbonhidrat": [
    { title: "Etimek 280 g", kcal: 1090, size: 280, unit: "g", months: 11, ease: 2, tip: "Hafif, kırılgan; nemden koruyun" },
    { title: "Galeta 200 g", kcal: 780, size: 200, unit: "g", months: 10, ease: 2, tip: "Hafif, kırılgan; nemden koruyun" },
    { title: "Kraker 200 g", kcal: 920, size: 200, unit: "g", months: 9, ease: 2, tip: "Kalorisi yüksek; nemden koruyun" },
  ],
  "enerji-yogun": [
    { title: "Süzme bal 450 g", kcal: 1440, size: 450, unit: "g", months: 24, ease: 2, tip: "Cam kavanoz; 1 yaşından küçüğe verilmez" },
    { title: "Tahin helvası 350 g", kcal: 1890, size: 350, unit: "g", months: 14, ease: 2, tip: "Serin yerde saklayın" },
    { title: "Fıstık ezmesi 350 g", kcal: 2130, size: 350, unit: "g", months: 11, ease: 2, tip: "Serin yerde saklayın" },
    { title: "Karışık kuruyemiş 200 g", kcal: 1200, size: 200, unit: "g", months: 8, ease: 1, tip: "Sıcakta acılaşır" },
  ],
  "kahvaltilik-sut": [
    { title: "Üzüm pekmezi 380 g", kcal: 1100, size: 380, unit: "g", months: 24, ease: 2, tip: "Cam kavanoz, oda sıcaklığında durur" },
    { title: "Tahin 300 g", kcal: 1900, size: 300, unit: "g", months: 18, ease: 2, tip: "Serin yerde saklayın" },
    { title: "Yulaf ezmesi 500 g", kcal: 1850, size: 500, unit: "g", months: 12, ease: 2, tip: JAR },
    { title: "UHT süt 1 L", kcal: 600, size: 1, unit: "L", months: 5, ease: 1, tip: "Çabuk doluyor; açılınca buzdolabı ister" },
  ],
  "kuru-meyve": [
    { title: "Kuru üzüm 250 g", kcal: 750, size: 250, unit: "g", months: 12, ease: 2, tip: JAR },
    { title: "Kuru incir 250 g", kcal: 630, size: 250, unit: "g", months: 10, ease: 2, tip: "Serin ve kuru yerde saklayın" },
    { title: "Kuru kayısı 250 g", kcal: 600, size: 250, unit: "g", months: 10, ease: 2, tip: "Serin ve kuru yerde saklayın" },
  ],
  "sivi-yag": [
    { title: "Zeytinyağı 1 L", kcal: 8200, size: 1, unit: "L", months: 24, ease: 3, tip: "Teneke olanı alın, ışığı geçirmez" },
    { title: "Ayçiçek yağı 1 L", kcal: 8300, size: 1, unit: "L", months: 18, ease: 2, tip: "Serin ve karanlık yerde saklayın" },
  ],
  "seker-bal": [
    { title: "Toz şeker 1 kg", kcal: 4000, size: 1000, unit: "g", months: 60, ease: 2, tip: "Kuru kalırsa bozulmaz" },
    { title: "Süzme bal 850 g", kcal: 2700, size: 850, unit: "g", months: 24, ease: 2, tip: "Cam kavanoz; 1 yaşından küçüğe verilmez" },
  ],
};

export const PICK_TITLES: readonly string[] = Object.values(FOOD_PICKS).flatMap((l) => l.map((p) => p.title));
const BY_TITLE = new Map(Object.values(FOOD_PICKS).flatMap((l) => l.map((p) => [p.title, p] as const)));

export const pickByTitle = (title: string): PickOption | null => BY_TITLE.get(title) ?? null;

/** Dayanıklılık önce; saklama kolaylığının her derecesi yarım yıl sayılır */
const rank = (p: PickOption) => p.months + p.ease * 6;

/** Kalemin ürünleri: en dayanıklı ve saklaması en kolay olan başta. Herkes vejetaryense etli ve balıklılar çıkar. */
export function picksFor(slug: string, opts: { vegetarianOnly?: boolean } = {}): PickOption[] {
  return (FOOD_PICKS[slug] ?? []).filter((p) => !(opts.vegetarianOnly && p.meat)).sort((a, b) => rank(b) - rank(a));
}

/** Tek çeşitte yığılmasın: eksik, sıradaki ilk ürünlere kalori olarak eşit dağılır */
const VARIETY = 4;
const MAX_PACKS = 999;

/** Eksiği karşılayan örnek sepet: ürün adı → adet. En fazla bir paket fazlası olur. */
export function pickMix(options: readonly PickOption[], gapKcal: number): Record<string, number> {
  const top = options.slice(0, VARIETY);
  const counts: Record<string, number> = {};
  if (!top.length) return counts;
  let total = 0;
  for (let n = 0; total < gapKcal && n < MAX_PACKS; n++) {
    const next = top.reduce((a, b) => ((counts[b.title] ?? 0) * b.kcal < (counts[a.title] ?? 0) * a.kcal ? b : a));
    counts[next.title] = (counts[next.title] ?? 0) + 1;
    total += next.kcal;
  }
  return counts;
}

export const mixKcal = (options: readonly PickOption[], counts: Readonly<Record<string, number>>): number =>
  options.reduce((sum, p) => sum + p.kcal * (counts[p.title] ?? 0), 0);

/** "≈ 2,5 yıl dayanır", "≈ 10 ay dayanır" */
export function shelfText(months: number): string {
  if (months >= 60) return "yıllarca dayanır";
  if (months < 12) return `≈ ${months} ay dayanır`;
  const years = Math.round((months / 12) * 2) / 2;
  return `≈ ${String(years).replace(".", ",")} yıl dayanır`;
}
