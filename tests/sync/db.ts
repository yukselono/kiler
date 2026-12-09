/** Senkron testleri için bellek içi Postgres (PGlite) + Drizzle göçleri ve küçük bir hane fikstürü. */
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import type { Db } from "@/lib/db/client";
import * as schema from "@/lib/db/schema";

export async function createTestDb(): Promise<{ db: Db; client: PGlite }> {
  const client = new PGlite();
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder: "./drizzle" });
  return { db: db as unknown as Db, client };
}

export async function makeUser(db: Db, name = "Test") {
  const id = `u_${randomUUID()}`;
  const [row] = await db.insert(schema.user).values({ id, name, email: `${id}@example.com`, emailVerified: true }).returning();
  return row;
}

export const token = () => randomUUID().replace(/-/g, "").slice(0, 22);

/** Sahip + düzenleyici + izleyici, iki konum, üç katalog kalemi (biri haneye özel). */
export async function seedHousehold(db: Db, name = "Evimiz") {
  const owner = await makeUser(db, "Sahip");
  const editor = await makeUser(db, "Düzenleyici");
  const viewer = await makeUser(db, "İzleyici");
  const [hh] = await db.insert(schema.household).values({ name }).returning();
  await db.insert(schema.membership).values([
    { householdId: hh.id, userId: owner.id, role: "owner" },
    { householdId: hh.id, userId: editor.id, role: "editor" },
    { householdId: hh.id, userId: viewer.id, role: "viewer" },
  ]);
  const [kiler, balkon] = await db
    .insert(schema.location)
    .values([
      { householdId: hh.id, name: "Kiler", qrToken: token(), sort: 1 },
      { householdId: hh.id, name: "Balkon dolabı", qrToken: token(), sort: 2 },
    ])
    .returning();
  const [su, konserve, pil] = await db
    .insert(schema.catalogItem)
    .values([
      { slug: `icme-suyu-${randomUUID()}`, name: "İçme suyu", category: "Su", unit: "L", dateTypeDefault: "TETT", packSize: 5, packUnit: "L", sort: 1 },
      { slug: `protein-${randomUUID()}`, name: "Protein konservesi", category: "Gıda", unit: "kcal", dateTypeDefault: "TETT", packSize: 160, packUnit: "g", kcalPerPack: 300, sort: 2 },
      { slug: `pil-${randomUUID()}`, name: "Pil AA", category: "Enerji", unit: "adet", dateTypeDefault: "SKT", householdId: hh.id, sort: 3 },
    ])
    .returning();
  return { owner, editor, viewer, household: hh, locations: { kiler, balkon }, items: { su, konserve, pil } };
}

export type Seed = Awaited<ReturnType<typeof seedHousehold>>;
