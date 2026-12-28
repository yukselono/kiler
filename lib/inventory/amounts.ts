/**
 * Envanterde görünen toplamlar (saf; SPEC §5.4): kaydın litresi, kilosu, enerjisi ve kalorisi ile grubun toplamı.
 * "6 adet" suyun 54 L olduğunu gösterir. Miktarlar planın saydığıyla aynı hesaptan gelir (`stockLotInput`).
 */
import type { CatalogItem, Lot } from "@/lib/db/schema";
import { autonomyItemKind } from "@/lib/engine/autonomy";
import { evaluateLot } from "@/lib/engine/gap";
import type { Params } from "@/lib/engine/params";
import { convertUnit, normalizeUnit } from "@/lib/engine/units";
import { formatNumber } from "@/lib/i18n/tr";
import { type Amount, amountText } from "./amount-text";
import { type FoodFacts, unitSize } from "./food-pack";
import { packNames, type StockProduct, stockLotInput } from "./stock-input";

type TotalKind = "drinking" | "hygiene" | "food" | "power" | "battery";

export interface LotAmounts {
  /** Bir birimin boyu ("6 adet" suda 9 L) */
  each: Amount | null;
  /** Kaydın tamamı: litre, kilo ya da Wh */
  size: Amount | null;
  kcal: Amount | null;
  /** Grup toplamına giren kısım (tarihi geçen ve miktarı olanaksız kayıt girmez) */
  counted: (Amount & { kind: TotalKind }) | null;
}

export interface AmountRow {
  lot: Lot;
  item: Pick<CatalogItem, "slug" | "unit" | "category" | "ruleKey" | "packSize" | "packUnit" | "kcalPerPack">;
  product: StockProduct | null;
}

const TARGET: Record<TotalKind, string> = { drinking: "L", hygiene: "L", food: "kcal", power: "Wh", battery: "adet" };

function totalKind(item: AmountRow["item"]): TotalKind | null {
  switch (autonomyItemKind(item)) {
    case "water":
      return item.ruleKey === "water.hygiene" ? "hygiene" : "drinking";
    case "food":
      return "food";
    case "powerbank":
      return "power";
    case "battery_aa":
    case "battery_aaa":
      return "battery";
    default:
      return null;
  }
}

export function lotAmounts({ lot: l, item, product }: AmountRow, opts: { facts: FoodFacts; params: Params; today: string }): LotAmounts {
  const input = stockLotInput(l, product, item, opts.facts);
  const voltage = opts.params.energy.nominalVoltage;
  const inWh = (a: Amount): Amount => (normalizeUnit(a.unit) === "mAh" ? { ...a, value: convertUnit(a.value, "mAh", "Wh", voltage) ?? a.value, unit: "Wh" } : a);

  const one = unitSize({ quantity: l.quantity, unit: l.unit, product: product && { packSize: product.packSize, packUnit: product.packUnit, kcalPerPack: product.kcalPerPack } }, item, packNames(l, product), opts.facts);
  const each = one && inWh({ value: one.size, unit: one.unit, approx: one.approx });
  const size = each ? { ...each, value: each.value * l.quantity } : normalizeUnit(l.unit) === "mAh" ? inWh({ value: l.quantity, unit: "mAh", approx: false }) : null;

  const kind = totalKind(item);
  if (!kind) return { each, size, kcal: null, counted: null };
  const e = evaluateLot(input, { unit: TARGET[kind] }, item, { today: opts.today, planEnd: opts.today, days: 0, evacuation: false, params: opts.params });
  const approx = kind === "food" ? !product?.kcalPerPack && normalizeUnit(l.unit) !== "kcal" : (each?.approx ?? false);
  const known = e.state !== "unconvertible" && e.state !== "implausible";
  return {
    each,
    size,
    kcal: kind === "food" && known && e.amount > 0 && normalizeUnit(l.unit) !== "kcal" ? { value: e.amount, unit: "kcal", approx } : null,
    counted: e.counted > 0 ? { kind, value: e.counted, unit: TARGET[kind], approx } : null,
  };
}

/** Satırda miktarın yanında görünenler; "750 g" gibi zaten yazanı yinelemez */
export const amountParts = (a: LotAmounts): string[] => [a.size, a.kcal].flatMap((x) => (x ? [amountText(x)] : []));

const LABEL: Record<TotalKind, string> = { drinking: "içme", hygiene: "hijyen", food: "", power: "", battery: "pil" };

/** Grup başlığı: "59 L içme", "50 L hijyen", "≈ 71.200 kcal", "148 Wh", "40 pil" */
export function groupTotals(amounts: readonly LotAmounts[]): string[] {
  const sums = new Map<TotalKind, Amount>();
  for (const { counted: c } of amounts) {
    if (!c) continue;
    const sum = sums.get(c.kind);
    sums.set(c.kind, { unit: c.unit, value: (sum?.value ?? 0) + c.value, approx: c.approx || !!sum?.approx });
  }
  return (Object.keys(TARGET) as TotalKind[]).flatMap((kind) => {
    const sum = sums.get(kind);
    if (!sum) return [];
    const text = kind === "battery" ? formatNumber(sum.value, 0) : amountText(sum);
    return [LABEL[kind] ? `${text}\u00a0${LABEL[kind]}` : text];
  });
}
