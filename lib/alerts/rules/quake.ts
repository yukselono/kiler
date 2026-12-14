/**
 * QUAKE_NEARBY (SPEC §5.18): hanenin il merkezine yakın, hissedilecek büyüklükte deprem. Depremler durum
 * yükleyicisinde süzülür (son 72 saat, `isFeltNearby`); kural her biri için bir aday üretir, böylece uyarı
 * 72 saat açık kalır, sonra kendiliğinden çözülür.
 *
 * Anlık bildirimi zamanlanmış iş (/api/cron/deprem) deprem olur olmaz gönderir; bu yüzden kanal "digest":
 * günlük dağıtım, saatler sonra eskimiş bir e-posta göndermez. Zamanlanmış iş de aynı adayı bu modülden kurar.
 */
import type { AlertCandidate, AlertQuake } from "@/lib/alerts/types";
import { formatNumber } from "@/lib/i18n/tr";
import { formatKm, formatMagnitude, formatQuakeTime, quakeSeverity, quakeTitle } from "@/lib/quake/felt";
import type { RuleContext } from "./common";

export const QUAKE_THRESHOLD = "felt";

export function quakeCandidate(q: AlertQuake, tz: string): AlertCandidate {
  const at = formatQuakeTime(new Date(q.occurredAt), tz);
  const depth = q.depthKm != null ? `, derinlik ${formatNumber(Math.round(q.depthKm), 0)} km` : "";
  return {
    rule: "QUAKE_NEARBY",
    subjectType: "quake",
    subjectId: q.id,
    threshold: QUAKE_THRESHOLD,
    severity: quakeSeverity(q.magnitude, q.distanceKm),
    channel: "digest",
    title: quakeTitle(q.magnitude, q.distanceKm),
    message:
      `${q.place}, ${at} (M${formatMagnitude(q.magnitude)}${depth}; il merkezinize ${formatKm(q.distanceKm)}). ` +
      "Herkesin iyi olduğunu bildirin; gaz kokusu, su kaçağı ve hasarı kontrol edin, artçılara hazırlıklı olun.",
    payload: {
      quakeId: q.id,
      source: q.source,
      occurredAt: q.occurredAt,
      magnitude: q.magnitude,
      distanceKm: Math.round(q.distanceKm),
      depthKm: q.depthKm,
      place: q.place,
    },
  };
}

export function quakeRule(ctx: RuleContext): AlertCandidate[] {
  return (ctx.state.quakes ?? []).map((q) => quakeCandidate(q, ctx.state.household.timezone));
}
