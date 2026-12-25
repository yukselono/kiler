/**
 * Gıda tek havuzdur (SPEC §5.4): "Kaç gün dayanırız?" ile plandaki gıda eksikleri aynı kaloriyi sayar. Bir türün fazlası
 * (ör. ton balığı) başka bir türün eksiğini (ör. hazır yemek) kapatır; toplam gıda plan süresine yetiyorsa gıdada eksik
 * kalmaz. İki sınır iki hesapta da geçerlidir: pişirme imkânı yoksa pişirilmesi gereken gıda sayılmaz, yağ ve şeker de
 * öğün yerine geçmediği için toplamın en çok %15'i kadar sayılır.
 */
import { addDays } from "@/lib/dates";
import { evaluateLot } from "./gap";
import { FOOD_SHARE_KEYS, FOOD_SHARE_RULE_KEY } from "./needs";
import type { Params } from "./params";
import { fixFloat } from "./round";
import type { CatalogItemInput, LotInput, StockLine } from "./types";
import { normalizeUnit } from "./units";

type FoodItem = Pick<CatalogItemInput, "ruleKey" | "category">;

const FOOD_RULE_KEYS: ReadonlySet<string> = new Set(FOOD_SHARE_KEYS.map((k) => FOOD_SHARE_RULE_KEY[k]));
const NEEDS_COOKING: ReadonlySet<string> = new Set([FOOD_SHARE_RULE_KEY.dry, FOOD_SHARE_RULE_KEY.legumes]);
const CONDIMENTS: ReadonlySet<string> = new Set([FOOD_SHARE_RULE_KEY.oil, FOOD_SHARE_RULE_KEY.sugar]);
/** Yağ ve şekerin sayılan gıda içindeki en büyük payı */
export const CONDIMENT_MAX_SHARE = 0.15;

/** Kalorisi havuza giren kalem: gıda payı kuralları ve hanenin kendi açtığı gıda kalemleri (tuz, mama ve hayvan maması değil). */
export function isPooledFood(item: FoodItem): boolean {
  return item.ruleKey ? FOOD_RULE_KEYS.has(item.ruleKey) : item.category === "Gıda";
}

export const needsCooking = (item: FoodItem | undefined): boolean => !!item?.ruleKey && NEEDS_COOKING.has(item.ruleKey);

export interface UsableFood {
  kcal: number;
  /** Pişirme olmadığı için sayılmayan */
  uncookable: number;
  /** Sınırı aştığı için sayılmayan yağ ve şeker */
  condimentExcess: number;
  /** Yağ ve şeker kayıtlarının sayılan oranı (0..1) */
  condimentRatio: number;
}

export function usableFood(parts: readonly { item: FoodItem | undefined; kcal: number }[], cooking: boolean): UsableFood {
  let meals = 0;
  let condiments = 0;
  let uncookable = 0;
  for (const { item, kcal } of parts) {
    if (!cooking && needsCooking(item)) uncookable += kcal;
    else if (isCondiment(item)) condiments += kcal;
    else meals += kcal;
  }
  const counted = Math.min(condiments, (meals * CONDIMENT_MAX_SHARE) / (1 - CONDIMENT_MAX_SHARE));
  return {
    kcal: fixFloat(meals + counted),
    uncookable: fixFloat(uncookable),
    condimentExcess: fixFloat(condiments - counted),
    condimentRatio: condiments > 0 ? counted / condiments : 1,
  };
}

export const isCondiment = (item: FoodItem | undefined): boolean => !!item?.ruleKey && CONDIMENTS.has(item.ruleKey);

export interface CoverFoodInput {
  lots: readonly LotInput[];
  catalog: readonly CatalogItemInput[];
  today: string;
  days: number;
  evacuation: boolean;
  params: Params;
  /** Bu planda yemek pişirilebiliyor mu */
  cooking: boolean;
  /** Hedefi elle girilen kalemler: kullanıcı tam bu kalemi istiyor, başka gıda yerine geçmez */
  fixed?: ReadonlySet<string>;
}

/** Gıda satırlarının eksiğini, diğer gıdaların fazlasıyla kapatır. Fazla yetmiyorsa eksikler aynı oranda azalır. */
export function coverFoodGaps<T extends StockLine>(lines: readonly T[], input: CoverFoodInput): T[] {
  const items = new Map(input.catalog.map((c) => [c.slug, c]));
  const isFoodLine = (l: StockLine) => {
    const item = items.get(l.slug);
    return !!item && isPooledFood(item) && normalizeUnit(l.target.unit) === "kcal";
  };
  const food = lines.filter(isFoodLine);
  const open = food.filter((l) => l.gap > 0 && !input.fixed?.has(l.slug));
  const need = open.reduce((s, l) => s + l.gap, 0);
  if (need <= 0) return [...lines];

  const parts = food.map((l) => ({ item: items.get(l.slug), kcal: l.current }));
  // Planda kalori hedefi olmayan gıdalar da (ör. haşlanmış nohut) yenir
  const planned = new Set(food.map((l) => l.slug));
  const opts = { today: input.today, planEnd: addDays(input.today, input.days), days: input.days, evacuation: input.evacuation, params: input.params };
  for (const lot of input.lots) {
    const item = items.get(lot.slug);
    if (!item || planned.has(lot.slug) || !isPooledFood(item)) continue;
    parts.push({ item, kcal: evaluateLot(lot, { unit: "kcal" }, item, opts).counted });
  }
  const own = food.reduce((s, l) => s + Math.min(l.current, l.target.quantity), 0);
  const surplus = usableFood(parts, input.cooking).kcal - own;
  if (surplus <= 0) return [...lines];

  const targets = new Set<StockLine>(open);
  return lines.map((l) => {
    if (!targets.has(l)) return l;
    const covered = surplus >= need - 0.5 ? l.gap : Math.floor((l.gap * surplus) / need);
    if (covered <= 0) return l;
    return { ...l, covered, gap: fixFloat(l.gap - covered), ratio: fixFloat(Math.min(1, (l.current + covered) / l.target.quantity)) };
  });
}
