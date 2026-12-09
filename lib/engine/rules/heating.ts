/** Isınma ve evden çıkış kuralları (SPEC §6.6). */
import { fmt } from "../format";
import type { EngineContext } from "../context";
import { ceilInt } from "../round";
import { pv, type Rule, step } from "./helpers";

function heatingLossText(ctx: EngineContext): string {
  const h = ctx.household.heating;
  const name = h === "combi" ? "kombi" : h === "central" ? "merkezi kazan" : h === "electric" ? "elektrikli ısıtıcı" : "soba";
  const cause =
    ctx.powerOutage && (h === "combi" || h === "central" || h === "electric") ? "elektrik kesintisinde" : "doğalgaz kesintisinde";
  return `Kış ve ${cause} ${name} çalışmaz`;
}

/** Ev planında kış + ısınma kaybı */
function coldHome(ctx: EngineContext): boolean {
  return !ctx.evacuation && ctx.winter && ctx.heatingLoss;
}

/** Kalın battaniye / uyku tulumu: kişi başı (2 yaş ve üstü; bebekte TOG'lu uyku tulumu). */
export const blankets: Rule = (ctx) => {
  if (!coldHome(ctx)) return null;
  const per = ctx.params.heating.blanketsPerPerson;
  const n = ctx.personsOver2;
  const quantity = ceilInt(per * n);
  if (quantity <= 0) return null;
  return {
    quantity,
    priority: "kritik",
    reason: `${heatingLossText(ctx)}: ${pv(ctx, per, "adet", "heating.blanketsPerPerson")} × ${n} kişi (2 yaş ve üstü) = ${fmt(quantity)} adet. Bebeğe battaniye değil, TOG'lu uyku tulumu.`,
    trace: [
      step(ctx, "Kişi başı", per, "adet", "heating.blanketsPerPerson"),
      step(ctx, "Kişi (2+ yaş)", n, "kişi"),
      step(ctx, "Hedef", quantity, "adet"),
    ],
  };
};

/** Termal içlik: kış + ısınma kaybında 2 yaş ve üstü kişi başı 1 takım. */
export const thermal: Rule = (ctx) => {
  if (!coldHome(ctx)) return null;
  const quantity = ctx.personsOver2;
  if (quantity <= 0) return null;
  return {
    quantity,
    reason: `${heatingLossText(ctx)}: 2 yaş ve üstü kişi başı 1 takım = ${fmt(quantity)} takım.`,
    trace: [step(ctx, "Kişi (2+ yaş)", quantity, "kişi"), step(ctx, "Hedef", quantity, "takım")],
  };
};

/** Yün çorap ve bere: evde kış + ısınma kaybında, çantada kışın; kişi başı 1 takım. */
export const wool: Rule = (ctx) => {
  const applies = ctx.evacuation ? ctx.winter : coldHome(ctx);
  if (!applies) return null;
  const quantity = ctx.persons;
  if (quantity <= 0) return null;
  const why = ctx.evacuation ? "Kış, acil çanta" : heatingLossText(ctx);
  return {
    quantity,
    reason: `${why}: kişi başı 1 takım × ${ctx.persons} kişi = ${fmt(quantity)} takım.`,
    trace: [step(ctx, "Kişi", ctx.persons, "kişi"), step(ctx, "Hedef", quantity, "takım")],
  };
};

/** Termal (alüminyum) battaniye: acil çantada kişi başı 1. */
export const evacThermalBlanket: Rule = (ctx) => {
  if (!ctx.evacuation || ctx.persons <= 0) return null;
  return {
    quantity: ctx.persons,
    reason: `Acil çanta: kişi başı 1 × ${ctx.persons} kişi = ${fmt(ctx.persons)} adet.`,
    trace: [step(ctx, "Kişi", ctx.persons, "kişi"), step(ctx, "Hedef", ctx.persons, "adet")],
  };
};

/** Acil çanta (sırt çantası): yetişkin başı 1, en az 1. */
export const evacBag: Rule = (ctx) => {
  if (!ctx.evacuation) return null;
  const quantity = Math.max(1, ctx.adults);
  return {
    quantity,
    priority: "kritik",
    reason: `Yetişkin başı 1 sırt çantası (en az 1): ${fmt(quantity)} adet. 72 saatlik su, atıştırmalık, ilaç, bez ve mama, belgeler, powerbank, fener.`,
    trace: [step(ctx, "Yetişkin", ctx.adults, "kişi"), step(ctx, "Hedef", quantity, "adet")],
  };
};
