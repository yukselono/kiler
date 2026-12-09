/**
 * Uyarılar sayfası (SPEC §7.2): açık, bildirilmiş ve ertelenmiş uyarılar önem derecesine göre gruplu.
 * Süresi dolmuş erteleme "açık" sayılır (bkz. openAlerts).
 */
import { and, eq, inArray } from "drizzle-orm";
import { todayInTz } from "@/lib/dates";
import type { Db } from "@/lib/db/client";
import { type AlertRow, alert } from "@/lib/db/schema";

export const SEVERITY_ORDER = ["critical", "high", "medium", "low"] as const;
export type Severity = (typeof SEVERITY_ORDER)[number];

export interface AlertGroup {
  severity: Severity;
  /** Önce açık olanlar (en yeni üstte), sonra ertelenenler (en erken biten üstte) */
  alerts: (AlertRow & { snoozedUntilIso: string | null })[];
}

export async function listAlertGroups(
  db: Db,
  householdId: string,
  opts: { now?: Date; timezone?: string } = {},
): Promise<{ groups: AlertGroup[]; activeCount: number; snoozedCount: number }> {
  const now = opts.now ?? new Date();
  const rows = await db
    .select()
    .from(alert)
    .where(and(eq(alert.householdId, householdId), inArray(alert.state, ["open", "notified", "snoozed"])));
  const snoozed = (a: AlertRow) => a.state === "snoozed" && a.snoozeUntil != null && a.snoozeUntil > now;
  const groups: AlertGroup[] = [];
  for (const severity of SEVERITY_ORDER) {
    const list = rows
      .filter((a) => a.severity === severity)
      .map((a) => ({ ...a, snoozedUntilIso: snoozed(a) ? todayInTz(opts.timezone, a.snoozeUntil!) : null }))
      .sort((a, b) => {
        const sa = a.snoozedUntilIso ? 1 : 0;
        const sb = b.snoozedUntilIso ? 1 : 0;
        if (sa !== sb) return sa - sb;
        if (sa) return a.snoozeUntil!.getTime() - b.snoozeUntil!.getTime();
        return b.lastSeenAt.getTime() - a.lastSeenAt.getTime();
      });
    if (list.length) groups.push({ severity, alerts: list });
  }
  const snoozedCount = rows.filter(snoozed).length;
  return { groups, activeCount: rows.length - snoozedCount, snoozedCount };
}
