"use client";

/**
 * Kesinti modu: ocak ve bol su gerektirmeyen tarifler (çevrimdışı veriden). Pişirmesiz ve suyu "yok / az" olan
 * tarifler; tarihi yaklaşanları kullananlar önce.
 */
import { useMemo } from "react";
import { CardHead, PanoCard } from "@/components/dashboard/pano-card";
import { RecipeCard } from "@/components/recipes/recipe-card";
import { RECIPES } from "@/data/recipes.tr";
import type { TourData } from "@/lib/offline/hooks";
import { offlinePantryLots } from "@/lib/recipes/offline";
import { rankRecipes } from "@/lib/recipes/rank";

export function OutageRecipes({ data, today }: { data: TourData; today: string }) {
  const ranked = useMemo(() => rankRecipes(RECIPES, offlinePantryLots(data), today, { noCook: true, lowWater: true, limit: 3 }), [data, today]);
  if (!ranked.length) return null;
  return (
    <PanoCard labelledBy="kesinti-tarif">
      <CardHead id="kesinti-tarif" title="Ocaksız, az sulu öneriler" />
      <p className="text-sm text-muted-foreground">Pişirme gerektirmeyen ve suyu harcamayan, stoktaki ürünlerle yapılabilen tarifler.</p>
      <ul className="mt-3 space-y-2">
        {ranked.map((r) => (
          <li key={r.recipe.id}>
            <RecipeCard r={r} className="bg-background p-3" />
          </li>
        ))}
      </ul>
    </PanoCard>
  );
}
