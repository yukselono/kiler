/** Su kuralları (SPEC §6.1, §5.2 uzun süreler). */
import type { EngineContext } from "../context";
import { fmt } from "../format";
import { ceilInt, fixFloat } from "../round";
import { convertUnit } from "../units";
import type { CatalogItemInput, PackInfo } from "../types";
import { cartridgeValveNote, elle, pv, resultText, type Rule, step } from "./helpers";

/** İçme + yemek suyu: kişi satırları × sıcak hava çarpanı × min(gün, tavan). Ev ve çanta planları. */
export const drinkingWater: Rule = (ctx) => {
  const w = ctx.water;
  if (w.perDayBase <= 0 || w.storedDays <= 0) return null;
  const quantity = ceilInt(w.storedLitresRaw);
  const capped = w.remainingDays > 0;

  const parts = w.lines.map((l) => `${l.label} ${pv(ctx, l.value, "L", l.param)}`).join(" + ");
  const who = ctx.pets.some((p) => p.waterLPerDay > 0)
    ? `${ctx.persons} kişi + ${ctx.pets.filter((p) => p.waterLPerDay > 0).length} evcil hayvan`
    : `${ctx.persons} kişi`;
  const heat = w.heat !== 1 ? ` × ${fmt(w.heat)} (sıcak hava${elle(ctx, "water.heatMultiplier")})` : "";
  const daysText = capped
    ? `${w.storedDays} gün (depolanan su tavanı${elle(ctx, "water.storedDaysCap")}; plan ${ctx.days} gün)`
    : ctx.waterDays < ctx.days
      ? `${w.storedDays} gün (seçtiğiniz riskler suyu daha uzun kesmez; plan ${ctx.days} gün)`
      : `${w.storedDays} gün`;
  const reason = `${who}: ${parts} = ${fmt(w.perDayBase)} L/gün${heat} × ${daysText} ${resultText(w.storedLitresRaw, quantity, "L")}`;

  const trace = [
    ...w.lines.map((l) => step(ctx, l.name ? `${l.name}: ${l.label}` : l.label, l.value, "L/gün", l.param)),
    step(ctx, "Günlük toplam", w.perDayBase, "L/gün"),
    ...(w.heat !== 1 ? [step(ctx, "Sıcak hava çarpanı (yaz)", w.heat, "×", "water.heatMultiplier")] : []),
    step(ctx, capped ? "Depolanan gün (tavan)" : "Gün", w.storedDays, "gün", capped ? "water.storedDaysCap" : undefined),
    step(ctx, "Hedef", quantity, "L"),
  ];
  return { quantity, unit: "L", priority: "kritik", reason, trace };
};

/** Hijyen suyu (depolanan kısım): yalnızca su kesintisinde, evden çıkışta değil. */
export const hygieneWater: Rule = (ctx) => {
  if (!ctx.waterOutage || ctx.evacuation) return null;
  const p = ctx.params.water;
  const days = ctx.water.storedDays;
  const raw = fixFloat(p.hygieneLPerPersonDay * ctx.persons * days * p.hygieneStoredRatio);
  const quantity = ceilInt(raw);
  if (quantity <= 0) return null;
  const daysText = ctx.water.remainingDays > 0 ? `${days} gün (depolanan su tavanı)` : `${days} gün`;
  const reason =
    `${pv(ctx, p.hygieneLPerPersonDay, "L", "water.hygieneLPerPersonDay")} × ${ctx.persons} kişi × ${daysText} × ` +
    `${fmt(p.hygieneStoredRatio)} (depolanan pay${elle(ctx, "water.hygieneStoredRatio")}) ${resultText(raw, quantity, "L")}. ` +
    `Kalanı kesinti başında küvet ve kovaları doldurarak karşılanır.`;
  const trace = [
    step(ctx, "Hijyen suyu", p.hygieneLPerPersonDay, "L/kişi/gün", "water.hygieneLPerPersonDay"),
    step(ctx, "Kişi", ctx.persons, "kişi"),
    step(ctx, "Gün", days, "gün", ctx.water.remainingDays > 0 ? "water.storedDaysCap" : undefined),
    step(ctx, "Depolanan pay", p.hygieneStoredRatio, "×", "water.hygieneStoredRatio"),
    step(ctx, "Hedef", quantity, "L"),
  ];
  return { quantity, unit: "L", reason, trace };
};

