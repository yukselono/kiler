/** Enerji, aydınlatma ve iletişim kuralları (SPEC §6.5). */
import type { DeviceNeed, EngineContext } from "../context";
import { fmt } from "../format";
import { ceilInt, fixFloat } from "../round";
import type { TraceStep } from "../types";
import { elle, pv, resultText, type Rule, step } from "./helpers";

/** Yeniden şarj kaynağı önerilir mi: ev planı ve gün ≥ eşik (varsayılan 7). */
function needsRecharge(ctx: EngineContext): boolean {
  return !ctx.evacuation && ctx.days >= ctx.params.energy.rechargeSourceMinDays;
}

/**
 * Powerbank (etiket kapasitesi, Wh): telefon (= yetişkin) × min(gün, 5) × Wh/gün ÷ verim.
 * Gerekçede yaklaşık mAh karşılığı (Wh × 1000 / nominal gerilim, en yakın 1.000'e) gösterilir.
 */
export const powerbank: Rule = (ctx) => {
  const e = ctx.params.energy;
  const phones = ctx.adults;
  if (phones <= 0) return null;
  const days = Math.min(ctx.days, e.powerbankDaysCap);
  const raw = fixFloat((phones * days * e.phoneWhPerDay) / e.powerbankEfficiency);
  const quantity = ceilInt(raw);
  if (quantity <= 0) return null;
  const mAh = Math.round((quantity * 1000) / e.nominalVoltage / 1000) * 1000;
  const daysText = ctx.days > e.powerbankDaysCap ? `${days} gün (en fazla${elle(ctx, "energy.powerbankDaysCap")})` : `${days} gün`;
  const recharge = needsRecharge(ctx)
    ? ` ${e.rechargeSourceMinDays}+ günde powerbank tek başına yetmez: yeniden şarj kaynağı (araç şarj cihazı, güneş paneli, güç istasyonu) önerildi.`
    : "";
  return {
    quantity,
    unit: "Wh",
    reason:
      `${phones} telefon (yetişkin başı) × ${daysText} × ${pv(ctx, e.phoneWhPerDay, "Wh", "energy.phoneWhPerDay")} / ` +
      `${fmt(e.powerbankEfficiency)} (verim${elle(ctx, "energy.powerbankEfficiency")}) ${resultText(raw, quantity, "Wh")} etiket kapasitesi ` +
      `(≈ ${fmt(mAh)} mAh, ${fmt(e.nominalVoltage)} V).${recharge}`,
    trace: [
      step(ctx, "Telefon (yetişkin)", phones, "adet"),
      step(ctx, "Gün", days, "gün", "energy.powerbankDaysCap"),
      step(ctx, "Telefon şarjı", e.phoneWhPerDay, "Wh/gün", "energy.phoneWhPerDay"),
      step(ctx, "Verim", e.powerbankEfficiency, "×", "energy.powerbankEfficiency"),
      step(ctx, "Hedef", quantity, "Wh"),
      step(ctx, "Yaklaşık", mAh, "mAh", "energy.nominalVoltage"),
    ],
  };
};

function rechargeSource(label: string, extra?: (ctx: EngineContext) => boolean): Rule {
  return (ctx) => {
    if (!needsRecharge(ctx) || (extra && !extra(ctx))) return null;
    const min = ctx.params.energy.rechargeSourceMinDays;
    return {
      quantity: 1,
      reason: `${ctx.days} günlük planda powerbank tek başına yetmez (${min}+ gün${elle(ctx, "energy.rechargeSourceMinDays")}): ${label}.`,
      trace: [step(ctx, "Plan", ctx.days, "gün"), step(ctx, "Eşik", min, "gün", "energy.rechargeSourceMinDays"), step(ctx, "Hedef", 1, "adet")],
    };
  };
}

export const carCharger: Rule = rechargeSource("araçtan şarj için 1 adet", (ctx) => ctx.household.hasCar);
export const solarPanel: Rule = rechargeSource("yeniden şarj kaynağı olarak 1 katlanır güneş paneli");
export const powerStation: Rule = rechargeSource("yeniden şarj kaynağı olarak 1 taşınabilir güç istasyonu");

