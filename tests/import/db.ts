/** İçe/dışa aktarma testleri için bellek içi Postgres (PGlite) + göçler + genel katalog + küçük fikstürler. */
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { loadCatalogSeed, toCatalogRow } from "@/lib/catalog/seed";
import type { Db } from "@/lib/db/client";
import * as schema from "@/lib/db/schema";

export async function createImportTestDb(): Promise<{ db: Db; client: PGlite }> {
  const client = new PGlite();
  const pg = drizzle(client, { schema });
  await migrate(pg, { migrationsFolder: "./drizzle" });
  const db = pg as unknown as Db;
  const rows = loadCatalogSeed().map((item, i) => toCatalogRow(item, i));
  await db.insert(schema.catalogItem).values(rows.map((r) => ({ ...r, sensitivities: [...r.sensitivities] })));
  return { db, client };
}

export async function makeHouseholdFixture(db: Db) {
  const userId = `u_${randomUUID()}`;
  await db.insert(schema.user).values({ id: userId, name: "Test", email: `${userId}@example.com`, emailVerified: true });
  const [hh] = await db.insert(schema.household).values({ name: "Evimiz" }).returning();
  await db.insert(schema.membership).values({ householdId: hh.id, userId, role: "owner" });
  const [plan] = await db.insert(schema.plan).values({ householdId: hh.id, name: "Ev (14 gün)", days: 14 }).returning();
  const [bag] = await db
    .insert(schema.plan)
    .values({ householdId: hh.id, name: "Acil çanta", days: 3, evacuation: true, sort: 1 })
    .returning();
  const [kiler] = await db.insert(schema.location).values({ householdId: hh.id, name: "Kiler", qrToken: randomUUID() }).returning();
  return { userId, householdId: hh.id, planId: plan.id, bagPlanId: bag.id, locationId: kiler.id };
}
