/** Gıda kuralları (SPEC §6.2): toplam kalori kategorilere bölünür; tuz yalnızca 30+ gün planlarda. */
import type { EngineContext } from "../context";
import { capitalizeTr, fmt, pct } from "../format";
import { FOOD_SHARE_LABEL, type FoodShareKey } from "../needs";
import { ceilInt, fixFloat, roundKcal } from "../round";
import type { TraceStep } from "../types";
import { elle, pv, resultText, type Rule, step } from "./helpers";

/** "Toplam kalori: Yetişkin A 2.300 + Yetişkin B 1.800 + emzirme ek 400 = 4.500 kcal/gün × 1,1 (stres/soğuk payı) × 14 gün = 69.300 kcal." */
export function totalKcalText(ctx: EngineContext): string {
  const f = ctx.food;
  const parts = f.lines.map((l) => `${l.label} ${fmt(l.value)}${elle(ctx, l.param)}`).join(" + ");
  return (
    `Toplam kalori: ${parts} = ${fmt(f.basePerDay)} kcal/gün × ${fmt(f.stress)} (stres/soğuk payı${elle(ctx, "food.stressMultiplier")})` +
    ` × ${ctx.days} gün = ${fmt(f.total)} kcal.`
  );
}

export function kcalTrace(ctx: EngineContext): TraceStep[] {
  const f = ctx.food;
  return [
    ...f.lines.map((l) => step(ctx, l.name && l.name !== l.label ? `${l.name}: ${l.label}` : l.label, l.value, "kcal/gün", l.param)),
    step(ctx, "Günlük toplam", f.basePerDay, "kcal/gün"),
    step(ctx, "Stres / soğuk payı", f.stress, "×", "food.stressMultiplier"),
    step(ctx, "Gün", ctx.days, "gün"),
    step(ctx, "Toplam kalori", f.total, "kcal"),
  ];
}

/** Bir gıda payı kuralı: hedef = round(toplam kalori × pay), birim kcal. */
export function foodShareRule(key: FoodShareKey): Rule {
  return (ctx) => {
    const f = ctx.food;
    const share = f.shares[key];
    if (!(share > 0) || f.total <= 0) return null;
    const quantity = roundKcal(f.total * share);
    if (quantity <= 0) return null;
    const param = key === "cannedLegumes" ? undefined : `food.${f.shareSet}.${key}`;
    const base = f.baseShares[key];
    const shareText =
      key === "cannedLegumes"
        ? `${pct(share)} (vejetaryen kaydırması)`
        : fixFloat(share) === fixFloat(base)
          ? `${pct(share)}${elle(ctx, param)}`
          : `${pct(share)} (katsayı ${pct(base)}${elle(ctx, param)})`;
    const adjustments = f.adjustments.length ? ` ${f.adjustments.join(" ")}` : "";
    const reason = `${capitalizeTr(FOOD_SHARE_LABEL[key])} payı ${shareText} × ${fmt(f.total)} kcal = ${fmt(quantity)} kcal. ${totalKcalText(ctx)}${adjustments}`;
    return {
      quantity,
      unit: "kcal",
      reason,
      trace: [...kcalTrace(ctx), step(ctx, `Pay (${FOOD_SHARE_LABEL[key]})`, fixFloat(share * 100), "%", param), step(ctx, "Hedef", quantity, "kcal")],
    };
  };
}

/** Tuz: 30+ gün (döner kiler) planlarında g/kişi/gün × 2 yaş ve üstü kişi × gün. */
export const salt: Rule = (ctx) => {
  const p = ctx.params.food;
  if (ctx.days < p.rotatingPantryMinDays) return null;
  const n = ctx.personsOver2;
  const raw = fixFloat(p.saltGPerPersonDay * n * ctx.days);
  const quantity = ceilInt(raw);
  if (quantity <= 0) return null;
  return {
    quantity,
    unit: "g",
    reason: `${pv(ctx, p.saltGPerPersonDay, "g", "food.saltGPerPersonDay")} × ${n} kişi (2 yaş ve üstü) × ${ctx.days} gün ${resultText(raw, quantity, "g")} (${p.rotatingPantryMinDays} gün ve üstü planlarda temel gıda).`,
    trace: [
      step(ctx, "Tuz", p.saltGPerPersonDay, "g/kişi/gün", "food.saltGPerPersonDay"),
      step(ctx, "Kişi (2+ yaş)", n, "kişi"),
      step(ctx, "Gün", ctx.days, "gün"),
      step(ctx, "Hedef", quantity, "g"),
    ],
  };
};
