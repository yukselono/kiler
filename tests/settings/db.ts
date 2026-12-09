/** Ayarlar testleri için bellek içi Postgres (PGlite) + Drizzle göçleri ve küçük fikstürler. */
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

export async function makeUser(db: Db, over: Partial<typeof schema.user.$inferInsert> = {}) {
  const id = over.id ?? `u_${randomUUID()}`;
  const [row] = await db
    .insert(schema.user)
    .values({ id, name: "", email: `${id}@example.com`, emailVerified: true, ...over })
    .returning();
  return row;
}

export async function makeHousehold(
  db: Db,
  owner: { id: string },
  over: Partial<typeof schema.household.$inferInsert> = {},
) {
  const [hh] = await db
    .insert(schema.household)
    .values({ name: "Evimiz", ...over })
    .returning();
  await db.insert(schema.membership).values({ householdId: hh.id, userId: owner.id, role: "owner" });
  return hh;
}

export async function addMember(db: Db, householdId: string, userId: string, role: "owner" | "editor" | "viewer") {
  await db.insert(schema.membership).values({ householdId, userId, role });
}
