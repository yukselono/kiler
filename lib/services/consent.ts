/**
 * Sağlık bilgileri için hane düzeyinde açık rıza (KVKK md. 6; SPEC §16).
 *
 * - Rıza, hanede kişileri düzenleyebilen bir üye tarafından verilir; zamanı ve veren üye hanede saklanır.
 * - Rıza yokken kişilerin sağlık alanları kaydedilmez (upsertPerson boşaltır) ve öneri motoruna boş gider.
 * - Rıza geri alınınca hanedeki tüm kişilerin sağlık alanları silinir.
 * - Verme ve geri alma denetim kaydına (audit_log) yazılır; kayıtta sağlık bilgisi bulunmaz.
 *
 * Next.js'e bağlı değildir (testler PGlite ile çalıştırır); yetki kontrolü sunucu işlemlerinde yapılır.
 */
import { and, eq, isNotNull, isNull, or, sql } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { auditLog, household, person, user } from "@/lib/db/schema";
import { EMPTY_HEALTH_ROW } from "@/lib/person-fields";

export interface HealthConsent {
  givenAt: Date;
  /** Rızayı veren üyenin kimliği (hesabı silindiyse null) */
  givenBy: string | null;
  /** Rızayı veren üyenin görünen adı (ad yoksa e-posta) */
  givenByName: string | null;
}

export async function getHealthConsent(db: Db, householdId: string): Promise<HealthConsent | null> {
  const [row] = await db
    .select({ at: household.healthConsentAt, by: household.healthConsentBy, name: user.name, email: user.email })
    .from(household)
    .leftJoin(user, eq(user.id, household.healthConsentBy))
    .where(eq(household.id, householdId));
  if (!row?.at) return null;
  return { givenAt: row.at, givenBy: row.by, givenByName: row.name?.trim() || row.email || null };
}

export async function hasHealthConsent(db: Db, householdId: string): Promise<boolean> {
  const [row] = await db
    .select({ at: household.healthConsentAt })
    .from(household)
    .where(eq(household.id, householdId));
  return !!row?.at;
}

/** Hanede sağlık alanı dolu kişi sayısı (rıza öncesinden kalan kayıtları göstermek için). */
export async function countPeopleWithHealthData(db: Db, householdId: string): Promise<number> {
  return db.$count(
    person,
    and(
      eq(person.householdId, householdId),
      or(
        isNotNull(person.pregnancyDue),
        isNotNull(person.breastfeedingForPersonId),
        eq(person.hasRegularMeds, true),
        eq(person.medsPlanDiscussed, true),
        sql`coalesce(trim(${person.dietNote}), '') <> ''`,
      ),
    ),
  );
}

/** Açık rıza verir. Zaten verilmişse ilk rızanın zamanı ve sahibi korunur. */
export async function grantHealthConsent(db: Db, householdId: string, userId: string, now: Date = new Date()) {
  await db.transaction(async (tx) => {
    const rows = await tx
      .update(household)
      .set({ healthConsentAt: now, healthConsentBy: userId })
      .where(and(eq(household.id, householdId), isNull(household.healthConsentAt)))
      .returning({ id: household.id });
    if (rows.length === 0) return;
    await tx.insert(auditLog).values({
      householdId,
      userId,
      entity: "household",
      entityId: householdId,
      action: "health_consent_granted",
      at: now,
    });
  });
}

/** Hanedeki tüm kişilerin sağlık alanlarını siler; silinen kişi sayısını döner. */
export async function clearHealthData(db: Db, householdId: string): Promise<number> {
  const rows = await db
    .update(person)
    .set(EMPTY_HEALTH_ROW)
    .where(eq(person.householdId, householdId))
    .returning({ id: person.id });
  return rows.length;
}

/**
 * Rızayı geri alır: sağlık alanları tüm kişilerden silinir, rıza kaydı boşaltılır (tek işlemde).
 * Rıza hiç verilmemişse yalnızca (rıza öncesinden kalmış olabilecek) sağlık alanları silinir.
 */
export async function withdrawHealthConsent(db: Db, householdId: string, userId: string, now: Date = new Date()) {
  await db.transaction(async (tx) => {
    const [before] = await tx
      .select({ at: household.healthConsentAt })
      .from(household)
      .where(eq(household.id, householdId))
      .for("update");
    if (!before) throw new Error("Hane bulunamadı.");
    await clearHealthData(tx, householdId);
    await tx
      .update(household)
      .set({ healthConsentAt: null, healthConsentBy: null })
      .where(eq(household.id, householdId));
    await tx.insert(auditLog).values({
      householdId,
      userId,
      entity: "household",
      entityId: householdId,
      action: before.at ? "health_consent_withdrawn" : "health_data_cleared",
      at: now,
    });
  });
}
