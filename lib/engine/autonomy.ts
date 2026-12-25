/**
 * "Kaç gün dayanırız?" (özerklik): bugünkü geçerli stok ÷ hanenin günlük ihtiyacı, kaynak başına.
 *
 * - Su: L. İçme + yemek suyu (bugünün mevsimine göre sıcak hava çarpanı dahil); su kesintisinde depolanan
 *   hijyen suyu payı da eklenir (motordaki `water.drinking` + `water.hygiene` hedefleriyle aynı varsayım).
 * - Gıda: kcal. Lot kalorisi gap.ts ile aynı mantıkla bulunur (`convertLotToTargetUnit`, paket kalorisi); hangi gıdanın
 *   ne kadar sayılacağı plandaki eksiklerle ortaktır (food-pool.ts).
 * - Pişirme yakıtı: kartuş/gaz (g), motorun günlük gaz varsayımına göre (taban + kişi başı).
 * - Güç: powerbank (etiket Wh × verim ÷ telefon şarjı) ve piller (cihazların günlük pil tüketimi).
 *
 * Yalnızca tarihi geçmemiş (ya da TETT'i geçmiş ama `params.stock.expiredTett = count`) ve plana uygun
 * durumdaki lotlar sayılır. Senaryoda gerekmeyen kaynaklar (ör. elektrik kesintisi yokken powerbank) gösterilir
 * ama "ilk biten" seçiminde hesaba katılmaz. Saf fonksiyonlar: sunucu (pano) ve istemci (kesinti modu, çevrimdışı)
 * aynı hesabı kullanır.
 */
import { seasonAt } from "@/lib/season/calendar";
import { buildContext, OUTAGE_ORDER } from "./context";
import { fmt } from "./format";
import { evaluateLot } from "./gap";
import { isCondiment, isPooledFood, needsCooking, usableFood } from "./food-pool";
import type { Params } from "./params";
import { fixFloat } from "./round";
import type { CatalogItemInput, EngineInput, HouseholdInput, LotInput, Outage } from "./types";
import { isCountUnit } from "./units";

export type AutonomyResourceKey = "water" | "food" | "cooking" | "power";

/** Lotun hangi kaynağa sayıldığı */
export type AutonomyItemKind = "water" | "food" | "gas" | "powerbank" | "battery_aa" | "battery_aaa";

export const AUTONOMY_LABEL: Record<AutonomyResourceKey, string> = {
  water: "Su",
  food: "Gıda",
  cooking: "Pişirme yakıtı",
  power: "Güç",
};

/** Hanenin günlük ihtiyaçları (plandan bağımsız sayılar; senaryo ayrıca verilir). */
export interface AutonomyNeeds {
  persons: number;
  adults: number;
  /** İçme + yemek suyu, L/gün (sıcak hava çarpanı dahil) */
  drinkingLPerDay: number;
  /** Bugünün mevsimi yazsa sıcak hava çarpanı, değilse 1 */
  heat: number;
  /** Depolanan hijyen suyu payı, L/gün (yalnızca su kesintisinde ihtiyaca eklenir) */
  hygieneLPerDay: number;
  /** Günlük kalori (stres/soğuk payı dahil, 0–24 ay bebekler hariç) */
  kcalPerDay: number;
  /** Kamp ocağı gazı, g/gün */
  gasGPerDay: number;
  /** Paket bilgisi olmayan kartuş lotları için varsayılan kartuş (g) */
  defaultCartridgeG: number;
  /** Telefon sayısı (= yetişkin) */
  phones: number;
  /** Telefon başı günlük şarj (bir tam şarj), Wh */
  phoneWhPerDay: number;
  powerbankEfficiency: number;
  nominalVoltage: number;
  /** Pilli cihazların günlük pil tüketimi (adet/gün, kesirli) */
  batteriesPerDay: { AA: number; AAA: number };
  /** Hanede cihaz tanımlı değil, varsayılan cihazlar kullanıldı */
  devicesAreDefault: boolean;
  household: Pick<HouseholdInput, "cooking" | "heating" | "hasBoosterPump">;
}

/** Hangi kesintiler yaşanıyor: kaynakların "gerekli" sayılıp sayılmayacağını belirler. */
export interface AutonomyScenario {
  outages: Outage[];
  evacuation: boolean;
  /** Planda gazlı kamp ocağı var */
  campStove: boolean;
}

