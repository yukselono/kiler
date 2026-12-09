/**
 * Döner kiler (SPEC §5.2): 30+ gün planlarda stok gündelik yemeklerde ilk giren ilk çıkar mantığıyla tüketilip yenilenir.
 * Her gıda kalemi için aylık tüket-yenile miktarı = hedef / raf ömrü (ay); böylece stok raf ömrü dolmadan döner.
 */
import { addMonths, monthKey } from "@/lib/dates";
import type { EngineContext } from "./context";
import { fmt } from "./format";
import { FOOD_SHARE_KEYS, FOOD_SHARE_RULE_KEY, type FoodShareKey } from "./needs";
import { ceilInt, fixFloat, roundForUnit } from "./round";
import type { RotationPlan, Target } from "./types";

const SHARE_KEY_BY_RULE: Record<string, FoodShareKey> = Object.fromEntries(
  FOOD_SHARE_KEYS.map((k) => [FOOD_SHARE_RULE_KEY[k], k]),
);

/** Takvimdeki ay sayısı: plan süresi kadar (30 günlük ay), en fazla 12. */
export function rotationMonthCount(days: number): number {
  return Math.min(12, Math.max(1, Math.ceil(days / 30)));
}

export function buildRotation(ctx: EngineContext, targets: Target[]): RotationPlan | undefined {
  const p = ctx.params.food;
  if (ctx.days < p.rotatingPantryMinDays) return undefined;

  const ruleOf = (t: Target) => ctx.catalogBySlug.get(t.slug)?.ruleKey ?? "";
  const items: { slug: string; quantity: number; unit: string }[] = [];
  let foodKcal = 0;
  for (const t of targets) {
    const key = SHARE_KEY_BY_RULE[ruleOf(t)];
    if (!key) continue;
    if (t.unit === "kcal") foodKcal += t.quantity;
    const shelfLife = p.shelfLifeMonths[key];
    if (!(shelfLife > 0)) continue;
    const quantity = roundForUnit(t.quantity / shelfLife, t.unit);
    if (quantity > 0) items.push({ slug: t.slug, quantity, unit: t.unit });
  }

  const litres = (ruleKey: string) =>
    targets.filter((t) => ruleOf(t) === ruleKey && t.unit === "L").reduce((sum, t) => sum + t.quantity, 0);
  const waterLitres = litres("water.drinking") + litres("water.hygiene");
  const storageLitres = ceilInt(fixFloat(waterLitres + foodKcal / p.kcalPerStorageLitre));

  const months = Array.from({ length: rotationMonthCount(ctx.days) }, (_, i) => ({
    month: monthKey(addMonths(ctx.today, i)),
    items: items.map((x) => ({ ...x })),
  }));

  const note =
    `Döner kiler: stoğu gündelik yemeklerde ilk giren ilk çıkar (FIFO) mantığıyla tüketin ve her ay listedeki kadarını yenileyin; ` +
    `aylık miktar = hedef ÷ raf ömrü (ay), böylece hiçbir ürünün tarihi geçmez. ` +
    `Depolama hacmi tahmini: su ${fmt(waterLitres)} L + gıda ${fmt(foodKcal)} kcal ÷ ${fmt(p.kcalPerStorageLitre)} kcal/L ≈ ${fmt(storageLitres)} L.`;
  return { months, storageLitres, note };
}
