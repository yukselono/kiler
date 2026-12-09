/** Sağlık kuralları. Uygulama ilaç adı ya da doz tutmaz; yalnızca "var/yok" ve tarih takibi (SPEC §5.1, §16). */
import type { EngineContext } from "../context";
import { fmt } from "../format";
import { MASK_MIN_YEARS } from "../needs";
import { ceilInt, fixFloat } from "../round";
import { pv, resultText, type Rule, step } from "./helpers";

/** FFP2 maske: adet/kişi/gün × 2 yaş ve üstü kişi × gün. */
export const masks: Rule = (ctx) => {
  const rate = ctx.params.hygiene.masksPerPersonDay;
  const n = ctx.people.filter((pc) => pc.years >= MASK_MIN_YEARS).length;
  const raw = fixFloat(rate * n * ctx.days);
  const quantity = ceilInt(raw);
  if (quantity <= 0) return null;
  return {
    quantity,
    unit: "adet",
    reason: `${pv(ctx, rate, "adet", "hygiene.masksPerPersonDay")} × ${n} kişi (2 yaş ve üstü) × ${ctx.days} gün ${resultText(raw, quantity, "adet")}.`,
    trace: [
      step(ctx, "Maske", rate, "adet/kişi/gün", "hygiene.masksPerPersonDay"),
      step(ctx, "Kişi (2+ yaş)", n, "kişi"),
      step(ctx, "Gün", ctx.days, "gün"),
      step(ctx, "Hedef", quantity, "adet"),
    ],
  };
};

function medsPeople(ctx: EngineContext) {
  return ctx.people.filter((pc) => pc.person.hasRegularMeds);
}

/** Düzenli ilaç yedeği: düzenli ilaç kullanan kişi sayısı kadar ("Doktora sor"). */
export const regularMeds: Rule = (ctx) => {
  const n = medsPeople(ctx).length;
  if (n === 0) return null;
  return {
    quantity: n,
    priority: "doktora",
    reason: `Düzenli ilaç kullanan ${fmt(n)} kişi: kişi başına yedek. Miktarı ve yedek planını doktorunuzla konuşun.`,
    trace: [step(ctx, "Düzenli ilaç kullanan", n, "kişi"), step(ctx, "Hedef", n, "kutu")],
    note: "Uygulama ilaç adı ya da doz tutmaz; yalnızca tarih takip edilir.",
  };
};

/** Görev: düzenli ilaç yedek planını doktorla konuş. */
export const todoRegularMeds: Rule = (ctx) => {
  if (ctx.evacuation || medsPeople(ctx).length === 0) return null;
  return {
    quantity: 1,
    unit: "görev",
    reason: "Hanede düzenli ilaç kullanan var: yedek planını doktorunuzla konuşun.",
    trace: [step(ctx, "Görev", 1, "görev")],
  };
};
