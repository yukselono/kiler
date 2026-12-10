/**
 * Alışveriş listesinde mağaza / temin yeri serbest metindir: grup yeniden adlandırılınca alınmamış satırlar taşınır,
 * katalog kalemleri için yeni ad tercih olarak hatırlanır, alınmış satırlar ve başka haneler etkilenmez.
 */
import type { PGlite } from "@electric-sql/pglite";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db/client";
import * as schema from "@/lib/db/schema";
import { addToList, groupByStore, listAddInputSchema, listItems, renameStore, storeNameSchema } from "@/lib/services/list";
import { createImportTestDb } from "../import/db";
import { makeUser } from "../settings/db";
import { catalogId, onboard } from "./helpers";

let db: Db;
let client: PGlite;
let householdId: string;
let otherHouseholdId: string;
let userId: string;
let water: string;

beforeAll(async () => {
  ({ db, client } = await createImportTestDb());
  const u = await makeUser(db);
  userId = u.id;
  householdId = await onboard(db, u.id, { createBagPlan: false });
  otherHouseholdId = await onboard(db, (await makeUser(db)).id, { name: "Komşu", createBagPlan: false });
  water = await catalogId(db, "icme-suyu");
}, 60_000);

afterAll(async () => {
  await client?.close();
});

describe("mağaza adı serbest metin", () => {
  it("listede olmayan bir yer yazılabilir; boş ve çok uzun ad reddedilir", () => {
    expect(storeNameSchema.parse("  semt pazarı ")).toBe("semt pazarı");
    expect(storeNameSchema.safeParse("   ").success).toBe(false);
    expect(storeNameSchema.safeParse("x".repeat(61)).success).toBe(false);
    expect(listAddInputSchema.parse({ catalogItemId: null, title: "Mum", quantity: 1, unit: "adet", store: "Koçtaş" }).store).toBe("Koçtaş");
  });

  it("grup yeniden adlandırılır: alınmamış satırlar taşınır, tercih hatırlanır, alınmışlar ve başka hane değişmez", async () => {
    await addToList(db, householdId, userId, [
      { catalogItemId: water, quantity: 10, unit: "L" },
      { catalogItemId: null, title: "Mum", quantity: 6, unit: "adet", store: "Migros" },
      { catalogItemId: null, title: "Kibrit", quantity: 2, unit: "kutu", store: "Migros" },
    ]);
    await addToList(db, otherHouseholdId, null, [{ catalogItemId: null, title: "Mum", quantity: 1, unit: "adet", store: "Migros" }]);
    // Alınmış satır geçmiş olarak kalmalı
    const kibrit = (await listItems(db, householdId)).find((r) => r.title === "Kibrit")!;
    await db.update(schema.listItem).set({ checked: true }).where(eq(schema.listItem.id, kibrit.id));

    expect(await renameStore(db, householdId, "Migros", "  Semt pazarı ")).toEqual({ updated: 2 });

    const open = await listItems(db, householdId);
    expect(groupByStore(open).map(([store, rows]) => [store, rows.map((r) => r.title).sort((a, b) => a.localeCompare(b, "tr"))])).toEqual([["Semt pazarı", ["İçme suyu", "Mum"]]]);
    const [checked] = await db.select().from(schema.listItem).where(eq(schema.listItem.id, kibrit.id));
    expect(checked.store).toBe("Migros");
    const [other] = await listItems(db, otherHouseholdId);
    expect(other.store).toBe("Migros");

    const [pref] = await db
      .select()
      .from(schema.catalogPref)
      .where(and(eq(schema.catalogPref.householdId, householdId), eq(schema.catalogPref.catalogItemId, water)));
    expect(pref.preferredSource).toBe("Semt pazarı");

    // Hatırlanan tercih: aynı kalem yeniden eklenince yeni grubun altına düşer
    await db.delete(schema.listItem).where(and(eq(schema.listItem.householdId, householdId), eq(schema.listItem.catalogItemId, water)));
    await addToList(db, householdId, userId, [{ catalogItemId: water, quantity: 5, unit: "L" }]);
    expect((await listItems(db, householdId)).find((r) => r.catalogItemId === water)?.store).toBe("Semt pazarı");
  });

  it("aynı ada adlandırma bir şey değiştirmez; var olan grubun adı verilirse gruplar birleşir; boş ad reddedilir", async () => {
    expect(await renameStore(db, householdId, "Semt pazarı", "Semt pazarı")).toEqual({ updated: 0 });
    await addToList(db, householdId, userId, [{ catalogItemId: null, title: "Pil", quantity: 4, unit: "adet", store: "Bauhaus" }]);
    expect(await renameStore(db, householdId, "Bauhaus", "Semt pazarı")).toEqual({ updated: 1 });
    expect(groupByStore(await listItems(db, householdId)).map(([store]) => store)).toEqual(["Semt pazarı"]);
    await expect(renameStore(db, householdId, "Semt pazarı", "  ")).rejects.toThrow();
  });
});