/** Depolanan su tavanını aşan günler (yalnızca ev planı). */
function beyondCap(ctx: EngineContext): { days: number; litres: number; text: string } | null {
  const w = ctx.water;
  if (ctx.evacuation || w.remainingDays <= 0 || w.remainingLitres <= 0) return null;
  const heat = w.heat !== 1 ? ` (sıcak hava × ${fmt(w.heat)} dahil)` : "";
  return {
    days: w.remainingDays,
    litres: w.remainingLitres,
    text: `Depolanan su tavanını (${w.storedDays} gün${elle(ctx, "water.storedDaysCap")}) aşan ${w.remainingDays} gün: ${fmt(w.perDay)} L/gün${heat} × ${w.remainingDays} gün = ${fmt(w.remainingLitres)} L`,
  };
}

function beyondCapTrace(ctx: EngineContext) {
  return [
    step(ctx, "Günlük içme suyu", ctx.water.perDay, "L/gün"),
    step(ctx, "Tavanı aşan gün", ctx.water.remainingDays, "gün", "water.storedDaysCap"),
    step(ctx, "Arıtılacak su", ctx.water.remainingLitres, "L"),
  ];
}

/** Arıtma tableti: tavanı aşan litre × tablet/L. Acil çantada sabit yedek. */
export const purificationTablets: Rule = (ctx) => {
  const p = ctx.params.water;
  if (ctx.evacuation) {
    const quantity = ceilInt(p.bagPurificationTablets);
    if (quantity <= 0) return null;
    return {
      quantity,
      unit: "adet",
      reason: `Acil çantada yedek: ${pv(ctx, quantity, "tablet", "water.bagPurificationTablets")} (temiz su bulunamazsa).`,
      trace: [step(ctx, "Çanta yedeği", quantity, "adet", "water.bagPurificationTablets")],
    };
  }
  const beyond = beyondCap(ctx);
  if (!beyond) return null;
  const raw = fixFloat(beyond.litres * p.purificationTabletsPerL);
  const quantity = ceilInt(raw);
  if (quantity <= 0) return null;
  return {
    quantity,
    unit: "adet",
    reason: `${beyond.text} × ${pv(ctx, p.purificationTabletsPerL, "tablet/L", "water.purificationTabletsPerL")} ${resultText(raw, quantity, "adet")}.`,
    trace: [
      ...beyondCapTrace(ctx),
      step(ctx, "Tablet", p.purificationTabletsPerL, "adet/L", "water.purificationTabletsPerL"),
      step(ctx, "Hedef", quantity, "adet"),
    ],
  };
};

/** Taşınabilir su filtresi: tavanı aşan günler için 1 adet. */
export const waterFilter: Rule = (ctx) => {
  const beyond = beyondCap(ctx);
  if (!beyond) return null;
  return {
    quantity: 1,
    unit: "adet",
    reason: `${beyond.text}: bu süre için 1 taşınabilir filtre.`,
    trace: [...beyondCapTrace(ctx), step(ctx, "Hedef", 1, "adet")],
  };
};

