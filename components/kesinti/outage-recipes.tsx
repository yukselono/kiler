"use client";

/**
 * Kesinti modu: ocak ve bol su gerektirmeyen tarifler (çevrimdışı veriden). Pişirmesiz ve suyu "yok / az" olan
 * tarifler; tarihi yaklaşanları kullananlar önce.
 */
import { ChefHat } from "lucide-react";
import { useMemo } from "react";
import { RecipeCard } from "@/components/recipes/recipe-card";
import { RECIPES } from "@/data/recipes.tr";
import type { TourData } from "@/lib/offline/hooks";
import { offlinePantryLots } from "@/lib/recipes/offline";
import { rankRecipes } from "@/lib/recipes/rank";

export function OutageRecipes({ data, today }: { data: TourData; today: string }) {
  const ranked = useMemo(() => rankRecipes(RECIPES, offlinePantryLots(data), today, { noCook: true, lowWater: true, limit: 3 }), [data, today]);
  if (!ranked.length) return null;
  return (
    <section className="space-y-2 rounded-2xl border bg-card p-4" aria-labelledby="kesinti-tarif">
      <h2 id="kesinti-tarif" className="flex items-center gap-2 font-semibold">
        <ChefHat className="size-5" aria-hidden />
        Ocaksız, az sulu öneriler
      </h2>
      <p className="text-sm text-muted-foreground">Pişirme gerektirmeyen ve suyu harcamayan, stoktaki ürünlerle yapılabilen tarifler.</p>
      <ul className="space-y-2">
        {ranked.map((r) => (
          <li key={r.recipe.id}>
            <RecipeCard r={r} className="bg-background p-3" />
          </li>
        ))}
      </ul>
    </section>
  );
}