export interface AutonomyPart {
  key: "phones" | "battery_aa" | "battery_aaa";
  label: string;
  stock: number;
  unit: string;
  perDay: number;
  days: number | null;
}

export interface AutonomyResource {
  key: AutonomyResourceKey;
  label: string;
  /** Sayılan stok (kaynağın biriminde; güçte kullanılabilir Wh) */
  stock: number;
  unit: string;
  /** Günlük ihtiyaç (aynı birimde); 0 → ihtiyaç yok */
  perDay: number;
  /** Kaç gün yeter (1 ondalığa aşağı yuvarlanmış); ihtiyaç yoksa null */
  days: number | null;
  /** Bu senaryoda gerekli mi ("ilk biten" seçimine girer mi) */
  applies: boolean;
  /** Türkçe gerekçe */
  reason: string;
  /** Güç için alt kalemler (telefon şarjı, AA, AAA) */
  parts?: AutonomyPart[];
  /** Güç: powerbankların etiket kapasitesi toplamı (Wh, verim öncesi) */
  labelWh?: number;
  /** Sayılmayan lotlar (tarihi geçmiş, birimi çevrilemeyen) */
  skipped: number;
  /** Gıda: en çok kalori sayılan kayıtlar (yanlış miktar burada göze çarpar) */
  top?: { lotId: string; amount: number; days: number | null }[];
  /** Gıda: miktarı gerçek olamayacak kadar büyük olduğu için sayılmayan kayıtlar */
  implausible?: { lotId: string; amount: number }[];
}

export interface AutonomyResult {
  resources: AutonomyResource[];
  /** İlk biten kaynak (gerekli olanlar arasında); hiçbiri hesaplanamadıysa null */
  limiting: AutonomyResourceKey | null;
  /** İlk biten kaynağın günü */
  days: number | null;
  /** Plan süresi verildiyse: stok bu süreye yetiyor mu */
  planDays?: number;
  meetsPlan?: boolean;
  /** Türkçe özet ("İlk biten: su, 4,9 gün…") */
  reason: string;
}

/* ------------------------------------------------------------------ */
/* İhtiyaçlar ve senaryo                                               */
/* ------------------------------------------------------------------ */

const DAYS_ROUND = 10;
const TOP_LOTS = 5;

/** Gün sayısı: abartmamak için 1 ondalığa aşağı yuvarlanır (4,96 → 4,9). */
export function floorDays(x: number): number {
  return Math.floor(fixFloat(x, 6) * DAYS_ROUND) / DAYS_ROUND;
}

/**
 * Motor bağlamından günlük ihtiyaçlar. Plan süresi ve mevsim modundan bağımsızdır: su için bugünün
 * mevsimi (yazsa sıcak hava çarpanı) kullanılır, çünkü soru "bugün başlarsa kaç gün?".
 */
export function autonomyNeeds(input: EngineInput): AutonomyNeeds {
  const ctx = buildContext(input);
  const p = ctx.params;
  const summer =
    seasonAt(input.today, {
      seasonWinterStart: input.household.seasonWinterStart || "10-15",
      seasonSummerStart: input.household.seasonSummerStart || "05-15",
    }) === "summer";
  const heat = summer ? p.water.heatMultiplier : 1;
  const batteriesPerDay = { AA: 0, AAA: 0 };
  for (const d of ctx.devices) {
    if ((d.batteryType !== "AA" && d.batteryType !== "AAA") || !(d.runtimeHours > 0)) continue;
    batteriesPerDay[d.batteryType] += (d.count * d.batteryCount * d.dailyUseHours) / d.runtimeHours;
  }
  return {
    persons: ctx.persons,
    adults: ctx.adults,
    drinkingLPerDay: fixFloat(ctx.water.perDayBase * heat),
    heat,
    hygieneLPerDay: fixFloat(p.water.hygieneLPerPersonDay * ctx.persons * p.water.hygieneStoredRatio),
    kcalPerDay: ctx.food.perDay,
    gasGPerDay: p.cooking.gasBaseGPerDay + p.cooking.gasPerPersonGPerDay * ctx.persons,
    defaultCartridgeG: p.cooking.defaultCartridgeG,
    phones: ctx.adults,
    phoneWhPerDay: p.energy.phoneWhPerDay,
    powerbankEfficiency: p.energy.powerbankEfficiency,
    nominalVoltage: p.energy.nominalVoltage,
    batteriesPerDay: { AA: fixFloat(batteriesPerDay.AA, 6), AAA: fixFloat(batteriesPerDay.AAA, 6) },
    devicesAreDefault: ctx.devicesAreDefault,
    household: {
      cooking: input.household.cooking,
      heating: input.household.heating,
      hasBoosterPump: input.household.hasBoosterPump,
    },
  };
}

