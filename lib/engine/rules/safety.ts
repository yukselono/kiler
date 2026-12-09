/** Güvenlik kuralları (SPEC §6.6). */
import { fmt } from "../format";
import { pv, type Rule, step } from "./helpers";

/**
 * CO dedektörü (ev planı). Ev içinde gaz/yakıt yakılıyorsa (gazlı ocak, kamp ocağı, kombi, soba) her senaryoda Kritik:
 * yatak bölgesi başına 1 + pişirme alanı 1 (gazlı ocak ya da kamp ocağı) + soba 1. Yoksa yatak bölgesi başına 1, "İyi olur".
 */
export const coDetector: Rule = (ctx) => {
  if (ctx.evacuation) return null;
  const zones = ctx.params.safety.coSleepingZones;
  const zonesText = `yatak bölgesi ${pv(ctx, zones, "", "safety.coSleepingZones")}`;
  if (!ctx.gasIndoors) {
    if (zones <= 0) return null;
    return {
      quantity: zones,
      priority: "iyi",
      reason: `Ev içinde gaz yakılmıyor: ${zonesText} = ${fmt(zones)} adet (önerilir).`,
      trace: [step(ctx, "Yatak bölgesi", zones, "adet", "safety.coSleepingZones"), step(ctx, "Hedef", zones, "adet")],
    };
  }
  const h = ctx.household;
  const cookingArea = h.cooking === "gas" || ctx.plan.campStove ? 1 : 0;
  const stove = h.heating === "stove" ? 1 : 0;
  const quantity = zones + cookingArea + stove;
  const sources = [
    h.cooking === "gas" ? "gazlı ocak" : null,
    ctx.plan.campStove ? "kamp ocağı" : null,
    h.heating === "combi" ? "kombi" : null,
    h.heating === "stove" ? "soba" : null,
  ].filter(Boolean);
  const parts = [zonesText, cookingArea ? "pişirme alanı 1" : null, stove ? "soba 1" : null].filter(Boolean).join(" + ");
  return {
    quantity,
    priority: "kritik",
    reason: `Ev içinde gaz yakılıyor (${sources.join(", ")}): ${parts} = ${fmt(quantity)} adet. Gaz yakılan evde CO dedektörü her senaryoda Kritik.`,
    trace: [
      step(ctx, "Yatak bölgesi", zones, "adet", "safety.coSleepingZones"),
      ...(cookingArea ? [step(ctx, "Pişirme alanı", 1, "adet")] : []),
      ...(stove ? [step(ctx, "Soba", 1, "adet")] : []),
      step(ctx, "Hedef", quantity, "adet"),
    ],
  };
};

/** Yangın söndürücü (2 kg ABC): her hane (Kritik). */
export const extinguisher: Rule = (ctx) => {
  if (ctx.evacuation) return null;
  const quantity = ctx.params.safety.fireExtinguishers;
  if (quantity <= 0) return null;
  return {
    quantity,
    priority: "kritik",
    reason: `Her hane: ${pv(ctx, quantity, "adet", "safety.fireExtinguishers")} 2 kg ABC yangın söndürücü.`,
    trace: [step(ctx, "Yangın söndürücü", quantity, "adet", "safety.fireExtinguishers")],
  };
};

/** Yangın battaniyesi: her hane (mutfak). */
export const fireBlanket: Rule = (ctx) => {
  if (ctx.evacuation) return null;
  const quantity = ctx.params.safety.fireBlankets;
  if (quantity <= 0) return null;
  return {
    quantity,
    reason: `Her hane: ${pv(ctx, quantity, "adet", "safety.fireBlankets")}, mutfakta kolay ulaşılır yerde.`,
    trace: [step(ctx, "Yangın battaniyesi", quantity, "adet", "safety.fireBlankets")],
  };
};
