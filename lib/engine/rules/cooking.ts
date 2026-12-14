/** Pişirme kuralları (SPEC §6.4). */
import { fmt } from "../format";
import { ceilInt, fixFloat } from "../round";
import { valveLabel } from "../valve";
import { cartridgeValveNote, pv, type Rule, step } from "./helpers";
import { cartridgePack, cartridgeSize } from "./water";

/** Kamp ocağı: planda kamp ocağı varsa 1; asıl ocak bu kesintilerde çalışmıyorsa Kritik. */
export const campStove: Rule = (ctx) => {
  if (ctx.evacuation || !ctx.plan.campStove) return null;
  const quantity = ctx.params.cooking.stoves;
  if (quantity <= 0) return null;
  const critical = !ctx.primaryCookingWorks;
  const primary = ctx.household.cooking === "gas" ? "doğalgaz kesintisinde gazlı ocak" : "elektrik kesintisinde elektrikli ocak";
  return {
    quantity,
    priority: critical ? "kritik" : "onemli",
    reason: critical
      ? `Bu senaryoda ${primary} çalışmaz: kamp ocağı tek pişirme yolu (${fmt(quantity)} adet).`
      : `Yedek pişirme için ${fmt(quantity)} adet. Kartuş ve ocak valf tipi eşleşmeli.`,
    trace: [step(ctx, "Kamp ocağı", quantity, "adet", "cooking.stoves")],
    ...(ctx.stoveValve.type ? { note: `Valf tipi: ${valveLabel(ctx.stoveValve.type)}. Aldığınız kartuşlar bu tipe uymalı.` } : {}),
  };
};

/**
 * Gaz kartuşu: (taban + kişi başı × kişi) g/gün × gün ÷ kartuş boyutu. Önceliği kamp ocağınınkiyle aynı: asıl ocak bu
 * kesintilerde çalışıyorsa yedek (Önemli), çalışmıyorsa tek pişirme yolu (Kritik).
 */
export const cookingGas: Rule = (ctx, item) => {
  if (ctx.evacuation || !ctx.plan.campStove) return null;
  const c = ctx.params.cooking;
  const perDay = c.gasBaseGPerDay + c.gasPerPersonGPerDay * ctx.persons;
  const grams = fixFloat(perDay * ctx.days);
  const size = cartridgeSize(ctx, item);
  const quantity = ceilInt(grams / size.sizeG);
  if (quantity <= 0) return null;
  return {
    quantity,
    unit: "adet",
    priority: ctx.primaryCookingWorks ? "onemli" : "kritik",
    reason:
      (ctx.primaryCookingWorks ? "Yedek pişirme (asıl ocak bu senaryoda çalışır): " : "") +
      `(${pv(ctx, c.gasBaseGPerDay, "", "cooking.gasBaseGPerDay")} + ${pv(ctx, c.gasPerPersonGPerDay, "", "cooking.gasPerPersonGPerDay")} × ${ctx.persons})` +
      ` × ${ctx.days} = ${fmt(grams)} g → ${fmt(quantity)} kartuş (${fmt(size.sizeG)} g).`,
    trace: [
      step(ctx, "Taban gaz", c.gasBaseGPerDay, "g/gün", "cooking.gasBaseGPerDay"),
      step(ctx, "Kişi başı gaz", c.gasPerPersonGPerDay, "g/kişi/gün", "cooking.gasPerPersonGPerDay"),
      step(ctx, "Kişi", ctx.persons, "kişi"),
      step(ctx, "Günlük gaz", perDay, "g/gün"),
      step(ctx, "Gün", ctx.days, "gün"),
      step(ctx, "Toplam gaz", grams, "g"),
      step(ctx, "Kartuş", size.sizeG, "g", size.fromDefault ? "cooking.defaultCartridgeG" : undefined),
      step(ctx, "Hedef", quantity, "adet"),
    ],
    pack: cartridgePack(size, quantity),
    ...(cartridgeValveNote(ctx) ? { note: cartridgeValveNote(ctx) } : {}),
  };
};

/** Çakmak: evde 3, acil çantada 1. */
export const lighters: Rule = (ctx) => {
  const param = ctx.evacuation ? "cooking.bagLighters" : "cooking.lighters";
  const quantity = ctx.evacuation ? ctx.params.cooking.bagLighters : ctx.params.cooking.lighters;
  if (quantity <= 0) return null;
  return {
    quantity,
    reason: `${ctx.evacuation ? "Acil çanta" : "Ev"}: ${pv(ctx, quantity, "adet", param)}.`,
    trace: [step(ctx, "Çakmak", quantity, "adet", param)],
  };
};

/** Kibrit: yalnızca evde. */
export const matches: Rule = (ctx) => {
  if (ctx.evacuation) return null;
  const quantity = ctx.params.cooking.matchBoxes;
  if (quantity <= 0) return null;
  return {
    quantity,
    reason: `Ev: ${pv(ctx, quantity, "kutu", "cooking.matchBoxes")}.`,
    trace: [step(ctx, "Kibrit", quantity, "kutu", "cooking.matchBoxes")],
  };
};

/** Manuel konserve açacağı: evde 2, acil çantada 1 (Kritik). */
export const canOpener: Rule = (ctx) => {
  const param = ctx.evacuation ? "cooking.bagCanOpeners" : "cooking.canOpeners";
  const quantity = ctx.evacuation ? ctx.params.cooking.bagCanOpeners : ctx.params.cooking.canOpeners;
  if (quantity <= 0) return null;
  return {
    quantity,
    priority: "kritik",
    reason: `${ctx.evacuation ? "Acil çanta" : "Ev"}: ${pv(ctx, quantity, "adet", param)}. Kolay açılır kapaklı olmayan konserve varsa şart.`,
    trace: [step(ctx, "Konserve açacağı", quantity, "adet", param)],
  };
};
