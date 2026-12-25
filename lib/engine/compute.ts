/**
 * computeTargets: hane + plan → hedef listesi (SPEC §5.3, §6). Saf ve deterministik: aynı girdi aynı çıktıyı verir.
 */
import { CATEGORIES, outageLabel, priorityLabel, priorityOrder } from "@/lib/i18n/tr";
import { buildContext, type EngineContext } from "./context";
import { fmt } from "./format";
import { packFor } from "./pack";
import { buildRotation } from "./rotation";
import { withRisks } from "./risk-items";
import { fixFloat } from "./round";
import { isTodoRule, RULES } from "./rules";
import { PET_FOOD_RULE_KEY, petFoodKind } from "./rules/pets";
import type { CatalogItemInput, EngineInput, EngineResult, PackInfo, PreferredPack, Target } from "./types";

const collator = new Intl.Collator("tr-TR");

/** Öncelik (Kritik → Önemli → İyi olur → Doktora sor), sonra kategori (katalog sırası), sonra ad. */
export function compareTargets(a: Target, b: Target, catalogBySlug: ReadonlyMap<string, CatalogItemInput>): number {
  const pa = priorityOrder.indexOf(a.priority);
  const pb = priorityOrder.indexOf(b.priority);
  if (pa !== pb) return pa - pb;
  const ia = catalogBySlug.get(a.slug);
  const ib = catalogBySlug.get(b.slug);
  const ca = categoryIndex(ia?.category);
  const cb = categoryIndex(ib?.category);
  if (ca !== cb) return ca - cb;
  if (ca === CATEGORIES.length) {
    const byCategory = collator.compare(ia?.category ?? "", ib?.category ?? "");
    if (byCategory !== 0) return byCategory;
  }
  const byName = collator.compare(ia?.name ?? a.slug, ib?.name ?? b.slug);
  if (byName !== 0) return byName;
  return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
}

function categoryIndex(category: string | undefined): number {
  const i = (CATEGORIES as readonly string[]).indexOf(category ?? "");
  return i === -1 ? CATEGORIES.length : i;
}

function planNotes(ctx: EngineContext): string[] {
  const notes: string[] = [];
  const e = ctx.params.energy;
  if (ctx.derivedOutages.includes("water")) {
    notes.push("Hidrofor var: elektrik kesintisinde su da kesilir; su kesintisi kalemleri eklendi.");
  }
  if (ctx.heatingLoss && !ctx.evacuation) {
    const h = ctx.household.heating;
    const powerCause = ctx.powerOutage && (h === "combi" || h === "central" || h === "electric");
    const gasCause = ctx.gasOutage && (h === "combi" || h === "central");
    const causes = [powerCause ? outageLabel.power : null, gasCause ? outageLabel.gas : null]
      .filter((x): x is string => !!x)
      .map((x) => x.toLocaleLowerCase("tr-TR"))
      .join(" ya da ");
    notes.push(
      `Bu senaryoda ısınma çalışmaz (${causes} kesintisi)${ctx.winter ? ": kış için battaniye, termal içlik ve yün çorap eklendi." : "."}`,
    );
  }
  if (ctx.evacuation) {
    notes.push("Evden çıkış planı: pişirme gerektiren gıdalar çantaya konmaz; çantadaki lotlar ev stoğundan düşülmez.");
  } else if (!ctx.cookingAvailable) {
    notes.push("Pişirme imkânı yok: pişirme gerektiren kuru gıda ve baklagil payı diğer gıdalara dağıtıldı.");
  }
  if (ctx.water.heat !== 1) {
    notes.push(`${ctx.summer ? "Plan yaz dönemini kapsıyor" : "Aşırı sıcak riski yüksek"}: içme suyu × ${fmt(ctx.water.heat)} (sıcak hava).`);
  }
  if (ctx.waterDays < ctx.days) {
    notes.push(`Su ${ctx.waterDays} günlük hesaplandı: planı ${ctx.days} güne uzatan risk suyu kesmez. Su kesintisini siz işaretlerseniz bütün süre için hesaplanır.`);
  }
  if (ctx.water.remainingDays > 0 && !ctx.evacuation) {
    notes.push(
      `Depolanan su ${ctx.water.storedDays} günle sınırlı; kalan ${ctx.water.remainingDays} gün için arıtma kalemleri (tablet, filtre, kokusuz çamaşır suyu${ctx.plan.campStove ? ", kaynatma gazı" : ""}) önerildi.`,
    );
  }
  if (ctx.days >= ctx.params.food.rotatingPantryMinDays) {
    notes.push(
      `${ctx.params.food.rotatingPantryMinDays} gün ve üstü: döner kiler modu. Gıda ağırlığı temel gıdalara kayar; aylık yenileme takvimine göre tüketip yenileyin.`,
    );
  }
  if (!ctx.evacuation && ctx.days >= e.rechargeSourceMinDays && ctx.adults > 0) {
    notes.push(`${e.rechargeSourceMinDays} gün ve üstü: powerbank tek başına yetmez; yeniden şarj kaynağı önerildi.`);
  }
  if (ctx.devicesAreDefault && ctx.devices.length > 0) {
    notes.push(`Pilli cihaz eklenmemiş; pil hedefi varsayılan cihazlarla (${ctx.devices.map((d) => d.name).join(", ")}) hesaplandı.`);
  }
  // Mama kalemi katalogda yoksa (ör. tohum güncellenmemiş) eski not: miktar yine gösterilir.
  const petsWithoutItem = ctx.pets.filter((p) => p.foodGPerDay > 0 && !ctx.availableRuleKeys.has(PET_FOOD_RULE_KEY[petFoodKind(p.species)]));
  if (petsWithoutItem.length > 0) {
    const parts = petsWithoutItem.map((p) => `${p.name?.trim() || p.species}: ${fmt(p.foodGPerDay)} g × ${ctx.days} gün = ${fmt(p.foodGPerDay * ctx.days)} g`);
    notes.push(`Evcil hayvan maması (katalogda ayrı kalem yok): ${parts.join("; ")}. Suyu içme suyu hedefine eklendi.`);
  }
  return notes;
}

