/** Pano: "Bu hafta ne pişirsek?" kartı (en iyi 2 tarif, tarihi yaklaşanları kullananlar önce). */
import { ArrowRight, ChefHat } from "lucide-react";
import Link from "next/link";
import { RecipeCard } from "@/components/recipes/recipe-card";
import type { RankedRecipe } from "@/lib/recipes/rank";

export function RecipeSuggestions({ recipes }: { recipes: RankedRecipe[] }) {
  return (
    <section className="space-y-3 rounded-2xl border bg-card p-4" aria-labelledby="ne-pisirsek">
      <div className="flex items-center justify-between gap-2">
        <h2 id="ne-pisirsek" className="flex items-center gap-2 font-semibold">
          <ChefHat className="size-5" aria-hidden />
          Bu hafta ne pişirsek?
        </h2>
        <Link href="/tarifler" className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-primary">
          Tüm tarifler <ArrowRight className="size-4" aria-hidden />
        </Link>
      </div>
      {recipes.length === 0 ? (
        <p className="text-sm text-muted-foreground">Kuru gıda ve konserveler envantere eklenince kilerdeki ürünlerle yapılabilecek tarifler burada görünür.</p>
      ) : (
        <ul className="space-y-2">
          {recipes.map((r) => (
            <li key={r.recipe.id}>
              <Link href="/tarifler" className="block rounded-2xl focus-visible:outline-2 focus-visible:outline-ring">
                <RecipeCard r={r} compact className="bg-background p-3 hover:bg-muted/40" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
