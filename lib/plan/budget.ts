/**
 * Bütçeyle tamamlama planı (saf): plan eksikleri + birim fiyatlar + aylık bütçe → hedefe ulaşana kadar ay ay
 * satın alma listesi.
 *
 * - Öncelik: önce Kritik, sonra Önemli, sonra İyi olur ("Doktora sor" planlanmaz). Aynı öncelikte, bir günlük
 *   karşılama başına maliyeti (birim fiyat ÷ bir birimin karşıladığı gün) düşük olan önce.
 * - Her ay bütçe aşılmaz: sıradaki kalemden alınabildiği kadar birim alınır, artan bütçe sıradaki (daha ucuz)
 *   kalemlere kalır. Ay sonunda harcanmayan bütçe devretmez.
 * - Fiyatı bilinmeyen kalemler bütçe hesabına girmez ("fiyat bilinmiyor" listesi); bir birimi aylık bütçeden pahalı
 *   olanlar da ayrıca listelenir.
 * - Her ayın sonunda birikimli hazırlık skoru (lib/engine/score.ts ile aynı formül) hesaplanır.
 */
import type { Priority } from "@/lib/engine/types";

export type PriceSource = "order" | "estimate";

export interface BudgetLine {
  catalogItemId: string;
  name: string;
  priority: Priority;
  /** Hedef birimi */
  unit: string;
  target: number;
  current: number;
  /** Eksik (hedef biriminde) */
  gap: number;
  /** Bir satın alma biriminin hedef birimindeki karşılığı (paket varsa paket büyüklüğü, yoksa 1) */
  buyUnitSize: number;
  /** "paket (2 kg)" · "adet" · "L" */
  buyUnitLabel: string;
  /** Bir satın alma biriminin fiyatı (₺); bilinmiyorsa null */
  unitPrice: number | null;
  priceSource: PriceSource | null;
}

export interface BudgetPurchase {
  catalogItemId: string;
  name: string;
  priority: Priority;
  /** Satın alma birimi sayısı */
  units: number;
  buyUnitLabel: string;
  /** Hedef birimindeki karşılığı */
  quantity: number;
  unit: string;
  unitPrice: number;
  cost: number;
  /** Bu alımla kalemin hedefi tamamlanıyor mu */
  completes: boolean;
}

export interface BudgetMonth {
  /** "2026-12" */
  month: string;
  purchases: BudgetPurchase[];
  total: number;
  /** Ay sonundaki birikimli hazırlık skoru (0..1) */
  score: number;
  criticalScore: number;
}

export interface BudgetPlan {
  months: BudgetMonth[];
  startScore: number;
  startCriticalScore: number;
  /** Fiyatı bilinmeyen eksikler */
  unpriced: BudgetLine[];
  /** Bir birimi aylık bütçeden pahalı olanlar (bütçe artmadıkça alınamaz) */
  overBudget: BudgetLine[];
  /** Fiyatı bilinen eksiklerin tamamının maliyeti */
  totalCost: number;
  /** Fiyatı bilinen tüm eksikler planda tamamlanıyor mu */
  complete: boolean;
  /** maxMonths sınırına ulaşıldı */
  truncated: boolean;
}

export interface BudgetPlanInput {
  lines: BudgetLine[];
  monthlyBudget: number;
  /** "YYYY-MM" (ilk ay) */
  startMonth: string;
  /** Planın gün sayısı (bir günlük karşılama maliyeti için) */
  days: number;
  /** Skor ağırlıkları (params.score.weights) */
  weights: Record<Priority, number>;
  maxMonths?: number;
}

export const MAX_BUDGET_MONTHS = 36;
const PRIORITY_RANK: Record<Priority, number> = { kritik: 0, onemli: 1, iyi: 2, doktora: 3 };

const money = (n: number) => Math.round(n * 100) / 100;

