/**
 * Bebek modülü (SPEC §6.2, §6.3, §6.6). Yalnızca hatırlatma ve stok miktarı; beslenme kararı ebeveyn ve doktorundur.
 */
import type { EngineContext } from "../context";
import { fmt } from "../format";
import {
  diaperBandFor,
  diaperBandLabel,
  EARLY_INFANT_MAX_MONTHS,
  formulaMlPerDay,
  isFormulaFed,
  SLEEPSACK_MAX_MONTHS,
} from "../needs";
import { ceilInt, fixFloat } from "../round";
import type { Priority, TraceStep } from "../types";
import { defaultQuantity, elle, pv, type Rule, step } from "./helpers";

/**
 * Bebek maması (g): mama/karışık beslenen her bebek için günlük ml × g/ml × gün (Kritik);
 * anne sütüyle beslenen için yedek gün × varsayılan ml × g/ml ("Doktora sor").
 */
export const formula: Rule = (ctx) => {
  const p = ctx.params.food;
  const parts: string[] = [];
  const trace: TraceStep[] = [];
  let grams = 0;
  let anyFormula = false;
  let anyBackup = false;
  for (const pc of ctx.people) {
    if (!pc.infant) continue;
    const name = pc.person.nickname || "Bebek";
    if (isFormulaFed(pc.person)) {
      const ml = formulaMlPerDay(pc.person, ctx.params);
      const g = fixFloat(ml * p.formulaPowderGPerMl * ctx.days);
      grams += g;
      anyFormula = true;
      const mlParam = pc.person.formulaMlPerDay == null ? "food.formulaDefaultMlPerDay" : undefined;
      const mlText = pc.person.formulaMlPerDay == null ? `${pv(ctx, ml, "ml/gün", mlParam)} (varsayılan)` : `${fmt(ml)} ml/gün`;
      parts.push(
        `${name} (${pc.person.infantFeeding === "mixed" ? "karışık" : "mama"}): ${mlText} × ${pv(ctx, p.formulaPowderGPerMl, "g/ml", "food.formulaPowderGPerMl")} × ${ctx.days} gün = ${fmt(g)} g`,
      );
      trace.push(
        step(ctx, `${name}: günlük mama`, ml, "ml/gün", mlParam),
        step(ctx, "Mama tozu", p.formulaPowderGPerMl, "g/ml", "food.formulaPowderGPerMl"),
        step(ctx, "Gün", ctx.days, "gün"),
        step(ctx, `${name}: mama`, g, "g"),
      );
    } else if (pc.person.infantFeeding === "breast") {
      const g = fixFloat(p.formulaBackupDays * p.formulaDefaultMlPerDay * p.formulaPowderGPerMl);
      grams += g;
      anyBackup = true;
      parts.push(
        `${name} (anne sütü): yedek ${pv(ctx, p.formulaBackupDays, "gün", "food.formulaBackupDays")} × ${pv(ctx, p.formulaDefaultMlPerDay, "ml/gün", "food.formulaDefaultMlPerDay")} × ${pv(ctx, p.formulaPowderGPerMl, "g/ml", "food.formulaPowderGPerMl")} = ${fmt(g)} g`,
      );
      trace.push(
        step(ctx, `${name}: yedek mama günü`, p.formulaBackupDays, "gün", "food.formulaBackupDays"),
        step(ctx, "Varsayılan günlük mama", p.formulaDefaultMlPerDay, "ml/gün", "food.formulaDefaultMlPerDay"),
        step(ctx, "Mama tozu", p.formulaPowderGPerMl, "g/ml", "food.formulaPowderGPerMl"),
        step(ctx, `${name}: yedek mama`, g, "g"),
      );
    }
  }
  const quantity = ceilInt(grams);
  if (quantity <= 0) return null;
  const priority: Priority = anyFormula ? "kritik" : "doktora";
  trace.push(step(ctx, "Hedef", quantity, "g"));
  const total = parts.length > 1 ? ` → toplam ${fmt(quantity)} g` : fixFloat(grams) !== quantity ? ` → ${fmt(quantity)} g` : "";
  return {
    quantity,
    unit: "g",
    priority,
    reason: `${parts.join("; ")}${total}.`,
    trace,
    note: anyBackup
      ? "Anne sütüyle beslenen bebek için yedek mama: ürünü ve miktarı doktorunuzla konuşun. Beslenme kararı ebeveyn ve doktorundur."
      : "Günlük ml ve kutu gramajını etiketten girin. Beslenme kararı ebeveyn ve doktorundur.",
  };
};

/** Ek gıda (kavanoz/poşet): 6+ ay ve doktor onayı işaretli bebekler için öğün/gün × gün. */
export const complementary: Rule = (ctx) => {
  const p = ctx.params.food;
  const babies = ctx.people.filter(
    (pc) => pc.infant && pc.months >= EARLY_INFANT_MAX_MONTHS && pc.person.complementaryFoodApproved,
  );
  if (babies.length === 0) return null;
  const quantity = ceilInt(babies.length * p.complementaryMealsPerDay * ctx.days);
  if (quantity <= 0) return null;
  return {
    quantity,
    unit: "adet",
    priority: "onemli",
    reason: `${babies.length} bebek (6+ ay, doktor onaylı) × ${pv(ctx, p.complementaryMealsPerDay, "öğün/gün", "food.complementaryMealsPerDay")} × ${ctx.days} gün = ${fmt(quantity)} kavanoz/poşet.`,
    trace: [
      step(ctx, "Bebek (6+ ay, onaylı)", babies.length, "kişi"),
      step(ctx, "Ek gıda", p.complementaryMealsPerDay, "öğün/gün", "food.complementaryMealsPerDay"),
      step(ctx, "Gün", ctx.days, "gün"),
      step(ctx, "Hedef", quantity, "adet"),
    ],
    note: "Ek gıdaya geçiş ve ürün seçimi için doktorunuza danışın.",
  };
};

