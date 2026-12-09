/** Günlük iş testleri için fikstürler: katalog tohumlu PGlite + anlık uyarı üreten bir hane. */
import { eq } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import * as schema from "@/lib/db/schema";
import { makeHouseholdFixture } from "../import/db";

/** 2026-12-09 12:00 Türkiye: sessiz saat dışında, çarşamba (özet günü değil ama ilk özet her zaman gönderilir). */
export const NOW = new Date("2026-12-09T09:00:00Z");
export const HOUR = 3_600_000;
export const DAY = 86_400_000;

export async function catalogId(db: Db, slug: string) {
  const [row] = await db.select({ id: schema.catalogItem.id }).from(schema.catalogItem).where(eq(schema.catalogItem.slug, slug));
  return row.id;
}

/** Tarihi geçmiş SKT'li lot → EXPIRED_SKT (anlık, kritik) uyarısı. */
export async function makeAlertingHousehold(db: Db) {
  const ctx = await makeHouseholdFixture(db);
  const [l] = await db
    .insert(schema.lot)
    .values({
      householdId: ctx.householdId,
      catalogItemId: await catalogId(db, "pil-aa"),
      quantity: 4,
      unit: "adet",
      dateType: "SKT",
      expiresOn: "2026-11-01",
      createdBy: ctx.userId,
      updatedBy: ctx.userId,
    })
    .returning();
  return { ...ctx, lotId: l.id };
}

export async function deliveriesFor(db: Db, userId: string) {
  return db.select().from(schema.alertDelivery).where(eq(schema.alertDelivery.userId, userId));
}

/** Ortam değişkenlerini test süresince değiştirir; dönen fonksiyon eski hâline getirir. */
export function withEnv(vars: Record<string, string | undefined>) {
  const old: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(vars)) {
    old[k] = process.env[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  return () => {
    for (const [k, v] of Object.entries(old)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  };
}