/** Etkin kesintiler: hidrofor varsa elektrik kesintisi suyu da keser (motorla aynı kural), sabit sırada. */
export function effectiveOutages(outages: readonly Outage[], household: Pick<HouseholdInput, "hasBoosterPump">): Outage[] {
  const set = new Set<Outage>(outages);
  if (set.has("power") && household.hasBoosterPump) set.add("water");
  return OUTAGE_ORDER.filter((o) => set.has(o));
}

/** Evin asıl ocağı bu kesintilerde çalışıyor mu (motordaki `primaryCookingWorks`). */
export function primaryCookingWorks(cooking: HouseholdInput["cooking"], outages: readonly Outage[]): boolean {
  return cooking === "gas" ? !outages.includes("gas") : !outages.includes("power");
}

/* ------------------------------------------------------------------ */
/* Katalog sınıflandırması                                             */
/* ------------------------------------------------------------------ */

/** Katalog kalemi hangi kaynağa sayılır? Kuralı olmayan haneye özel kalemler kategoriden (Su, Gıda) çıkarılır. */
export function autonomyItemKind(item: Pick<CatalogItemInput, "ruleKey" | "category">): AutonomyItemKind | null {
  const rule = item.ruleKey ?? null;
  if (rule) {
    if (rule === "water.drinking" || rule === "water.hygiene") return "water";
    if (isPooledFood(item)) return "food";
    if (rule === "cooking.gas" || rule === "water.boil_gas") return "gas";
    if (rule === "energy.powerbank") return "powerbank";
    if (rule === "energy.battery_aa") return "battery_aa";
    if (rule === "energy.battery_aaa") return "battery_aaa";
    return null;
  }
  if (item.category === "Su") return "water";
  if (item.category === "Gıda") return "food";
  return null;
}

/* ------------------------------------------------------------------ */
/* Stok toplama                                                        */
/* ------------------------------------------------------------------ */

interface Tally {
  amount: number;
  /** Sayılmayan lot sayısı (tarihi geçmiş ya da çevrilemeyen) */
  skipped: number;
  expired: number;
  unconvertible: number;
  counted: { lotId: string; amount: number }[];
  /** Miktarı gerçek olamayacak kadar büyük, sayılmayan kayıtlar */
  implausible: { lotId: string; amount: number }[];
}

function tally(
  lots: readonly LotInput[],
  unit: string,
  catalogBySlug: ReadonlyMap<string, CatalogItemInput>,
  opts: { today: string; evacuation: boolean; params: Params; fallbackPack?: { size: number; unit: string } },
): Tally {
  const t: Tally = { amount: 0, skipped: 0, expired: 0, unconvertible: 0, counted: [], implausible: [] };
  const evalOpts = { today: opts.today, planEnd: opts.today, days: 0, evacuation: opts.evacuation, params: opts.params };
  for (const lot of lots) {
    const item = catalogBySlug.get(lot.slug);
    let e = evaluateLot(lot, { unit }, item, evalOpts);
    if (e.state === "unconvertible" && opts.fallbackPack && isCountUnit(lot.unit)) {
      // Paket bilgisi olmayan kartuş: varsayılan kartuş boyutuyla
      e = evaluateLot({ ...lot, product: { packSize: opts.fallbackPack.size, packUnit: opts.fallbackPack.unit } }, { unit }, item, evalOpts);
    }
    if (e.state === "excluded") continue;
    if (e.state === "unconvertible") {
      t.unconvertible += 1;
      t.skipped += 1;
      continue;
    }
    if (e.state === "implausible") {
      t.implausible.push({ lotId: lot.id, amount: e.amount });
      t.skipped += 1;
      continue;
    }
    if (e.state === "expired" && e.counted <= 0) {
      t.expired += 1;
      t.skipped += 1;
      continue;
    }
    t.amount += e.counted;
    if (e.counted > 0) t.counted.push({ lotId: lot.id, amount: e.counted });
  }
  t.amount = fixFloat(t.amount);
  return t;
}

