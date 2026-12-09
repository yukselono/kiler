/**
 * "Bu hafta ne pişirsek?" sıralaması (saf): eldeki lotlara göre tarifleri puanlar.
 *
 * Puan = Σ eşleşen zorunlu/isteğe bağlı malzeme (1 + aciliyet) − 0,75 × eksik zorunlu malzeme
 * - Ürün adı/notu anahtar sözcükle eşleşen lot tam puan (1), adı girilmemiş genel lot 0,6 sayılır (katalog kalemi
 *   kaba: "kuru baklagil" mercimek de olabilir nohut da).
 * - Aciliyet: etkin son günü 60 gün içindeyse (60 − kalan gün) / 60 (tarihi bugün olan ≈ 1). Böylece önce tüketilmesi
 *   gerekenleri (FEFO) kullanan tarifler öne çıkar.
 * - Tarihi geçmiş STT/SKT lotları kullanılmaz; tarihi geçmiş TETT lotu "hemen tüket" sayılır.
 * - Bir lot bir tarifte tek malzemeyi karşılar. Ana (zorunlu, yağ/tuz dışı) malzemelerinden hiçbiri eşleşmeyen tarif
 *   listelenmez.
 * Sıra: puan ↓, en yakın son gün ↑ (tarihsiz en sonda), ad.
 */
import type { Recipe, RecipeIngredient } from "@/data/recipes.tr";
import { diffDays, normalizeTr } from "@/lib/dates";
import type { DateType } from "@/lib/engine/types";

export const URGENT_WINDOW_DAYS = 60;
const GENERIC_CREDIT = 0.6;
const MISSING_PENALTY = 0.75;

export interface PantryLot {
  id: string;
  /** Katalog kalemi slug'ı */
  slug: string;
  category: string;
  /** Gösterilecek ad */
  title: string;
  /** Ürün adı + not (anahtar sözcük eşleşmesi için); ürün adı girilmemiş genel lot için null */
  detail: string | null;
  /** Etkin son gün (YYYY-MM-DD) */
  expiry: string | null;
  dateType: DateType;
}

export interface IngredientMatch {
  ingredient: RecipeIngredient;
  lot: PantryLot;
  /** Genel lot (ürün adı yok): olasılıkla eşleşir */
  generic: boolean;
  /** Kalan gün (tarih yoksa null; geçmişse negatif) */
  daysLeft: number | null;
}

export interface RankedRecipe {
  recipe: Recipe;
  score: number;
  matched: IngredientMatch[];
  /** Eksik zorunlu malzemeler */
  missing: RecipeIngredient[];
  /** Eşleşen lotların en yakın son günü */
  soonest: string | null;
  /** 60 gün içinde tüketilmesi gereken kaç lot kullanılıyor */
  urgentCount: number;
}

export interface RankOptions {
  /** Yalnızca pişirmesiz tarifler (ocak / yakıt yok) */
  noCook?: boolean;
  /** Yalnızca az su gerektiren tarifler (su yok ya da az) */
  lowWater?: boolean;
  limit?: number;
}

