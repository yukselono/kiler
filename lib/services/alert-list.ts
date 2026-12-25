/**
 * Uyarılar sayfası (SPEC §7.2): açık, bildirilmiş ve ertelenmiş uyarılar önem derecesine göre gruplu.
 * Süresi dolmuş erteleme "açık" sayılır (bkz. openAlerts).
 */
import { and, eq, inArray, lte, or } from "drizzle-orm";
import { z } from "zod";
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

/* ------------------------------------------------------------------ */
/* Topluca "Gördüm"                                                    */
/* ------------------------------------------------------------------ */

export const alertIdsSchema = z.array(z.uuid()).min(1).max(2000);
export const alertUndoSchema = z
  .array(z.object({ id: z.uuid(), state: z.enum(["open", "notified", "snoozed"]), snoozeUntil: z.iso.datetime({ offset: true }).nullable() }))
  .min(1)
  .max(2000);
export type AlertUndo = z.infer<typeof alertUndoSchema>;

/**
 * Ekranda görünen açık uyarıları birlikte "görüldü" yapar; "Geri al" için önceki durumları döner. Yalnızca verilen
 * kimlikler: sayfa açıldıktan sonra çıkmış, görülmemiş uyarı kapanmaz. Ertelenmiş (süresi dolmamış) uyarıya dokunulmaz.
 */
export async function acknowledgeAlerts(db: Db, householdId: string, rawIds: string[], now = new Date()): Promise<AlertUndo> {
  const ids = alertIdsSchema.parse(rawIds);
  return db.transaction(async (tx) => {
    const rows = await tx
      .select({ id: alert.id, state: alert.state, snoozeUntil: alert.snoozeUntil })
      .from(alert)
      .where(
        and(
          eq(alert.householdId, householdId),
          inArray(alert.id, ids),
          or(inArray(alert.state, ["open", "notified"]), and(eq(alert.state, "snoozed"), lte(alert.snoozeUntil, now))),
        ),
      )
      .for("update");
    if (!rows.length) return [];
    await tx.update(alert).set({ state: "acknowledged" }).where(inArray(alert.id, rows.map((r) => r.id)));
    return rows.map((r) => ({ id: r.id, state: r.state as AlertUndo[number]["state"], snoozeUntil: r.snoozeUntil?.toISOString() ?? null }));
  });
}

/** Topluca kapatmayı geri alır; bu arada kendiliğinden çözülen uyarı yeniden açılmaz. */
export async function restoreAlerts(db: Db, householdId: string, raw: AlertUndo): Promise<void> {
  const prev = alertUndoSchema.parse(raw);
  await db.transaction(async (tx) => {
    const groups = Map.groupBy(prev, (p) => `${p.state}|${p.state === "snoozed" ? (p.snoozeUntil ?? "") : ""}`);
    for (const g of groups.values()) {
      const { state, snoozeUntil } = g[0];
      await tx
        .update(alert)
        .set({ state, snoozeUntil: state === "snoozed" && snoozeUntil ? new Date(snoozeUntil) : null })
        .where(and(eq(alert.householdId, householdId), eq(alert.state, "acknowledged"), inArray(alert.id, g.map((p) => p.id))));
    }
  });
}
