/**
 * MISSING_CRITICAL ve BELOW_TARGET (SPEC §7.1).
 *
 * - Kritik kalem hedefin altında (oran < 1) → MISSING_CRITICAL, yüksek, anlık, eşik '100'.
 *   (Dağıtıcı bunları günde en fazla bir anlık e-postada toplar; sonrasında özette görünür — bkz. schedule.ts.)
 * - Önemli / İyi olur kalem oran < belowTargetRatio → BELOW_TARGET, düşük, özet, eşik '80' (oran × 100).
 * Nesne: hedef, kimlik `${planId}:${slug}`.
 */
import { formatNumber } from "@/lib/i18n/tr";
import type { AlertCandidate, AlertStockLine, StockPayload } from "@/lib/alerts/types";
import { cmp, type RuleContext } from "./common";

/** Verilen oran geçerliyse [0,1]'e sıkıştırılır; değilse current / quantity'den hesaplanır. */
export function stockRatio(line: Pick<AlertStockLine, "ratio" | "quantity" | "current">): number {
  if (Number.isFinite(line.ratio)) return Math.min(1, Math.max(0, line.ratio));
  if (!(line.quantity > 0)) return 1;
  return Math.min(1, Math.max(0, line.current / line.quantity));
}

function stockPayload(line: AlertStockLine, ratio: number, thresholdPercent: number): StockPayload {
  return {
    planId: line.planId,
    planName: line.planName,
    slug: line.slug,
    name: line.name,
    priority: line.priority,
    target: line.quantity,
    current: line.current,
    gap: Math.max(0, line.quantity - line.current),
    unit: line.unit,
    ratio,
    percent: Math.floor(ratio * 100 + 1e-9),
    thresholdPercent,
  };
}

const n = (v: number) => formatNumber(v, 2);
/** Sayılmayan stok açıklaması (valf tipi uyumsuz kartuşlar) mesajın sonuna eklenir. */
const note = (line: AlertStockLine) => (line.stockNote ? ` ${line.stockNote}` : "");

export function stockRules(ctx: RuleContext): AlertCandidate[] {
  const below = ctx.alerts.belowTargetRatio;
  const belowPercent = Math.round(below * 100);
  const lines = [...(ctx.state.stockLines ?? [])].sort(
    (a, b) => cmp(a.planId, b.planId) || cmp(a.slug, b.slug),
  );
  const out: AlertCandidate[] = [];
  for (const line of lines) {
    if (!(line.quantity > 0)) continue;
    const ratio = stockRatio(line);
    const subjectId = `${line.planId}:${line.slug}`;

    if (line.priority === "kritik" && ratio < 1) {
      const p = stockPayload(line, ratio, 100);
      out.push({
        rule: "MISSING_CRITICAL",
        subjectType: "target",
        subjectId,
        threshold: "100",
        severity: "high",
        channel: "instant",
        title: `Kritik eksik: ${line.name}`,
        message: `Hedef ${n(p.target)} ${p.unit}, mevcut ${n(p.current)} ${p.unit}, eksik ${n(p.gap)} ${p.unit} (${line.planName}).${note(line)}`,
        payload: p,
      });
    } else if ((line.priority === "onemli" || line.priority === "iyi") && ratio < below) {
      const p = stockPayload(line, ratio, belowPercent);
      out.push({
        rule: "BELOW_TARGET",
        subjectType: "target",
        subjectId,
        threshold: String(belowPercent),
        severity: "low",
        channel: "digest",
        title: `Hedefin altında: ${line.name}`,
        message: `Karşılanma %${p.percent}: ${n(p.current)} / ${n(p.target)} ${p.unit} (${line.planName}).${note(line)}`,
        payload: p,
      });
    }
  }
  return out;
}
