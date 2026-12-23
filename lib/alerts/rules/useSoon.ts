/**
 * USE_SOON (SPEC §5.21, §7.1): miktarı son tarihe kadar rahatça bitirmek için tüketmeye başlama zamanı geldi.
 *
 * Yalnızca tüketilen ürünler (STT/TETT) ve en büyük EXPIRY_SOON eşiğinden uzak tarihler: yaklaşınca sözü EXPIRY_SOON alır,
 * aynı ürün için iki uyarı birden durmaz. Haftalık özetle gider. Eşik = son tarih: tarih değişirse yeni uyarı açılır.
 */
import { buildUsePlan } from "@/lib/inventory/use-plan";
import { householdUse } from "@/lib/inventory/household-use";
import { DEFAULT_PARAMS } from "@/lib/engine/params";
import { formatDateTr } from "@/lib/dates";
import { startUsingAdvice, startUsingTitle } from "@/lib/alerts/messages";
import type { AlertCandidate } from "@/lib/alerts/types";
import { effectiveExpiry, lotRef, type RuleContext } from "./common";

export function useSoonRule(ctx: RuleContext): AlertCandidate[] {
  const { usePacksPerMonth, useMarginDays, expiryThresholds } = ctx.alerts;
  const params = { ...DEFAULT_PARAMS, ...ctx.state.params };
  const soonest = Math.max(0, ...expiryThresholds);
  const plan = buildUsePlan(
    ctx.activeLots.map((l) => ({ ...l, expiry: effectiveExpiry(l)?.date ?? null })),
    ctx.today,
    {
      packsPerMonth: usePacksPerMonth,
      marginDays: useMarginDays,
      use: householdUse(ctx.state.people ?? [], ctx.today, params, ctx.state.pets),
      formulaBoxG: params.food.formulaBoxG,
      rates: ctx.state.useRates,
    },
  );
  const out: AlertCandidate[] = [];
  for (const e of plan) {
    if (e.kind !== "consume" || !e.due || e.daysLeft <= soonest) continue;
    const lot = ctx.lotById.get(e.lotId)!;
    const ref = lotRef(lot, ctx);
    const advice = startUsingAdvice(e.tooMany);
    out.push({
      rule: "USE_SOON",
      subjectType: "lot",
      subjectId: lot.id,
      threshold: e.expiry,
      severity: "medium",
      channel: "digest",
      title: startUsingTitle(lot.name),
      message: `${[ref.quantityText, ref.dateText, ref.locationName].filter(Boolean).join(" · ")}. ${advice}`,
      payload: { lot: ref, effectiveExpiry: e.expiry, effectiveExpiryText: formatDateTr(e.expiry), startOn: e.start, tooMany: e.tooMany, advice },
    });
  }
  return out;
}