/** Kelime başında eşleşme ("bal" → "Bal", "çam balı"; "ton balığı" değil). */
function hasKeyword(text: string, keywords: readonly string[]): boolean {
  return keywords.some((k) => new RegExp(`(^|[^a-z0-9])${k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(text));
}

/** Lot bu malzemeyi karşılıyor mu: "specific" (anahtar sözcükle ya da sözcük gerekmeden) / "generic" / null */
export function ingredientMatch(lot: PantryLot, ing: RecipeIngredient, normalizedDetail = lot.detail ? normalizeTr(lot.detail) : null): "specific" | "generic" | null {
  const kwHit = !!normalizedDetail && !!ing.keywords?.length && hasKeyword(normalizedDetail, ing.keywords);
  if (ing.slugs?.includes(lot.slug)) {
    if (!ing.keywords?.length) return "specific";
    if (kwHit) return "specific";
    return normalizedDetail == null ? "generic" : null;
  }
  if (ing.categories?.includes(lot.category)) return kwHit ? "specific" : null;
  return null;
}

/** Kullanılabilir mi: tarihi geçmiş STT / SKT lotları hariç. */
export function isUsable(lot: PantryLot, today: string): boolean {
  if (!lot.expiry || lot.expiry >= today) return true;
  return lot.dateType !== "STT" && lot.dateType !== "SKT";
}

function urgency(daysLeft: number | null): number {
  if (daysLeft == null || daysLeft > URGENT_WINDOW_DAYS) return 0;
  return (URGENT_WINDOW_DAYS - Math.max(0, daysLeft)) / URGENT_WINDOW_DAYS;
}

/** Lot sırası: önce tarihi yakın olan (FEFO), tarihsiz en sonda. */
function fefo(a: PantryLot, b: PantryLot): number {
  if (a.expiry && b.expiry) return a.expiry < b.expiry ? -1 : a.expiry > b.expiry ? 1 : a.id < b.id ? -1 : 1;
  if (a.expiry) return -1;
  if (b.expiry) return 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export function scoreRecipe(recipe: Recipe, lots: PantryLot[], today: string): RankedRecipe {
  const pool = lots.filter((l) => isUsable(l, today)).sort(fefo);
  const details = new Map(pool.map((l) => [l.id, l.detail ? normalizeTr(l.detail) : null]));
  const used = new Set<string>();
  const matched: IngredientMatch[] = [];
  const missing: RecipeIngredient[] = [];
  let score = 0;

  // Özgül (anahtar sözcüklü) malzemeler önce: genel lotlar kaba malzemelere kalsın.
  const order = [...recipe.ingredients].sort((a, b) => (b.keywords?.length ? 1 : 0) - (a.keywords?.length ? 1 : 0));
  for (const ing of order) {
    let best: { lot: PantryLot; kind: "specific" | "generic" } | null = null;
    for (const lot of pool) {
      if (used.has(lot.id)) continue;
      const kind = ingredientMatch(lot, ing, details.get(lot.id) ?? null);
      if (!kind) continue;
      if (kind === "specific") {
        best = { lot, kind };
        break;
      }
      best ??= { lot, kind };
    }
    if (best) {
      used.add(best.lot.id);
      const daysLeft = best.lot.expiry ? diffDays(today, best.lot.expiry) : null;
      matched.push({ ingredient: ing, lot: best.lot, generic: best.kind === "generic", daysLeft });
      score += (best.kind === "generic" ? GENERIC_CREDIT : 1) + urgency(daysLeft);
    } else if (!ing.optional) {
      missing.push(ing);
      score -= MISSING_PENALTY;
    }
  }

  // Tarifteki sırayla göster
  const index = new Map(recipe.ingredients.map((x, i) => [x.key, i]));
  matched.sort((a, b) => index.get(a.ingredient.key)! - index.get(b.ingredient.key)!);
  missing.sort((a, b) => index.get(a.key)! - index.get(b.key)!);
  const dates = matched.map((m) => m.lot.expiry).filter((d): d is string => !!d);
  return {
    recipe,
    score: Math.round(score * 1000) / 1000,
    matched,
    missing,
    soonest: dates.length ? dates.reduce((a, b) => (a < b ? a : b)) : null,
    urgentCount: matched.filter((m) => m.daysLeft != null && m.daysLeft <= URGENT_WINDOW_DAYS).length,
  };
}

export function filterRecipes(recipes: readonly Recipe[], opts: Pick<RankOptions, "noCook" | "lowWater"> = {}): Recipe[] {
  return recipes.filter((r) => (!opts.noCook || r.cooking === "none") && (!opts.lowWater || r.water !== "normal"));
}

export function rankRecipes(recipes: readonly Recipe[], lots: PantryLot[], today: string, opts: RankOptions = {}): RankedRecipe[] {
  const ranked = filterRecipes(recipes, opts)
    .map((r) => scoreRecipe(r, lots, today))
    .filter((r) => r.matched.some((m) => !m.ingredient.optional && !m.ingredient.staple))
    .sort(
      (a, b) =>
        b.score - a.score ||
        (a.soonest && b.soonest ? (a.soonest < b.soonest ? -1 : a.soonest > b.soonest ? 1 : 0) : a.soonest ? -1 : b.soonest ? 1 : 0) ||
        a.recipe.name.localeCompare(b.recipe.name, "tr"),
    );
  return opts.limit ? ranked.slice(0, opts.limit) : ranked;
}