function skippedText(t: Tally, unconvertibleWhat: string): string {
  const parts: string[] = [];
  if (t.expired) parts.push(`tarihi geçmiş ${t.expired} lot`);
  if (t.unconvertible) parts.push(`${unconvertibleWhat} ${t.unconvertible} lot`);
  if (t.implausible.length) parts.push(`miktarı gerçek görünmeyen ${t.implausible.length} lot`);
  return parts.length ? ` Sayılmayan: ${parts.join(", ")}.` : "";
}

function daysOf(stock: number, perDay: number): number | null {
  return perDay > 0 ? floorDays(stock / perDay) : null;
}

const dayText = (d: number | null) => (d == null ? "—" : `${fmt(d, 1)} gün`);

/* ------------------------------------------------------------------ */
/* Hesap                                                               */
/* ------------------------------------------------------------------ */

export interface ComputeAutonomyInput {
  needs: AutonomyNeeds;
  scenario: AutonomyScenario;
  /** Hanenin lotları (durum filtresi burada yapılır) */
  lots: readonly LotInput[];
  /** Lotların kalemleri (kural anahtarı, paket, paket kalorisi) */
  catalog: readonly CatalogItemInput[];
  /** YYYY-MM-DD */
  today: string;
  params: Params;
  /** Verilirse stok bu süreye yetiyor mu da söylenir */
  planDays?: number;
}

