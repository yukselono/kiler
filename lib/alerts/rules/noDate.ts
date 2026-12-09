/**
 * NO_DATE (SPEC §7.1): tarih gerektiren kalemin lotunda tarih yok ve lot en az `noDateGraceDays` gündür kayıtlı.
 * Düşük önem, özet: "tur modunda tamamla". Eşik 'nodate'.
 */
import { diffDays } from "@/lib/dates";
import { ADVICE } from "@/lib/alerts/messages";
import type { AlertCandidate } from "@/lib/alerts/types";
import { lotRef, validDate, type RuleContext } from "./common";

export function noDateRule(ctx: RuleContext): AlertCandidate[] {
  const grace = ctx.alerts.noDateGraceDays;
  const out: AlertCandidate[] = [];
  for (const lot of ctx.activeLots) {
    if (!lot.needsDate || validDate(lot.expiresOn)) continue;
    const created = validDate(lot.createdOn);
    if (!created) continue;
    const age = diffDays(created, ctx.today);
    if (age < grace) continue;
    const ref = lotRef(lot, ctx);
    out.push({
      rule: "NO_DATE",
      subjectType: "lot",
      subjectId: lot.id,
      threshold: "nodate",
      severity: "low",
      channel: "digest",
      title: `Tarih girilmemiş: ${lot.name}`,
      message: [ref.locationName ? `Konum: ${ref.locationName}.` : null, ADVICE.noDate].filter(Boolean).join(" "),
      payload: { lot: ref, daysWithoutDate: age, advice: ADVICE.noDate },
    });
  }
  return out;
}
