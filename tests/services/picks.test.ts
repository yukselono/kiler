/** Ürün önerilerinin listeye yazılması ve stoğa girişi (SPEC §5.3, §5.6). */
import type { PGlite } from "@electric-sql/pglite";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db/client";
import * as schema from "@/lib/db/schema";
import { addToList, listItems, listPageRows, settleListForLot } from "@/lib/services/list";
import { createLot } from "@/lib/services/lots";
import { loadHouseholdModel, primaryPlan } from "@/lib/services/model";
import { productForPick, setPicks, undoPicks } from "@/lib/services/picks";
import { getPlanStock } from "@/lib/services/targets";
import { createImportTestDb } from "../import/db";
import { makeUser } from "../settings/db";
import { catalogId, onboard, TODAY } from "./helpers";

let db: Db;
let client: PGlite;
let hh: string;
let other: string;
let userId: string;
let ready: string;
let planId: string;
const A = "Barbunya pilaki 400 g";
const B = "Yaprak sarma 400 g";

beforeAll(async () => {
  ({ db, client } = await createImportTestDb());
  userId = (await makeUser(db)).id;
  hh = await onboard(db, userId, { createBagPlan: false });
  other = await onboard(db, (await makeUser(db)).id, { name: "Komşu", createBagPlan: false });
  ready = await catalogId(db, "hazir-yemek-konservesi");
  planId = primaryPlan(await loadHouseholdModel(db, hh))!.id;
}, 60_000);
afterAll(async () => {
  await client?.close();
});
beforeEach(async () => {
  await db.delete(schema.listItem).where(eq(schema.listItem.householdId, hh));
});

const open = async () => (await listItems(db, hh)).map((r) => [r.title, r.quantity]).sort((a, b) => String(a[0]).localeCompare(String(b[0]), "tr"));
const generic = { catalogItemId: "", quantity: 44, unit: "paket" };

describe("Ürün önerileri", () => {
  it("genel satırın yerine geçer, geri alınınca genel satır döner", async () => {
    await addToList(db, hh, userId, [{ ...generic, catalogItemId: ready }]);
    const [before] = await open();
    const undo = await setPicks(db, hh, userId, planId, ready, [{ title: A, count: 10 }, { title: B, count: 8 }]);
    expect(await open()).toEqual([[A, 10], [B, 8]]);
    // Eksikleri toplu eklemek seçilmiş ürünleri bozmaz
    await addToList(db, hh, userId, [{ ...generic, catalogItemId: ready }]);
    expect(await open()).toEqual([[A, 10], [B, 8]]);
    await undoPicks(db, hh, userId, planId, ready, undo);
    expect(await open()).toEqual([before]);
  });

  it("adet güncellenir, seçilmeyen çıkar, elle yazılan satır kalır", async () => {
    await addToList(db, hh, userId, [{ catalogItemId: null, title: "ekmek", quantity: 1, unit: "adet" }]);
    await setPicks(db, hh, userId, planId, ready, [{ title: A, count: 10 }, { title: B, count: 8 }]);
    const undo = await setPicks(db, hh, userId, planId, ready, [{ title: A, count: 12 }]);
    expect(await open()).toEqual([[A, 12], ["ekmek", 1]]);
    await undoPicks(db, hh, userId, planId, ready, undo);
    expect(await open()).toEqual([[A, 10], ["ekmek", 1], [B, 8]]);
  });

  it("başka hanenin planı ve bilinmeyen ürün reddedilir", async () => {
    const foreign = primaryPlan(await loadHouseholdModel(db, other))!.id;
    await expect(setPicks(db, hh, userId, foreign, ready, [{ title: A, count: 1 }])).rejects.toThrow("Plan bulunamadı");
    await expect(setPicks(db, hh, userId, planId, ready, [{ title: "Uydurma", count: 1 }])).rejects.toThrow("bulunamadı");
    expect(await open()).toEqual([]);
  });

  it("stoğa giren ürün yalnızca kendi satırını düşürür ve kendi kalorisiyle sayılır", async () => {
    const gapOf = async () => {
      const m = await loadHouseholdModel(db, hh);
      return (await getPlanStock(db, m, primaryPlan(m)!, TODAY)).lines.find((l) => l.catalogItemId === ready)!.current;
    };
    await setPicks(db, hh, userId, planId, ready, [{ title: A, count: 10 }, { title: B, count: 8 }]);
    // İki satır da alındı, yalnızca barbunya stoğa eklendi
    await db.update(schema.listItem).set({ checked: true, checkedAt: new Date() }).where(and(eq(schema.listItem.householdId, hh), eq(schema.listItem.title, A)));
    const productId = await productForPick(db, hh, ready, A);
    expect(await productForPick(db, hh, ready, A)).toBe(productId);
    expect(await productForPick(db, hh, ready, "Hazır yemek konservesi")).toBeNull();
    const before = await gapOf();
    const lot = await createLot(db, hh, userId, { catalogItemId: ready, productId, quantity: 10, unit: "adet" });
    expect(await settleListForLot(db, hh, userId, lot)).toEqual([]);
    expect(await open()).toEqual([[B, 8]]);
    expect((await gapOf()) - before).toBe(4700);

    await db.update(schema.listItem).set({ checked: true, checkedAt: new Date() }).where(and(eq(schema.listItem.householdId, hh), eq(schema.listItem.title, B)));
    const { bought } = await listPageRows(db, hh);
    expect(Object.fromEntries(bought.map((r) => [r.li.title, r.stocked]))).toEqual({ [A]: true, [B]: false });
  });
});