/**
 * "Neden?" metnine paket bilgisi (SPEC §5.3, §6.2):
 * - kalori hedefleri: paket kalorisi etiketten mi (tercih edilen ürünün kcal'si) yoksa kategori tahmini mi;
 * - diğerleri: paket tercih edilen üründen geldiyse hangi ürün ve kaç paket.
 * Katalog paketiyle yapılan yuvarlamada (ürün seçilmemiş) ölçü birimli hedeflere ek metin yok.
 */
export function packReason(unit: string, pack: PackInfo | undefined, preferred: PreferredPack | undefined): string | null {
  if (unit === "kcal") {
    if (!pack) return null;
    const count = `≈ ${fmt(pack.count)} paket`;
    if (preferred?.kcalPerPack && preferred.kcalPerPack > 0) {
      return `Paket kalorisi etiketten: ${pack.productName ? `${pack.productName}, ` : ""}${fmt(pack.size)} kcal/paket → ${count}.`;
    }
    const basis = pack.productName ? ` (${pack.productName} paket boyutu × kategorinin kalori yoğunluğu)` : "";
    return `Paket kalorisi kategori tahmini: ${fmt(pack.size)} kcal/paket${basis} → ${count}. Ürünün etiketteki kalorisini girerseniz daha doğru hesaplanır.`;
  }
  if (pack?.productName && preferred) {
    return `Paket yuvarlama tercih edilen üründen: ${pack.productName} (${fmt(pack.size)} ${pack.unit}) → ${fmt(pack.count)} paket.`;
  }
  return null;
}

export function computeTargets(input: EngineInput): EngineResult {
  const ctx = buildContext(input);
  const nominalVoltage = ctx.params.energy.nominalVoltage;
  const targets: Target[] = [];

  for (const item of ctx.catalog) {
    const rule = item.ruleKey ? RULES[item.ruleKey] : undefined;
    if (!rule) continue;
    const draft = withRisks(ctx, item, rule(ctx, item));
    if (!draft) continue;
    if (!isTodoRule(item.ruleKey) && !(draft.quantity > 0)) continue;
    const unit = draft.unit ?? item.unit;
    const quantity = fixFloat(draft.quantity);
    const computedPriority = draft.priority ?? item.defaultPriority;
    const target: Target = {
      slug: item.slug,
      quantity,
      unit,
      // Hanenin öncelik tercihi kuralın önceliğine üstün gelir (SPEC §5.3)
      priority: item.preferredPriority ?? computedPriority,
      reason: draft.reason,
      trace: draft.trace,
    };
    if (item.preferredPriority && item.preferredPriority !== computedPriority) {
      target.reason = `${target.reason} Öncelik hane tercihiyle ${priorityLabel[item.preferredPriority]} (önerilen: ${priorityLabel[computedPriority]}).`;
    }
    const pack = draft.pack ?? packFor(quantity, unit, item, ctx.preferredPacks[item.slug], nominalVoltage);
    if (pack) target.pack = pack;
    const packText = packReason(unit, pack, ctx.preferredPacks[item.slug]);
    if (packText) target.reason = `${target.reason} ${packText}`;
    if (draft.note) target.note = draft.note;
    targets.push(target);
  }

  targets.sort((a, b) => compareTargets(a, b, ctx.catalogBySlug));

  return {
    targets,
    seasons: ctx.seasons,
    effectiveOutages: ctx.effectiveOutages,
    planEnd: ctx.planEnd,
    rotation: buildRotation(ctx, targets),
    notes: planNotes(ctx),
    summary: {
      kcalPerDay: ctx.food.perDay,
      kcalTotal: ctx.food.total,
      drinkingLPerDay: ctx.water.perDay,
    },
  };
}
