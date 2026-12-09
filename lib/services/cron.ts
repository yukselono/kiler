/** Günlük iş (SPEC §7.3): her hane için hedefleri güncelle → kuralları değerlendir → e-postaları dağıt. */
import { asc } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { household } from "@/lib/db/schema";
import { evaluateHousehold } from "./alerts";
import { dispatchHousehold } from "./notify";

export interface DailyRunSummary {
  households: number;
  created: number;
  resolved: number;
  instantEmails: number;
  digestEmails: number;
  errors: { householdId: string; error: string }[];
}

export async function runDaily(db: Db, now = new Date()): Promise<DailyRunSummary> {
  const hhs = await db.select({ id: household.id }).from(household).orderBy(asc(household.createdAt));
  const summary: DailyRunSummary = { households: hhs.length, created: 0, resolved: 0, instantEmails: 0, digestEmails: 0, errors: [] };
  for (const { id } of hhs) {
    try {
      const ev = await evaluateHousehold(db, id, { now });
      summary.created += ev.created + ev.reopened;
      summary.resolved += ev.resolved;
      const d = await dispatchHousehold(db, id, now);
      summary.instantEmails += d.instantEmails;
      summary.digestEmails += d.digestEmails;
    } catch (err) {
      console.error(`[cron] hane ${id} başarısız:`, err);
      summary.errors.push({ householdId: id, error: err instanceof Error ? err.message : String(err) });
    }
  }
  return summary;
}