export function computeAutonomy(input: ComputeAutonomyInput): AutonomyResult {
  const { needs, today, params } = input;
  const outages = effectiveOutages(input.scenario.outages, needs.household);
  const evacuation = input.scenario.evacuation;
  const waterOutage = outages.includes("water");
  const powerOutage = outages.includes("power");
  const catalogBySlug = new Map(input.catalog.map((c) => [c.slug, c]));
  const byKind = new Map<AutonomyItemKind, LotInput[]>();
  for (const lot of input.lots) {
    const item = catalogBySlug.get(lot.slug);
    const kind = item ? autonomyItemKind(item) : null;
    if (!kind) continue;
    byKind.set(kind, [...(byKind.get(kind) ?? []), lot]);
  }
  const lotsOf = (k: AutonomyItemKind) => byKind.get(k) ?? [];
  const tallyOpts = { today, evacuation, params };

  // Su
  const water = tally(lotsOf("water"), "L", catalogBySlug, tallyOpts);
  const hygiene = waterOutage && !evacuation ? needs.hygieneLPerDay : 0;
  const waterPerDay = fixFloat(needs.drinkingLPerDay + hygiene);
  const waterDays = daysOf(water.amount, waterPerDay);
  const waterParts = [`içme ${fmt(needs.drinkingLPerDay)} L${needs.heat !== 1 ? ` (sıcak hava × ${fmt(needs.heat)} dahil)` : ""}`];
  if (hygiene > 0) waterParts.push(`hijyen ${fmt(hygiene)} L (su kesintisi)`);
  const waterRes: AutonomyResource = {
    key: "water",
    label: AUTONOMY_LABEL.water,
    stock: water.amount,
    unit: "L",
    perDay: waterPerDay,
    days: waterDays,
    applies: waterPerDay > 0,
    skipped: water.skipped,
    reason:
      waterPerDay > 0
        ? `${fmt(water.amount)} L ÷ ${fmt(waterPerDay)} L/gün (${waterParts.join(" + ")}) = ${dayText(waterDays)}.${skippedText(water, "litreye çevrilemeyen")}`
        : "Günlük su ihtiyacı yok (kişi eklenmemiş).",
  };

  // Gıda
  const cookingWorks = primaryCookingWorks(needs.household.cooking, outages);
  const cooking = !evacuation && (cookingWorks || input.scenario.campStove);
  const food = tally(lotsOf("food"), "kcal", catalogBySlug, tallyOpts);
  const lotItem = new Map(input.lots.map((l) => [l.id, catalogBySlug.get(l.slug)]));
  const usable = usableFood(
    food.counted.map((l) => ({ item: lotItem.get(l.lotId), kcal: l.amount })),
    cooking,
  );
  food.amount = usable.kcal;
  food.counted = food.counted.flatMap((l) => {
    const item = lotItem.get(l.lotId);
    if (!cooking && needsCooking(item)) return [];
    return [isCondiment(item) ? { ...l, amount: Math.round(l.amount * usable.condimentRatio) } : l];
  });
  const foodNote =
    (usable.uncookable > 0 ? ` Pişirme imkânı yok: pişirilmesi gereken ${fmt(usable.uncookable, 0)} kcal sayılmadı.` : "") +
    (usable.condimentExcess >= 1 ? ` Yağ ve şekerin ${fmt(usable.condimentExcess, 0)} kcal'i sayılmadı; öğün yerine geçmez.` : "");
  const foodDays = daysOf(food.amount, needs.kcalPerDay);
  const foodRes: AutonomyResource = {
    key: "food",
    label: AUTONOMY_LABEL.food,
    stock: food.amount,
    unit: "kcal",
    perDay: needs.kcalPerDay,
    days: foodDays,
    applies: needs.kcalPerDay > 0,
    skipped: food.skipped,
    implausible: food.implausible.sort((a, b) => b.amount - a.amount),
    top: food.counted
      .sort((a, b) => b.amount - a.amount)
      .slice(0, TOP_LOTS)
      .map((l) => ({ ...l, days: daysOf(l.amount, needs.kcalPerDay) })),
    reason:
      needs.kcalPerDay > 0
        ? `${fmt(food.amount, 0)} kcal ÷ ${fmt(needs.kcalPerDay, 0)} kcal/gün (stres/soğuk payı dahil, 0–24 ay bebekler hariç) = ${dayText(foodDays)}.${foodNote}${skippedText(food, "kalorisi bilinmeyen")}`
        : "Kalori tablosuna giren kişi yok.",
  };

  // Pişirme yakıtı
  const gas = tally(lotsOf("gas"), "g", catalogBySlug, {
    ...tallyOpts,
    fallbackPack: { size: needs.defaultCartridgeG, unit: "g" },
  });
  const gasDays = daysOf(gas.amount, needs.gasGPerDay);
  const cartridges = needs.defaultCartridgeG > 0 ? gas.amount / needs.defaultCartridgeG : 0;
  const gasBase = `${fmt(gas.amount, 0)} g (≈ ${fmt(cartridges, 1)} kartuş) ÷ ${fmt(needs.gasGPerDay, 0)} g/gün = ${dayText(gasDays)}.`;
  let cookingApplies = false;
  let cookingNote: string;
  if (evacuation) cookingNote = " Evden çıkışta pişirme yok; hesaba katılmadı.";
  else if (cookingWorks) cookingNote = " Evin ocağı bu senaryoda çalışır; kartuşlar yedek, hesaba katılmadı.";
  else if (!input.scenario.campStove) cookingNote = " Ocak çalışmıyor ve planda kamp ocağı yok: pişirmesiz gıdalara güvenin.";
  else {
    cookingApplies = needs.gasGPerDay > 0;
    cookingNote = " Ocak bu senaryoda çalışmaz; kamp ocağı tek pişirme yolu.";
  }
  const cookingRes: AutonomyResource = {
    key: "cooking",
    label: AUTONOMY_LABEL.cooking,
    stock: gas.amount,
    unit: "g",
    perDay: needs.gasGPerDay,
    days: gasDays,
    applies: cookingApplies,
    skipped: gas.skipped,
    reason: `${gasBase}${cookingNote}${skippedText(gas, "grama çevrilemeyen")}`,
  };

  // Güç
  const pb = tally(lotsOf("powerbank"), "Wh", catalogBySlug, tallyOpts);
  const usableWh = fixFloat(pb.amount * needs.powerbankEfficiency);
  const phonePerDay = fixFloat(needs.phones * needs.phoneWhPerDay);
  const aa = tally(lotsOf("battery_aa"), "adet", catalogBySlug, tallyOpts);
  const aaa = tally(lotsOf("battery_aaa"), "adet", catalogBySlug, tallyOpts);
  const parts: AutonomyPart[] = [
    {
      key: "phones",
      label: "Telefon şarjı (powerbank)",
      stock: usableWh,
      unit: "Wh",
      perDay: phonePerDay,
      days: daysOf(usableWh, phonePerDay),
    },
    { key: "battery_aa", label: "AA pil", stock: aa.amount, unit: "adet", perDay: needs.batteriesPerDay.AA, days: daysOf(aa.amount, needs.batteriesPerDay.AA) },
    {
      key: "battery_aaa",
      label: "AAA pil",
      stock: aaa.amount,
      unit: "adet",
      perDay: needs.batteriesPerDay.AAA,
      days: daysOf(aaa.amount, needs.batteriesPerDay.AAA),
    },
  ];
  const needed = parts.filter((p) => p.perDay > 0 && p.days != null);
  const weakest = needed.reduce<AutonomyPart | null>((min, p) => (min == null || (p.days ?? 0) < (min.days ?? 0) ? p : min), null);
  const powerApplies = (powerOutage || evacuation) && weakest != null;
  const partTexts = [
    phonePerDay > 0
      ? `powerbank ${fmt(pb.amount, 0)} Wh × ${fmt(needs.powerbankEfficiency)} (verim) = ${fmt(usableWh, 0)} Wh ÷ ${fmt(phonePerDay, 0)} Wh/gün (${needs.phones} telefon) = ${dayText(parts[0].days)}`
      : null,
    needs.batteriesPerDay.AA > 0 ? `AA pil ${fmt(aa.amount, 0)} ÷ ${fmt(needs.batteriesPerDay.AA)}/gün = ${dayText(parts[1].days)}` : null,
    needs.batteriesPerDay.AAA > 0 ? `AAA pil ${fmt(aaa.amount, 0)} ÷ ${fmt(needs.batteriesPerDay.AAA)}/gün = ${dayText(parts[2].days)}` : null,
  ].filter((x): x is string => !!x);
  const devicesNote = needs.devicesAreDefault ? " Pil tüketimi varsayılan cihazlarla (kafa lambası, alan lambası, radyo) hesaplandı." : "";
  const powerNote = powerOutage || evacuation ? "" : " Bu senaryoda elektrik kesintisi yok; hesaba katılmadı.";
  const powerSkipped = { ...pb, skipped: pb.skipped + aa.skipped + aaa.skipped, expired: pb.expired + aa.expired + aaa.expired, unconvertible: pb.unconvertible + aa.unconvertible + aaa.unconvertible };
  const powerRes: AutonomyResource = {
    key: "power",
    label: AUTONOMY_LABEL.power,
    stock: usableWh,
    unit: "Wh",
    perDay: phonePerDay,
    days: weakest?.days ?? null,
    applies: powerApplies,
    parts,
    labelWh: pb.amount,
    skipped: powerSkipped.skipped,
    reason: partTexts.length
      ? `${partTexts.join("; ")}${weakest ? ` → en kısa: ${weakest.label.toLocaleLowerCase("tr-TR")} ${dayText(weakest.days)}` : ""}.${devicesNote}${powerNote}${skippedText(powerSkipped, "birimi çevrilemeyen")}`
      : `Telefon ya da pilli cihaz ihtiyacı yok.${powerNote}`,
  };

  const resources = [waterRes, foodRes, cookingRes, powerRes];
  // Hanede kişi yoksa "kaç gün" sorusunun anlamı yok (gaz tabanı ve sabit cihazlar kişiden bağımsız olsa da).
  if (needs.persons <= 0) for (const r of resources) r.applies = false;
  const candidates = resources.filter((r) => r.applies && r.days != null);
  const first = candidates.reduce<AutonomyResource | null>((min, r) => (min == null || (r.days as number) < (min.days as number) ? r : min), null);

  const result: AutonomyResult = {
    resources,
    limiting: first?.key ?? null,
    days: first?.days ?? null,
    reason: "",
  };
  if (input.planDays != null) {
    result.planDays = input.planDays;
    result.meetsPlan = first?.days != null && first.days >= input.planDays;
  }
  result.reason = autonomyHeadline(result);
  return result;
}

/** Tek satırlık Türkçe özet: pano kartı ve haftalık özet e-postası için. */
export function autonomyHeadline(r: Pick<AutonomyResult, "resources" | "limiting" | "days" | "planDays" | "meetsPlan">): string {
  if (!r.limiting || r.days == null) return "Hesaplanamadı: hanede kişi ya da stok yok.";
  const label = AUTONOMY_LABEL[r.limiting].toLocaleLowerCase("tr-TR");
  const base = `Stok yaklaşık ${fmt(r.days, 1)} gün yeter; ilk biten: ${label}.`;
  if (r.planDays == null) return base;
  if (r.meetsPlan) return `${base} Plan süresi (${r.planDays} gün) karşılanıyor.`;
  return `${base} Plan ${r.planDays} gün; ${fmt(floorDays(r.planDays - r.days) || 0.1, 1)} gün eksik.`;
}
