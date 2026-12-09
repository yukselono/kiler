/**
 * Evcil hayvan maması (SPEC §5.1): hedef = Σ günlük mama (g) × gün, türe göre ayrı kalem (kg, 0,1'e yukarı).
 * Kedi ve köpek kuru maması ayrı; diğer türler (kuş, tavşan…) genel "evcil hayvan maması" kaleminde.
 * Suyu içme suyu hedefine eklenir (bkz. water.ts).
 */
import { normalizeTr } from "@/lib/dates";
import type { EngineContext } from "../context";
import { fmt } from "../format";
import { fixFloat, roundUp } from "../round";
import type { PetInput } from "../types";
import { type Rule, step } from "./helpers";

export type PetFoodKind = "cat" | "dog" | "other";

export const PET_FOOD_RULE_KEY: Record<PetFoodKind, string> = {
  cat: "pets.food_cat",
  dog: "pets.food_dog",
  other: "pets.food_other",
};

const KIND_LABEL: Record<PetFoodKind, string> = { cat: "kedi", dog: "köpek", other: "evcil hayvan" };

/** Serbest metin tür → mama kalemi: "Kedi", "kedi", "cat" → cat; "Köpek", "dog" → dog; diğerleri → other. */
export function petFoodKind(species: string | null | undefined): PetFoodKind {
  const s = normalizeTr(species ?? "");
  if (/\b(kedi|cat|yavru kedi)\b/.test(s) || s.startsWith("kedi")) return "cat";
  if (/\b(kopek|dog|yavru kopek)\b/.test(s) || s.startsWith("kopek")) return "dog";
  return "other";
}

export function petName(p: PetInput): string {
  return p.name?.trim() || p.species;
}

/** Bu türün maması için hedef kuralı. Mama girilmemiş (0 g) hayvanlar sayılmaz. */
export function petFoodRule(kind: PetFoodKind): Rule {
  return (ctx: EngineContext) => {
    const pets = ctx.pets.filter((p) => p.foodGPerDay > 0 && petFoodKind(p.species) === kind);
    if (!pets.length || ctx.days <= 0) return null;
    const perDay = fixFloat(pets.reduce((s, p) => s + p.foodGPerDay, 0));
    const grams = fixFloat(perDay * ctx.days);
    const quantity = roundUp(grams / 1000, 0.1);
    if (!(quantity > 0)) return null;
    const parts = pets
      .map((p) => {
        const name = petName(p);
        const species = normalizeTr(name) === normalizeTr(p.species) ? "" : ` (${p.species.toLocaleLowerCase("tr-TR")})`;
        return `${name}${species} ${fmt(p.foodGPerDay)} g`;
      })
      .join(" + ");
    const perDayText = pets.length > 1 ? ` = ${fmt(perDay)} g/gün` : "/gün";
    const kg = fixFloat(grams / 1000);
    const result = kg === quantity ? `${fmt(grams)} g = ${fmt(quantity)} kg` : `${fmt(grams)} g → ${fmt(quantity)} kg`;
    return {
      quantity,
      unit: "kg",
      reason: `${parts}${perDayText} × ${ctx.days} gün = ${result} ${KIND_LABEL[kind]} maması. Günlük miktar Ayarlar → Kişiler'deki evcil hayvan kaydından gelir.`,
      trace: [
        ...pets.map((p) => step(ctx, `${petName(p)}: mama`, p.foodGPerDay, "g/gün")),
        ...(pets.length > 1 ? [step(ctx, "Günlük toplam", perDay, "g/gün")] : []),
        step(ctx, "Gün", ctx.days, "gün"),
        step(ctx, "Toplam", grams, "g"),
        step(ctx, "Hedef", quantity, "kg"),
      ],
    };
  };
}
