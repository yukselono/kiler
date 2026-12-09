/**
 * Tarif kartı: stokta olan / eksik malzemeler, pişirme ve su ihtiyacı, kısa adımlar (açılır).
 * Sunucu ve istemci bileşenlerinde kullanılabilir (durumsuz).
 */
import { CircleCheck, CircleDashed, Clock, Droplet, Flame, FlameKindling, Users } from "lucide-react";
import type { RecipeCooking, RecipeWater } from "@/data/recipes.tr";
import { formatLotDate } from "@/lib/dates";
import type { RankedRecipe } from "@/lib/recipes/rank";
import { cn } from "@/lib/utils";

export const COOKING_LABEL: Record<RecipeCooking, string> = { none: "Pişirmesiz", fuel: "Ocak gerekir" };
export const WATER_LABEL: Record<RecipeWater, string> = { none: "Su gerekmez", low: "Az su", normal: "Su gerekir" };

function daysText(daysLeft: number | null): string | null {
  if (daysLeft == null) return null;
  if (daysLeft < 0) return "tavsiye tarihi geçti";
  if (daysLeft === 0) return "bugün";
  return `${daysLeft} gün`;
}

export function RecipeMeta({ cooking, water, minutes, servings }: { cooking: RecipeCooking; water: RecipeWater; minutes?: number; servings?: number }) {
  const chip = "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs";
  return (
    <div className="flex flex-wrap gap-1.5">
      <span className={chip}>
        {cooking === "none" ? <FlameKindling className="size-3.5" aria-hidden /> : <Flame className="size-3.5" aria-hidden />}
        {COOKING_LABEL[cooking]}
      </span>
      <span className={chip}>
        <Droplet className="size-3.5" aria-hidden />
        {WATER_LABEL[water]}
      </span>
      {minutes ? (
        <span className={chip}>
          <Clock className="size-3.5" aria-hidden />~{minutes} dk
        </span>
      ) : null}
      {servings ? (
        <span className={chip}>
          <Users className="size-3.5" aria-hidden />
          {servings} kişilik
        </span>
      ) : null}
    </div>
  );
}

export function RecipeCard({ r, compact = false, className }: { r: RankedRecipe; compact?: boolean; className?: string }) {
  const { recipe } = r;
  return (
    <article className={cn("space-y-3 rounded-2xl border bg-card p-4", className)} aria-labelledby={`tarif-${recipe.id}`}>
      <div className="space-y-1.5">
        <h3 id={`tarif-${recipe.id}`} className="font-semibold">
          {recipe.name}
        </h3>
        <RecipeMeta cooking={recipe.cooking} water={recipe.water} minutes={compact ? undefined : recipe.minutes} servings={compact ? undefined : recipe.servings} />
      </div>

      <ul className="space-y-1 text-sm">
        {r.matched.map((m) => {
          const when = daysText(m.daysLeft);
          return (
            <li key={m.ingredient.key} className="flex items-start gap-2">
              <CircleCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
              <span className="min-w-0">
                <span className="sr-only">Stokta: </span>
                {m.ingredient.label} <span className="text-muted-foreground">({m.ingredient.amount})</span>
                <span className="block text-xs text-muted-foreground">
                  {m.lot.title}
                  {m.generic ? " · türünü kontrol edin" : ""}
                  {m.lot.expiry && m.daysLeft != null && m.daysLeft <= 60 ? ` · son gün ${formatLotDate(m.lot.expiry)}${when ? ` (${when})` : ""}` : ""}
                </span>
              </span>
            </li>
          );
        })}
        {r.missing.map((ing) => (
          <li key={ing.key} className="flex items-start gap-2">
            <CircleDashed className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
            <span>
              <span className="font-medium">Eksik:</span> {ing.label} <span className="text-muted-foreground">({ing.amount})</span>
            </span>
          </li>
        ))}
      </ul>

      {compact ? null : (
        <>
          {recipe.extras.length ? <p className="text-xs text-muted-foreground">Varsa: {recipe.extras.join(" · ")}</p> : null}
          <details className="group rounded-xl border">
            <summary className="flex min-h-12 cursor-pointer items-center px-3 text-sm font-medium">Nasıl yapılır?</summary>
            <ol className="list-decimal space-y-1 px-3 pb-3 pl-8 text-sm">
              {recipe.steps.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ol>
          </details>
        </>
      )}
    </article>
  );
}
