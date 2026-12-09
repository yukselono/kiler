/**
 * EXPIRY_SOON ve EXPIRED_STT / EXPIRED_TETT / EXPIRED_SKT (SPEC §7.1).
 *
 * - Etkin son gün = etiket tarihi; açıldıysa min(etiket, açılış + X gün).
 * - EXPIRY_SOON: 0 ≤ kalan gün ≤ en büyük eşik → eşik = kalan günün sığdığı EN KÜÇÜK eşik. Böylece her eşikte
 *   bir kez uyarı çıkar; atlanan eşikler (13 gün kala ilk kez görülen lot için 60/30) sonradan üretilmez.
 *   Bir sonraki eşiğe geçilince önceki eşiğin anahtarı aday listesinden düşer ve `reconcile` onu çözer.
 * - Süresi geçen (kalan gün < 0) lot: tarih türüne göre EXPIRED_STT (STT), EXPIRED_SKT (SKT, kontrol),
 *   EXPIRED_TETT (TETT ve türü "yok" olan tarihli lot). Eşik '0'.
 */
import { diffDays, formatDateTr, formatDaysLeft } from "@/lib/dates";
import type { DateType } from "@/lib/engine/types";
import { expiredAdvice, expiredTitle, expirySoonAdvice, expirySoonTitle } from "@/lib/alerts/messages";
import type { AlertCandidate, AlertLot, ExpiryPayload } from "@/lib/alerts/types";
import { effectiveExpiry, lotRef, type EffectiveExpiry, type RuleContext } from "./common";

type ExpiredRule = "EXPIRED_STT" | "EXPIRED_TETT" | "EXPIRED_SKT";

export function expiredRuleFor(dateType: DateType): ExpiredRule {
  switch (dateType) {
    case "STT":
      return "EXPIRED_STT";
    case "SKT":
    case "check":
      return "EXPIRED_SKT";
    default:
      return "EXPIRED_TETT";
  }
}

/** Artan sırada, tekrarsız, negatif olmayan eşikler. */
export function normalizeThresholds(values: readonly number[]): number[] {
  return [...new Set(values.filter((v) => Number.isFinite(v) && v >= 0).map((v) => Math.floor(v)))].sort(
    (a, b) => a - b,
  );
}

/** Kalan günün sığdığı en küçük eşik (yoksa null). */
export function expiryThresholdFor(daysLeft: number, thresholds: readonly number[]): number | null {
  if (daysLeft < 0) return null;
  for (const t of normalizeThresholds(thresholds)) if (daysLeft <= t) return t;
  return null;
}

function payload(
  lot: AlertLot,
  exp: EffectiveExpiry,
  daysLeft: number,
  thresholdDays: number,
  advice: string,
  ctx: RuleContext,
): ExpiryPayload {
  return {
    lot: lotRef(lot, ctx),
    effectiveExpiry: exp.date,
    effectiveExpiryText: formatDateTr(exp.date),
    expirySource: exp.source,
    daysLeft,
    daysLeftText: formatDaysLeft(daysLeft),
    thresholdDays,
    advice,
  };
}

function detail(p: ExpiryPayload): string {
  const dateText = p.expirySource === "opened" ? `Açıldıktan sonra son gün ${p.effectiveExpiryText}` : p.lot.dateText;
  return [dateText, p.daysLeftText, p.lot.locationName].filter(Boolean).join(" · ");
}

export function expiryRules(ctx: RuleContext): AlertCandidate[] {
  const thresholds = normalizeThresholds(ctx.alerts.expiryThresholds);
  const instant = new Set(ctx.alerts.instantExpiryThresholds);
  const out: AlertCandidate[] = [];

  for (const lot of ctx.activeLots) {
    const exp = effectiveExpiry(lot);
    if (!exp) continue;
    const daysLeft = diffDays(ctx.today, exp.date);

    if (daysLeft < 0) {
      const rule = expiredRuleFor(lot.dateType);
      const p = payload(lot, exp, daysLeft, 0, expiredAdvice(lot.dateType, exp.source), ctx);
      const urgent = rule !== "EXPIRED_TETT";
      out.push({
        rule,
        subjectType: "lot",
        subjectId: lot.id,
        threshold: "0",
        severity: urgent ? "critical" : "medium",
        channel: urgent ? "instant" : "digest",
        title: expiredTitle(lot.name, lot.dateType, exp.source),
        message: `${detail(p)}. ${p.advice}`,
        payload: p,
      });
      continue;
    }

    const t = expiryThresholdFor(daysLeft, thresholds);
    if (t === null) continue;
    const isInstant = instant.has(t);
    const p = payload(lot, exp, daysLeft, t, expirySoonAdvice(lot.dateType, exp.source), ctx);
    out.push({
      rule: "EXPIRY_SOON",
      subjectType: "lot",
      subjectId: lot.id,
      threshold: String(t),
      severity: isInstant ? "high" : "medium",
      channel: isInstant ? "instant" : "digest",
      title: expirySoonTitle(lot.name, daysLeft),
      message: `${detail(p)}. ${p.advice}`,
      payload: p,
    });
  }
  return out;
}
