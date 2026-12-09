/**
 * Barkodla bulunan ürün için katalog kalemi önerisi (saf): ürün adı ve Open Food Facts kategori
 * etiketleri ile kalem adlarındaki sözcükler eşleştirilir. Yalnızca öneridir; kullanıcı seçer.
 */
import { normalizeTr } from "@/lib/dates";
import type { OfflineCatalogItem } from "./db";

/** Sık görülen OFF kategori sözcükleri → Türkçe karşılıkları (kalem adlarıyla eşleşsin diye). */
const EN_TR: Record<string, string[]> = {
  water: ["su", "icme"],
  waters: ["su", "icme"],
  "mineral-waters": ["su", "icme"],
  "spring-waters": ["su", "icme"],
  canned: ["konserve"],
  "canned-foods": ["konserve"],
  tuna: ["ton", "konserve", "protein"],
  tunas: ["ton", "konserve", "protein"],
  sardines: ["sardalya", "konserve", "protein"],
  meats: ["kavurma", "protein"],
  legumes: ["baklagil"],
  chickpeas: ["nohut", "baklagil"],
  beans: ["fasulye", "barbunya", "baklagil"],
  lentils: ["mercimek", "baklagil"],
  rices: ["pirinc", "kuru"],
  rice: ["pirinc", "kuru"],
  pastas: ["makarna", "kuru"],
  pasta: ["makarna", "kuru"],
  bulgur: ["bulgur", "kuru"],
  cereals: ["yulaf", "kahvaltilik"],
  "breakfast-cereals": ["yulaf", "kahvaltilik"],
  oats: ["yulaf", "kahvaltilik"],
  milks: ["sut", "kahvaltilik"],
  "uht-milks": ["sut", "kahvaltilik"],
  olives: ["zeytin", "kahvaltilik"],
  tahini: ["tahin", "kahvaltilik"],
  molasses: ["pekmez", "kahvaltilik"],
  oils: ["yag"],
  "vegetable-oils": ["yag"],
  "olive-oils": ["yag"],
  sugars: ["seker"],
  honeys: ["bal", "seker"],
  salts: ["tuz"],
  crackers: ["kraker", "galeta"],
  rusks: ["galeta", "gevrek"],
  biscuits: ["kraker", "biskuvi"],
  nuts: ["kuruyemis", "enerjisi"],
  "peanut-butters": ["fistik", "enerjisi"],
  halva: ["helva", "enerjisi"],
  "dried-fruits": ["kuru", "meyve"],
  "infant-formulas": ["bebek", "mamasi"],
  "infant-milks": ["bebek", "mamasi"],
  "baby-foods": ["ek", "gida", "bebek"],
  diapers: ["bebek", "bezi"],
  "wet-wipes": ["islak", "mendil"],
  "toilet-papers": ["tuvalet", "kagidi"],
  batteries: ["pil"],
  soaps: ["sabun"],
  "hand-sanitizers": ["dezenfektan", "kolonya"],
};

const STOP = new Set(["ve", "ile", "icin", "veya", "genel", "the", "and", "of", "for", "with"]);

function tokens(s: string): string[] {
  return normalizeTr(s)
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2 && !STOP.has(t));
}

function productTokens(p: { name?: string | null; brand?: string | null; categories?: readonly string[] }): Set<string> {
  const out = new Set<string>(tokens(p.name ?? ""));
  for (const raw of p.categories ?? []) {
    const tag = raw.replace(/^[a-z]{2}:/, "");
    for (const t of EN_TR[tag] ?? []) out.add(t);
    for (const part of tag.split("-")) {
      for (const t of EN_TR[part] ?? []) out.add(t);
      if (part.length >= 3) out.add(normalizeTr(part));
    }
  }
  return out;
}

function matches(a: string, b: string): boolean {
  if (a === b) return true;
  // "su" ~ "suyu" (iyelik eki, kaynaştırma harfiyle)
  if (`${a}yu` === b || `${b}yu` === a) return true;
  // Türkçe ekler: "konservesi" ~ "konserve", "nohutlu" ~ "nohut"
  return a.length >= 4 && b.length >= 4 && (a.startsWith(b) || b.startsWith(a));
}

/** En iyi `limit` öneri (puanı 0 olanlar hariç). */
export function suggestCatalogItems(
  catalog: readonly OfflineCatalogItem[],
  product: { name?: string | null; brand?: string | null; categories?: readonly string[] },
  limit = 3,
): OfflineCatalogItem[] {
  const pt = [...productTokens(product)];
  if (pt.length === 0) return [];
  const scored = catalog
    .map((item) => {
      const it = tokens(item.name);
      let score = 0;
      for (const t of it) if (pt.some((p) => matches(p, t))) score += t.length >= 4 ? 2 : 1;
      return { item, score };
    })
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score || a.item.sort - b.item.sort);
  return scored.slice(0, limit).map((s) => s.item);
}

/** Arama kutusu için: ad, kategori ya da kısa ad içinde geçen kalemler. */
export function filterCatalog(catalog: readonly OfflineCatalogItem[], query: string): OfflineCatalogItem[] {
  const q = normalizeTr(query);
  if (!q) return [...catalog];
  const words = q.split(/\s+/).filter(Boolean);
  return catalog.filter((c) => {
    const hay = `${normalizeTr(c.name)} ${normalizeTr(c.category)} ${c.slug.replace(/-/g, " ")}`;
    return words.every((w) => hay.includes(w));
  });
}
