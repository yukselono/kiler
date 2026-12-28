/**
 * Tarif önerileri için hanenin kullanılabilir gıda lotları (lib/recipes/rank.ts girdisi). Çantadaki lotlar
 * (tahliye çantası) haftalık yemekte kullanılmaz.
 */
import { RECIPES } from "@/data/recipes.tr";
import type { Db } from "@/lib/db/client";
import { productTitle } from "@/lib/inventory/title";
import { type PantryLot, type RankOptions, rankRecipes } from "@/lib/recipes/rank";
import { listLots } from "./inventory";

export async function pantryLots(db: Db, householdId: string, today: string): Promise<PantryLot[]> {
  const rows = await listLots(db, householdId, today);
  return rows
    .filter((r) => r.lot.status !== "in_bag" && r.item.category === "Gıda")
    .map((r) => {
      const productName = r.product ? productTitle(r.product) : "";
      const detail = [productName, r.lot.note ?? ""].filter(Boolean).join(" ").trim();
      return {
        id: r.lot.id,
        slug: r.item.slug,
        category: r.item.category,
        title: r.title,
        detail: detail || null,
        expiry: r.effectiveExpiry,
        dateType: r.lot.dateType,
      };
    });
}

export async function suggestRecipes(db: Db, householdId: string, today: string, opts: RankOptions = {}) {
  return rankRecipes(RECIPES, await pantryLots(db, householdId, today), today, opts);
}
