/**
 * Aile tatbikatı kayıtları ve hatırlatması (SPEC §5.14). Hatırlatma, `check` tablosunda hane başına bir "drill"
 * görevidir: zamanı gelince CHECK_DUE uyarısı haftalık özete girer; tatbikat kaydedilince bir sonraki tarih
 * 182 gün ileri alınır ve açık uyarı çözülür.
 */
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { addDays } from "@/lib/dates";
import type { Db } from "@/lib/db/client";
import { check, drill } from "@/lib/db/schema";
import { DRILL_FIRST_REMINDER_DAYS, DRILL_INTERVAL_DAYS, DRILL_STEP_IDS } from "@/lib/drill/steps";
import { completeCheck } from "./lots";

const MAX_SEC = 6 * 3600;

export const drillInputSchema = z.object({
  durationSec: z.number().int().min(1).max(MAX_SEC),
  steps: z
    .array(z.object({ id: z.enum(DRILL_STEP_IDS), sec: z.number().int().min(0).max(MAX_SEC), skipped: z.boolean().optional() }))
    .max(DRILL_STEP_IDS.length),
  participants: z.number().int().min(1, "Katılan kişi sayısı en az 1 olmalı.").max(50, "Katılan kişi sayısı en fazla 50 olabilir.").nullish(),
  note: z.string().trim().max(1000, "Not en fazla 1000 karakter olabilir.").nullish(),
});
export type DrillInput = z.input<typeof drillInputSchema>;

/** Yeni hanenin tatbikat hatırlatması (ilki bir ay sonra). */
export function drillCheckValues(householdId: string, today: string) {
  return {
    householdId,
    kind: "drill" as const,
    intervalDays: DRILL_INTERVAL_DAYS,
    nextDueOn: addDays(today, DRILL_FIRST_REMINDER_DAYS),
  };
}

async function drillCheck(db: Db, householdId: string) {
  const [row] = await db
    .select()
    .from(check)
    .where(and(eq(check.householdId, householdId), eq(check.kind, "drill")))
    .limit(1);
  return row ?? null;
}

/** Son tatbikatlar (yeniden eskiye) ve bir sonraki hatırlatma tarihi. */
export async function drillOverview(db: Db, householdId: string, limit = 10) {
  const [history, schedule] = await Promise.all([
    db.select().from(drill).where(eq(drill.householdId, householdId)).orderBy(desc(drill.doneOn), desc(drill.createdAt)).limit(limit),
    drillCheck(db, householdId),
  ]);
  return { history, nextDueOn: schedule?.nextDueOn ?? null };
}

/**
 * Tatbikatı kaydeder; hatırlatmayı bugünden 182 gün sonraya alır (görev yoksa açar) ve açık "Bakım zamanı"
 * uyarısını çözer. Bir sonraki tarihi döndürür.
 */
export async function recordDrill(db: Db, householdId: string, userId: string | null, raw: DrillInput, today: string): Promise<string> {
  const input = drillInputSchema.parse(raw);
  return db.transaction(async (tx) => {
    await tx.insert(drill).values({
      householdId,
      doneOn: today,
      durationSec: input.durationSec,
      steps: input.steps,
      participants: input.participants ?? null,
      note: input.note || null,
      createdBy: userId,
    });
    const existing = await drillCheck(tx, householdId);
    if (existing) return (await completeCheck(tx, householdId, existing.id, today)) ?? addDays(today, DRILL_INTERVAL_DAYS);
    const next = addDays(today, DRILL_INTERVAL_DAYS);
    await tx.insert(check).values({ householdId, kind: "drill", intervalDays: DRILL_INTERVAL_DAYS, lastDoneOn: today, nextDueOn: next });
    return next;
  });
}

/** Kişisel veri dışa aktarımı (lib/export/personal.ts): tatbikat kayıtları, notlarıyla. */
export async function drillsForExport(db: Db, householdId: string) {
  const rows = await db.select().from(drill).where(eq(drill.householdId, householdId)).orderBy(desc(drill.doneOn));
  return rows.map((r) => ({
    doneOn: r.doneOn,
    scenario: r.scenario,
    durationSec: r.durationSec,
    steps: r.steps,
    participants: r.participants,
    note: r.note,
  }));
}
