/**
 * MISSING_CRITICAL, BELOW_TARGET ve BAG_PACK (SPEC §7.1).
 *
 * - Kritik kalem hedefin altında (oran < 1) → MISSING_CRITICAL, yüksek, anlık, eşik '100'.
 *   (Dağıtıcı bunları günde en fazla bir anlık e-postada toplar; sonrasında özette görünür — bkz. schedule.ts.)
 * - Önemli / İyi olur kalem oran < belowTargetRatio → BELOW_TARGET, düşük, özet, eşik '80' (oran × 100).
 * - Çantada eksik ama evde bulunan kalem satın alınacak bir eksik değildir: ayrı uyarı açılmaz, hepsi plan başına tek
 *   BAG_PACK uyarısında ("çantaya koyun", orta, özet) toplanır. Böylece stok ekleyince eksik uyarısı kapanır.
 * Nesne: hedef, kimlik `${planId}:${slug}` (BAG_PACK: `${planId}:bag`).
 * - Yeni hanede kritik eksikler ilk NEW_HOUSEHOLD_QUIET_DAYS gün bildirilmez (kullanıcı henüz stok giriyor): uyarı
 *   oluşur ve uygulamada görünür, ama e-posta ve anlık bildirim kuruluştan sonraki 3. gün 08:00'den önce gitmez.
 */
import { addDays } from "@/lib/dates";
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

/** Çanta uyarısında adı yazılan en çok kalem */
const PACK_NAMES = 8;

/** Yeni hanede kritik eksik bildiriminin beklediği gün sayısı. */
export const NEW_HOUSEHOLD_QUIET_DAYS = 3;
/** Bekleme bitince bildirimin gidebileceği yerel saat (varsayılan sessiz saat bitimi). */
const QUIET_END_HOUR = 8;

export function stockRules(ctx: RuleContext): AlertCandidate[] {
  const createdOn = ctx.state.household.createdOn;
  const quietUntil = createdOn ? addDays(createdOn, NEW_HOUSEHOLD_QUIET_DAYS) : null;
  // createdOn > today olamaz (saat farkı ya da sahte saatli test): o durumda bekletilmez.
  const notBefore =
    createdOn && quietUntil && createdOn <= ctx.today && ctx.today < quietUntil ? { date: quietUntil, hour: QUIET_END_HOUR } : undefined;
  const below = ctx.alerts.belowTargetRatio;
  const belowPercent = Math.round(below * 100);
  const lines = [...(ctx.state.stockLines ?? [])].sort(
    (a, b) => cmp(a.planId, b.planId) || cmp(a.slug, b.slug),
  );
  const out: AlertCandidate[] = [];
  const pack = new Map<string, { planName: string; names: string[] }>();
  for (const line of lines) {
    if (!(line.quantity > 0)) continue;
    const ratio = stockRatio(line);
    const subjectId = `${line.planId}:${line.slug}`;
    const missing = line.priority === "kritik" ? ratio < 1 : (line.priority === "onemli" || line.priority === "iyi") && ratio < below;
    if (missing && line.atHome) {
      const p = pack.get(line.planId) ?? { planName: line.planName, names: [] };
      p.names.push(line.name);
      pack.set(line.planId, p);
      continue;
    }

    if (line.priority === "kritik" && ratio < 1) {
      const p = stockPayload(line, ratio, 100);
      out.push({
        rule: "MISSING_CRITICAL",
        subjectType: "target",
        subjectId,
        threshold: "100",
        severity: "high",
        channel: "instant",
        title: `${line.evacuation ? "Çantada kritik eksik" : "Kritik eksik"}: ${line.name}`,
        message: `Hedef ${n(p.target)} ${p.unit}, mevcut ${n(p.current)} ${p.unit}, eksik ${n(p.gap)} ${p.unit} (${line.planName}).${note(line)}`,
        payload: p,
        ...(notBefore ? { notBefore } : {}),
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
        title: `${line.evacuation ? "Çantada hedefin altında" : "Hedefin altında"}: ${line.name}`,
        message: `Karşılanma %${p.percent}: ${n(p.current)} / ${n(p.target)} ${p.unit} (${line.planName}).${note(line)}`,
        payload: p,
      });
    }
  }
  for (const [planId, { planName, names }] of pack) {
    names.sort((a, b) => a.localeCompare(b, "tr"));
    const more = names.length - PACK_NAMES;
    out.push({
      rule: "BAG_PACK",
      subjectType: "target",
      subjectId: `${planId}:bag`,
      threshold: "pack",
      severity: "medium",
      channel: "digest",
      title: names.length === 1 ? `Acil çantaya koyun: ${names[0]}` : `Acil çantaya koyun: ${names.length} kalem evde var`,
      message: `${names.length === 1 ? "Evde var, çantada yok" : names.slice(0, PACK_NAMES).join(", ") + (more > 0 ? ` ve ${more} kalem daha` : "")} (${planName}).`,
      payload: { planId, planName, names },
    });
  }
  return out;
}
