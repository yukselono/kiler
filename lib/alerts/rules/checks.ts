/**
 * CHECK_DUE (SPEC §7.1): bakım zamanı geldi (son tarih ≤ bugün). Orta önem, özet; eşik = son tarih,
 * böylece kontrol yapılıp bir sonraki tarih ileri alınınca eski uyarı çözülür, yenisi zamanı gelince açılır.
 * Lota bağlı kontrolde lot etkin değilse (tüketildi, atıldı …) ya da listede yoksa uyarı üretilmez.
 */
import { diffDays, formatDateTr } from "@/lib/dates";
import type { AlertCandidate } from "@/lib/alerts/types";
import { cmp, isActiveLot, lotRef, validDate, type RuleContext } from "./common";

export function checkDueRule(ctx: RuleContext): AlertCandidate[] {
  const checks = [...(ctx.state.checks ?? [])].sort((a, b) => cmp(a.id, b.id));
  const out: AlertCandidate[] = [];
  for (const check of checks) {
    const due = validDate(check.nextDueOn);
    if (!due || due > ctx.today) continue;

    let lot = null;
    if (check.lotId) {
      const found = ctx.lotById.get(check.lotId);
      if (!found || !isActiveLot(found)) continue;
      lot = lotRef(found, ctx);
    }
    const locationId = check.locationId ?? lot?.locationId ?? null;
    const locationName = (locationId ? ctx.locationById.get(locationId)?.name : null) ?? lot?.locationName ?? null;
    const lastDone = validDate(check.lastDoneOn);
    const daysOverdue = diffDays(due, ctx.today);

    const parts = [
      daysOverdue === 0 ? `Son gün bugün (${formatDateTr(due)})` : `Son gün ${formatDateTr(due)}, ${daysOverdue} gün gecikti`,
      lastDone ? `son yapılan ${formatDateTr(lastDone)}` : null,
      locationName,
    ].filter(Boolean);

    out.push({
      rule: "CHECK_DUE",
      subjectType: "check",
      subjectId: check.id,
      threshold: due,
      severity: "medium",
      channel: "digest",
      title: `Bakım zamanı: ${check.label}`,
      message: `${parts.join(" · ")}.`,
      payload: {
        checkId: check.id,
        kind: check.kind,
        label: check.label,
        nextDueOn: due,
        nextDueText: formatDateTr(due),
        lastDoneOn: lastDone,
        lastDoneText: lastDone ? formatDateTr(lastDone) : null,
        daysOverdue,
        lot,
        locationId,
        locationName,
      },
    });
  }
  return out;
}
