/** Sabit kurallar: katalogdaki varsayılan miktar; kişi/yetişkin başı ya da yalnızca belirli koşulda. */
import type { EngineContext } from "../context";
import { fmt } from "../format";
import { ceilInt } from "../round";
import type { CatalogItemInput } from "../types";
import { defaultQuantity, type Rule, step } from "./helpers";

function fixedDraft(ctx: EngineContext, item: CatalogItemInput, why: string) {
  const quantity = defaultQuantity(item);
  return {
    quantity,
    reason: `${why}: ${fmt(quantity)} ${item.unit}.`,
    trace: [step(ctx, "Sabit miktar", quantity, item.unit)],
  };
}

export const fixed: Rule = (ctx, item) => fixedDraft(ctx, item, "Sabit öneri");

export const fixedPerPerson: Rule = (ctx, item) => {
  const per = defaultQuantity(item);
  const quantity = ceilInt(per * ctx.persons);
  if (quantity <= 0) return null;
  return {
    quantity,
    reason: `Kişi başı ${fmt(per)} ${item.unit} × ${ctx.persons} kişi = ${fmt(quantity)} ${item.unit}.`,
    trace: [step(ctx, "Kişi başı", per, item.unit), step(ctx, "Kişi", ctx.persons, "kişi"), step(ctx, "Hedef", quantity, item.unit)],
  };
};

export const fixedPerAdult: Rule = (ctx, item) => {
  const per = defaultQuantity(item);
  const quantity = ceilInt(per * ctx.adults);
  if (quantity <= 0) return null;
  return {
    quantity,
    reason: `Yetişkin başı ${fmt(per)} ${item.unit} × ${ctx.adults} yetişkin = ${fmt(quantity)} ${item.unit}.`,
    trace: [step(ctx, "Yetişkin başı", per, item.unit), step(ctx, "Yetişkin", ctx.adults, "kişi"), step(ctx, "Hedef", quantity, item.unit)],
  };
};

export const fixedWaterOutage: Rule = (ctx, item) => (ctx.waterOutage ? fixedDraft(ctx, item, "Su kesintisinde") : null);

export const fixedPowerOutage: Rule = (ctx, item) =>
  ctx.powerOutage ? fixedDraft(ctx, item, "Elektrik kesintisinde") : null;

export const fixedWinter: Rule = (ctx, item) => (ctx.winter ? fixedDraft(ctx, item, "Kış") : null);

/** Yapılacak görev: bir kez (yalnızca ev planı). */
export const todo: Rule = (ctx) => {
  if (ctx.evacuation) return null;
  return {
    quantity: 1,
    unit: "görev",
    reason: "Bir kez yapılacak hazırlık görevi.",
    trace: [step(ctx, "Görev", 1, "görev")],
  };
};