/** Bebek bezi: bez kullanan her çocuk için yaş bandının günlük sayısı × gün. */
export const diapers: Rule = (ctx) => {
  const users = ctx.diaperUsers;
  if (users.length === 0 || ctx.days <= 0) return null;
  const bands = ctx.params.hygiene.diaperBands;
  const mark = elle(ctx, "hygiene.diaperBands");
  let perDay = 0;
  const parts: string[] = [];
  const trace: TraceStep[] = [];
  for (const pc of users) {
    const band = diaperBandFor(pc.months, bands);
    perDay += band.perDay;
    const name = pc.person.nickname || "Çocuk";
    parts.push(`${name}: ${fmt(band.perDay)}/gün (${diaperBandLabel(band)}${mark})`);
    trace.push(step(ctx, `${name} (${diaperBandLabel(band)})`, band.perDay, "adet/gün", "hygiene.diaperBands"));
  }
  const quantity = ceilInt(perDay * ctx.days);
  if (quantity <= 0) return null;
  trace.push(step(ctx, "Gün", ctx.days, "gün"), step(ctx, "Hedef", quantity, "adet"));
  const reason =
    users.length === 1
      ? `${parts[0]} × ${ctx.days} gün = ${fmt(quantity)} adet. Beden kontrolü 3 ayda bir.`
      : `${parts.join(" + ")} = ${fmt(perDay)}/gün × ${ctx.days} gün = ${fmt(quantity)} adet. Beden kontrolü 3 ayda bir.`;
  return { quantity, unit: "adet", reason, trace };
};

/** Bebek ıslak mendili: bez kullanan çocuk başına günlük adet × gün. */
export const babyWipes: Rule = (ctx) => {
  const n = ctx.diaperUsers.length;
  if (n === 0) return null;
  const perDay = ctx.params.hygiene.babyWipesPerDay;
  const quantity = ceilInt(n * perDay * ctx.days);
  if (quantity <= 0) return null;
  return {
    quantity,
    unit: "adet",
    reason: `${n} bez kullanan çocuk × ${pv(ctx, perDay, "adet/gün", "hygiene.babyWipesPerDay")} × ${ctx.days} gün = ${fmt(quantity)} adet.`,
    trace: [
      step(ctx, "Bez kullanan çocuk", n, "kişi"),
      step(ctx, "Bebek ıslak mendili", perDay, "adet/gün", "hygiene.babyWipesPerDay"),
      step(ctx, "Gün", ctx.days, "gün"),
      step(ctx, "Hedef", quantity, "adet"),
    ],
  };
};

/** Kışın bez kullanan 4 yaş altı çocuklar (ev planı). */
function winterSleepers(ctx: EngineContext) {
  if (ctx.evacuation || !ctx.winter) return [];
  return ctx.diaperUsers.filter((pc) => pc.months < SLEEPSACK_MAX_MONTHS);
}

function sleepsack(tog: string, room: string): Rule {
  return (ctx) => {
    const kids = winterSleepers(ctx);
    if (kids.length === 0) return null;
    const quantity = kids.length;
    return {
      quantity,
      unit: "adet",
      reason: `Kış ve bez kullanan ${quantity} çocuk (4 yaş altı): çocuk başına 1 adet ${tog} TOG uyku tulumu (${room}). Bebeğe yorgan ya da yastık önerilmez; soğukta daha kalın TOG ve ek kat kıyafet.`,
      trace: [step(ctx, "Bez kullanan çocuk (kış)", quantity, "kişi"), step(ctx, "Hedef", quantity, "adet")],
    };
  };
}

export const sleepsack25: Rule = sleepsack("2,5", "oda 16–20 °C");
export const sleepsack35: Rule = sleepsack("3,5", "oda 16 °C altı");

/** Oda termometresi: kışın bez kullanan küçük çocuk varsa 1 adet. */
export const roomThermometer: Rule = (ctx) => {
  if (winterSleepers(ctx).length === 0) return null;
  return {
    quantity: 1,
    unit: "adet",
    reason: "Kış ve bez kullanan küçük çocuk: uyku tulumu seçimi için oda sıcaklığını izleyin (16–20 °C → 2,5 TOG, 16 °C altı → 3,5 TOG).",
    trace: [step(ctx, "Hedef", 1, "adet")],
  };
};

/** Bebek sabit kalemleri (pişik kremi, yedek biberon): 0–24 ay bebek ya da bez kullanan çocuk varsa. */
export const babyFixed: Rule = (ctx, item) => {
  if (!ctx.people.some((pc) => pc.infant || pc.person.usesDiapers)) return null;
  const quantity = defaultQuantity(item);
  return {
    quantity,
    reason: `Hanede bebek ya da bez kullanan çocuk var: ${fmt(quantity)} ${item.unit}.`,
    trace: [step(ctx, "Sabit miktar", quantity, item.unit)],
  };
};
