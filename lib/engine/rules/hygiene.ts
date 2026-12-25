/** Hijyen kuralları (SPEC §6.3). */
import { fmt } from "../format";
import { ceilInt, fixFloat, roundUp } from "../round";
import { pv, resultText, type Rule, step } from "./helpers";

/** Tuvalet kâğıdı: rulo/kişi/gün × tüm kişiler × gün. */
export const toiletPaper: Rule = (ctx) => {
  const rate = ctx.params.hygiene.toiletPaperRollsPerPersonDay;
  const raw = fixFloat(rate * ctx.persons * ctx.days);
  const quantity = ceilInt(raw);
  if (quantity <= 0) return null;
  return {
    quantity,
    unit: "rulo",
    reason: `${pv(ctx, rate, "rulo", "hygiene.toiletPaperRollsPerPersonDay")} × ${ctx.persons} kişi × ${ctx.days} gün ${resultText(raw, quantity, "rulo")}.`,
    trace: [
      step(ctx, "Tuvalet kâğıdı", rate, "rulo/kişi/gün", "hygiene.toiletPaperRollsPerPersonDay"),
      step(ctx, "Kişi", ctx.persons, "kişi"),
      step(ctx, "Gün", ctx.days, "gün"),
      step(ctx, "Hedef", quantity, "rulo"),
    ],
  };
};

/** Islak mendil (genel): su kesintisinde ya da evden çıkışta adet/kişi/gün × kişi × gün. */
export const wetWipes: Rule = (ctx) => {
  if (!ctx.waterOutage && !ctx.evacuation) return null;
  const rate = ctx.params.hygiene.wetWipesPerPersonDay;
  const quantity = ceilInt(rate * ctx.persons * ctx.waterDays);
  if (quantity <= 0) return null;
  const why = ctx.evacuation ? "Evden çıkış" : "Su kesintisi";
  return {
    quantity,
    unit: "adet",
    reason: `${why}: ${pv(ctx, rate, "adet", "hygiene.wetWipesPerPersonDay")} × ${ctx.persons} kişi × ${ctx.waterDays} gün = ${fmt(quantity)} adet.`,
    trace: [
      step(ctx, "Islak mendil", rate, "adet/kişi/gün", "hygiene.wetWipesPerPersonDay"),
      step(ctx, "Kişi", ctx.persons, "kişi"),
      step(ctx, "Gün", ctx.waterDays, "gün"),
      step(ctx, "Hedef", quantity, "adet"),
    ],
  };
};

/** Acil tuvalet, topaklaşan kedi kumu: yalnızca su kesintisinde (evde). kg, 0,1'e yukarı. */
export const catLitter: Rule = (ctx) => {
  if (!ctx.waterOutage || ctx.evacuation) return null;
  const rate = ctx.params.hygiene.catLitterKgPerPersonDay;
  const raw = fixFloat(rate * ctx.persons * ctx.waterDays);
  const quantity = roundUp(raw, 0.1);
  if (quantity <= 0) return null;
  return {
    quantity,
    unit: "kg",
    reason: `Su kesintisi (acil tuvalet): ${pv(ctx, rate, "kg", "hygiene.catLitterKgPerPersonDay")} × ${ctx.persons} kişi × ${ctx.waterDays} gün ${resultText(raw, quantity, "kg")}.`,
    trace: [
      step(ctx, "Kedi kumu", rate, "kg/kişi/gün", "hygiene.catLitterKgPerPersonDay"),
      step(ctx, "Kişi", ctx.persons, "kişi"),
      step(ctx, "Gün", ctx.waterDays, "gün"),
      step(ctx, "Hedef", quantity, "kg"),
    ],
  };
};

/** Acil tuvalet, kalın çöp poşeti: su kesintisinde ya da evden çıkışta. */
export const garbageBags: Rule = (ctx) => {
  if (!ctx.waterOutage && !ctx.evacuation) return null;
  const rate = ctx.params.hygiene.garbageBagsPerPersonDay;
  const raw = fixFloat(rate * ctx.persons * ctx.waterDays);
  const quantity = ceilInt(raw);
  if (quantity <= 0) return null;
  const why = ctx.evacuation ? "Evden çıkış" : "Su kesintisi (acil tuvalet)";
  return {
    quantity,
    unit: "adet",
    reason: `${why}: ${pv(ctx, rate, "adet", "hygiene.garbageBagsPerPersonDay")} × ${ctx.persons} kişi × ${ctx.waterDays} gün ${resultText(raw, quantity, "adet")}.`,
    trace: [
      step(ctx, "Çöp poşeti", rate, "adet/kişi/gün", "hygiene.garbageBagsPerPersonDay"),
      step(ctx, "Kişi", ctx.persons, "kişi"),
      step(ctx, "Gün", ctx.waterDays, "gün"),
      step(ctx, "Hedef", quantity, "adet"),
    ],
  };
};

/** El dezenfektanı / kolonya: ml/kişi/14 gün × kişi × gün/14. */
export const sanitizer: Rule = (ctx) => {
  const rate = ctx.params.hygiene.sanitizerMlPerPersonPer14Days;
  const raw = fixFloat((rate * ctx.persons * ctx.days) / 14);
  const quantity = ceilInt(raw);
  if (quantity <= 0) return null;
  return {
    quantity,
    unit: "ml",
    reason: `${pv(ctx, rate, "ml", "hygiene.sanitizerMlPerPersonPer14Days")} × ${ctx.persons} kişi × ${ctx.days}/14 gün ${resultText(raw, quantity, "ml")}.`,
    trace: [
      step(ctx, "Dezenfektan", rate, "ml/kişi/14 gün", "hygiene.sanitizerMlPerPersonPer14Days"),
      step(ctx, "Kişi", ctx.persons, "kişi"),
      step(ctx, "Gün", ctx.days, "gün"),
      step(ctx, "Hedef", quantity, "ml"),
    ],
  };
};

/** Hijyenik ped: hamile olmayan 12–50 yaş kadın başına ⌈gün / döngü⌉ × adet/dönem. */
export const pads: Rule = (ctx) => {
  const h = ctx.params.hygiene;
  const women = ctx.people.filter(
    (pc) =>
      pc.person.sex === "female" && pc.years >= h.menstruationMinAge && pc.years <= h.menstruationMaxAge && !pc.pregnant,
  );
  if (women.length === 0 || ctx.days <= 0) return null;
  const cycles = ceilInt(ctx.days / h.cycleDays);
  const quantity = ceilInt(women.length * cycles * h.padsPerCycle);
  if (quantity <= 0) return null;
  return {
    quantity,
    unit: "adet",
    reason: `${women.length} kişi (${h.menstruationMinAge}–${h.menstruationMaxAge} yaş, hamile değil) × ${cycles} adet dönemi (${ctx.days} gün ÷ ${pv(ctx, h.cycleDays, "gün", "hygiene.cycleDays")}, yukarı yuvarlanmış) × ${pv(ctx, h.padsPerCycle, "adet", "hygiene.padsPerCycle")} = ${fmt(quantity)} adet.`,
    trace: [
      step(ctx, "Kişi", women.length, "kişi"),
      step(ctx, "Dönem", cycles, "dönem", "hygiene.cycleDays"),
      step(ctx, "Ped", h.padsPerCycle, "adet/dönem", "hygiene.padsPerCycle"),
      step(ctx, "Hedef", quantity, "adet"),
    ],
  };
};