/** Kokusuz çamaşır suyu: tavanı aşan litre × ml/L. */
export const bleach: Rule = (ctx) => {
  const beyond = beyondCap(ctx);
  if (!beyond) return null;
  const p = ctx.params.water;
  const raw = fixFloat(beyond.litres * p.bleachMlPerL);
  const quantity = ceilInt(raw);
  if (quantity <= 0) return null;
  return {
    quantity,
    unit: "ml",
    reason: `${beyond.text} × ${pv(ctx, p.bleachMlPerL, "ml/L", "water.bleachMlPerL")} ${resultText(raw, quantity, "ml")}. Doz için ambalajdaki içme suyu talimatına uyun.`,
    trace: [
      ...beyondCapTrace(ctx),
      step(ctx, "Çamaşır suyu", p.bleachMlPerL, "ml/L", "water.bleachMlPerL"),
      step(ctx, "Hedef", quantity, "ml"),
    ],
  };
};

/**
 * Gaz kartuşu boyutu (g): kalemin tercih edilen paketi → kamp ocağı kartuşunun tercih edilen paketi →
 * kalemin katalog paketi → kamp ocağı kartuşunun katalog paketi → `cooking.defaultCartridgeG`.
 */
export interface CartridgeSize {
  sizeG: number;
  productName?: string;
  /** Boyut `cooking.defaultCartridgeG` katsayısından geldi */
  fromDefault?: boolean;
}

export function cartridgeSize(ctx: EngineContext, item: CatalogItemInput): CartridgeSize {
  const asGrams = (size?: number | null, unit?: string | null, name?: string): CartridgeSize | null => {
    if (!size || size <= 0 || !unit) return null;
    const g = convertUnit(size, unit, "g", ctx.params.energy.nominalVoltage);
    if (!g || g <= 0) return null;
    return name ? { sizeG: g, productName: name } : { sizeG: g };
  };
  const gasItem = ctx.catalogAll.find((i) => i.ruleKey === "cooking.gas");
  const own = ctx.preferredPacks[item.slug];
  const gasPref = gasItem && gasItem.slug !== item.slug ? ctx.preferredPacks[gasItem.slug] : undefined;
  return (
    asGrams(own?.size, own?.unit, own?.name) ??
    asGrams(gasPref?.size, gasPref?.unit, gasPref?.name) ??
    asGrams(item.packSize, item.packUnit) ??
    asGrams(gasItem?.packSize, gasItem?.packUnit) ?? { sizeG: ctx.params.cooking.defaultCartridgeG, fromDefault: true }
  );
}

export function cartridgePack(size: CartridgeSize, count: number): PackInfo {
  const pack: PackInfo = { size: size.sizeG, unit: "g", count };
  if (size.productName) pack.productName = size.productName;
  return pack;
}

/** Kaynatma için ek gaz: tavanı aşan litre × g/L ÷ kartuş (yalnızca kamp ocağı varsa). */
export const boilGas: Rule = (ctx, item) => {
  if (!ctx.plan.campStove) return null;
  const beyond = beyondCap(ctx);
  if (!beyond) return null;
  const p = ctx.params.water;
  const grams = fixFloat(beyond.litres * p.boilGasGPerL);
  const size = cartridgeSize(ctx, item);
  const quantity = ceilInt(grams / size.sizeG);
  if (quantity <= 0) return null;
  return {
    quantity,
    unit: "adet",
    reason: `${beyond.text} × ${pv(ctx, p.boilGasGPerL, "g/L", "water.boilGasGPerL")} = ${fmt(grams)} g → ${quantity} kartuş (${fmt(size.sizeG)} g).`,
    trace: [
      ...beyondCapTrace(ctx),
      step(ctx, "Kaynatma gazı", p.boilGasGPerL, "g/L", "water.boilGasGPerL"),
      step(ctx, "Gaz", grams, "g"),
      step(ctx, "Kartuş", size.sizeG, "g", size.fromDefault ? "cooking.defaultCartridgeG" : undefined),
      step(ctx, "Hedef", quantity, "adet"),
    ],
    pack: cartridgePack(size, quantity),
    ...(cartridgeValveNote(ctx) ? { note: cartridgeValveNote(ctx) } : {}),
  };
};