/** Kafa lambası: yetişkin başı (Kritik). */
export const headlamp: Rule = (ctx) => {
  const per = ctx.params.energy.headlampsPerAdult;
  const quantity = ceilInt(ctx.adults * per);
  if (quantity <= 0) return null;
  return {
    quantity,
    priority: "kritik",
    reason: `${ctx.adults} yetişkin × ${pv(ctx, per, "adet", "energy.headlampsPerAdult")} = ${fmt(quantity)} adet.`,
    trace: [
      step(ctx, "Yetişkin", ctx.adults, "kişi"),
      step(ctx, "Yetişkin başı", per, "adet", "energy.headlampsPerAdult"),
      step(ctx, "Hedef", quantity, "adet"),
    ],
  };
};

/** Alan lambası (fener): evde sabit adet. */
export const areaLamp: Rule = (ctx) => {
  if (ctx.evacuation) return null;
  const quantity = ctx.params.energy.areaLamps;
  if (quantity <= 0) return null;
  return {
    quantity,
    reason: `Ev: ${pv(ctx, quantity, "adet", "energy.areaLamps")}.`,
    trace: [step(ctx, "Alan lambası", quantity, "adet", "energy.areaLamps")],
  };
};

/** Bir cihaz için gereken pil: (⌈gün × günlük kullanım / çalışma süresi⌉ + 1 yedek) set × pil adedi × cihaz sayısı. */
export function batteriesForDevice(device: DeviceNeed, days: number): { sets: number; batteries: number } {
  if (!(device.runtimeHours > 0) || device.count <= 0 || device.batteryCount <= 0) return { sets: 0, batteries: 0 };
  const sets = ceilInt((days * device.dailyUseHours) / device.runtimeHours) + 1;
  return { sets, batteries: sets * device.batteryCount * device.count };
}

function batteryRule(type: "AA" | "AAA"): Rule {
  return (ctx) => {
    const devices = ctx.devices.filter((d) => d.batteryType === type);
    let quantity = 0;
    const parts: string[] = [];
    const trace: TraceStep[] = [];
    for (const d of devices) {
      const { sets, batteries } = batteriesForDevice(d, ctx.days);
      if (batteries <= 0) continue;
      quantity += batteries;
      const use = fixFloat((ctx.days * d.dailyUseHours) / d.runtimeHours);
      const count = d.count > 1 ? ` × ${d.count}` : "";
      parts.push(
        `${d.name}${count}: ${ctx.days} gün × ${fmt(d.dailyUseHours)} sa ÷ ${fmt(d.runtimeHours)} sa = ${fmt(use)} → ${sets - 1} set + 1 yedek = ${sets} set × ${d.batteryCount} pil${count} = ${fmt(batteries)}`,
      );
      trace.push(step(ctx, d.count > 1 ? `${d.name} × ${d.count}` : d.name, batteries, "adet", ctx.devicesAreDefault ? "energy.defaultDevices" : undefined));
    }
    if (quantity <= 0) return null;
    trace.push(step(ctx, "Hedef", quantity, "adet"));
    const source = ctx.devicesAreDefault ? " Pilli cihaz eklenmemiş; varsayılan cihazlarla hesaplandı." : "";
    return {
      quantity,
      unit: "adet",
      reason: `${parts.join("; ")} → toplam ${fmt(quantity)} adet ${type}.${source}`,
      trace,
    };
  };
}

export const batteryAA: Rule = batteryRule("AA");
export const batteryAAA: Rule = batteryRule("AAA");

/** Pilli / dinamolu FM radyo. */
export const radio: Rule = (ctx) => {
  const quantity = ctx.params.energy.radios;
  if (quantity <= 0) return null;
  return {
    quantity,
    reason: `Kesintide haber almak için ${pv(ctx, quantity, "adet", "energy.radios")} pilli ya da dinamolu FM radyo.`,
    trace: [step(ctx, "Radyo", quantity, "adet", "energy.radios")],
  };
};