export function addMonth(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  const idx = y * 12 + (m - 1) + n;
  return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, "0")}`;
}

/** Eksiği kapatmak için gereken satın alma birimi (yukarı yuvarlanmış). */
export function unitsNeeded(gap: number, buyUnitSize: number): number {
  if (!(gap > 0) || !(buyUnitSize > 0)) return 0;
  return Math.max(1, Math.ceil(gap / buyUnitSize - 1e-9));
}

/** Bir günlük karşılama maliyeti: birim fiyat ÷ (birimin karşıladığı gün = gün × birim / hedef). */
export function costPerDay(line: Pick<BudgetLine, "unitPrice" | "buyUnitSize" | "target">, days: number): number {
  if (line.unitPrice == null || !(line.target > 0) || !(line.buyUnitSize > 0) || !(days > 0)) return Infinity;
  return line.unitPrice / ((days * line.buyUnitSize) / line.target);
}

function score(lines: BudgetLine[], have: Map<string, number>, weights: Record<Priority, number>) {
  let sum = 0;
  let wSum = 0;
  let cSum = 0;
  let cwSum = 0;
  for (const l of lines) {
    const w = weights[l.priority] ?? 0;
    if (!(w > 0)) continue;
    const ratio = l.target > 0 ? Math.min(1, Math.max(0, (have.get(l.catalogItemId) ?? l.current) / l.target)) : 1;
    sum += w * ratio;
    wSum += w;
    if (l.priority === "kritik") {
      cSum += w * ratio;
      cwSum += w;
    }
  }
  const r = (x: number) => Math.round(x * 10000) / 10000;
  return { score: wSum > 0 ? r(sum / wSum) : 1, criticalScore: cwSum > 0 ? r(cSum / cwSum) : 1 };
}

export function planBudget(input: BudgetPlanInput): BudgetPlan {
  const maxMonths = Math.max(1, Math.min(input.maxMonths ?? MAX_BUDGET_MONTHS, 120));
  const budget = Number.isFinite(input.monthlyBudget) ? Math.max(0, input.monthlyBudget) : 0;
  const lines = input.lines.filter((l) => l.priority !== "doktora");
  const have = new Map(lines.map((l) => [l.catalogItemId, l.current]));
  const start = score(lines, have, input.weights);

  const needs = lines.filter((l) => l.gap > 0);
  const unpriced = needs.filter((l) => l.unitPrice == null || !(l.unitPrice > 0));
  const priced = needs.filter((l) => l.unitPrice != null && l.unitPrice > 0);
  const overBudget = priced.filter((l) => l.unitPrice! > budget);
  const plannable = priced
    .filter((l) => l.unitPrice! <= budget)
    .sort(
      (a, b) =>
        PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] ||
        costPerDay(a, input.days) - costPerDay(b, input.days) ||
        a.name.localeCompare(b.name, "tr") ||
        (a.catalogItemId < b.catalogItemId ? -1 : 1),
    );
  const remaining = new Map(plannable.map((l) => [l.catalogItemId, unitsNeeded(l.gap, l.buyUnitSize)]));
  const totalCost = money(priced.reduce((s, l) => s + unitsNeeded(l.gap, l.buyUnitSize) * l.unitPrice!, 0));

  const months: BudgetMonth[] = [];
  let truncated = false;
  while ([...remaining.values()].some((n) => n > 0)) {
    if (months.length >= maxMonths) {
      truncated = true;
      break;
    }
    let left = budget;
    const purchases: BudgetPurchase[] = [];
    for (const l of plannable) {
      const need = remaining.get(l.catalogItemId) ?? 0;
      if (need <= 0) continue;
      const price = l.unitPrice!;
      const units = Math.min(need, Math.floor((left + 1e-9) / price));
      if (units <= 0) continue;
      left = money(left - units * price);
      remaining.set(l.catalogItemId, need - units);
      const quantity = units * l.buyUnitSize;
      have.set(l.catalogItemId, (have.get(l.catalogItemId) ?? l.current) + quantity);
      purchases.push({
        catalogItemId: l.catalogItemId,
        name: l.name,
        priority: l.priority,
        units,
        buyUnitLabel: l.buyUnitLabel,
        quantity,
        unit: l.unit,
        unitPrice: price,
        cost: money(units * price),
        completes: need - units === 0,
      });
    }
    // Bu ay hiçbir şey alınamadıysa (olmamalı: her kalemin birimi bütçeye sığar) sonsuz döngüye girme.
    if (!purchases.length) break;
    months.push({
      month: addMonth(input.startMonth, months.length),
      purchases,
      total: money(purchases.reduce((s, p) => s + p.cost, 0)),
      ...score(lines, have, input.weights),
    });
  }

  return {
    months,
    startScore: start.score,
    startCriticalScore: start.criticalScore,
    unpriced,
    overBudget,
    totalCost,
    complete: !truncated && overBudget.length === 0 && [...remaining.values()].every((n) => n <= 0),
    truncated,
  };
}

/**
 * Kullanıcının yazdığı tutar: "2.500", "2500", "1.250,50", "99,9", "₺ 300" → sayı; boş → null; geçersiz → NaN.
 * Nokta binlik ayırıcı (Türkçe), virgül ondalıktır; yalnızca nokta varsa ve binlik düzenine uymuyorsa ondalık sayılır.
 */
export function parseMoneyInput(raw: string): number | null {
  const s = raw.replace(/[\s₺]|TL/gi, "");
  if (!s) return null;
  let normalized: string;
  if (s.includes(",")) normalized = s.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) normalized = s.replace(/\./g, "");
  else normalized = s;
  if (!/^\d+(\.\d+)?$/.test(normalized)) return Number.NaN;
  return Number(normalized);
}
