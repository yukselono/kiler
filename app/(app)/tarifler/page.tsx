import { ArrowLeft, Check, ChefHat } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/app/page-header";
import { RecipeCard } from "@/components/recipes/recipe-card";
import { Button } from "@/components/ui/button";
import { RECIPES } from "@/data/recipes.tr";
import { requireMember } from "@/lib/dal";
import { todayInTz } from "@/lib/dates";
import { db } from "@/lib/db/client";
import { rankRecipes } from "@/lib/recipes/rank";
import { pantryLots } from "@/lib/services/recipes";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Bu hafta ne pişirsek?" };

const flag = (v: string | string[] | undefined) => v === "1";

function FilterLink({ active, href, children }: { active: boolean; href: string; children: string }) {
  return (
    <Link
      href={href}
      scroll={false}
      className={cn(
        "inline-flex min-h-11 items-center gap-1.5 rounded-full border px-4 text-sm font-medium",
        active ? "border-primary bg-primary text-primary-foreground" : "bg-background hover:bg-muted",
      )}
    >
      {active ? <Check className="size-4" aria-hidden /> : null}
      {children}
      <span className="sr-only">{active ? " (filtre açık)" : " (filtre kapalı)"}</span>
    </Link>
  );
}

export default async function RecipesPage({ searchParams }: PageProps<"/tarifler">) {
  const ctx = await requireMember("/tarifler");
  const sp = await searchParams;
  const noCook = flag(sp.pisirmesiz);
  const lowWater = flag(sp.azsu);
  const today = todayInTz(ctx.household.timezone);
  const lots = await pantryLots(db, ctx.householdId, today);
  const ranked = rankRecipes(RECIPES, lots, today, { noCook, lowWater });

  const href = (next: { noCook: boolean; lowWater: boolean }) => {
    const q = new URLSearchParams();
    if (next.noCook) q.set("pisirmesiz", "1");
    if (next.lowWater) q.set("azsu", "1");
    const s = q.toString();
    return s ? `/tarifler?${s}` : "/tarifler";
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Bu hafta ne pişirsek?"
        description="Kilerdeki ürünlerle yapılabilen basit tarifler. Tarihi yaklaşan ürünleri kullananlar önce gelir; böylece stok yenilenirken israf olmaz."
        action={
          <Button asChild variant="ghost" className="h-11 px-2">
            <Link href="/pano">
              <ArrowLeft /> Pano
            </Link>
          </Button>
        }
      />

      <nav aria-label="Tarif filtreleri" className="flex flex-wrap gap-2">
        <FilterLink active={noCook} href={href({ noCook: !noCook, lowWater })}>
          Pişirmesiz
        </FilterLink>
        <FilterLink active={lowWater} href={href({ noCook, lowWater: !lowWater })}>
          Az su
        </FilterLink>
      </nav>

      {ranked.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed p-8 text-center">
          <ChefHat className="size-8 text-muted-foreground" aria-hidden />
          <p className="font-medium">{lots.length ? "Bu filtrelerle uygun tarif bulunamadı." : "Stokta gıda görünmüyor."}</p>
          <p className="text-sm text-muted-foreground">
            {lots.length ? "Filtreleri kaldırmayı deneyin." : "Kuru gıda, konserve ve kahvaltılıkları envantere ekleyince öneriler burada görünür."}
          </p>
        </div>
      ) : (
        <ul className="space-y-3" aria-label="Önerilen tarifler">
          {ranked.map((r) => (
            <li key={r.recipe.id}>
              <RecipeCard r={r} />
            </li>
          ))}
        </ul>
      )}

      <p className="text-xs text-muted-foreground">
        Ürün adı girilmemiş lotlar (ör. yalnızca &quot;Kuru baklagil&quot;) olası eşleşme sayılır. Tarihi geçmiş STT/SKT ürünleri önerilmez; tavsiye
        tarihi (TETT) geçmiş ürünleri koklayıp bakarak kullanın.
      </p>
    </div>
  );
}
