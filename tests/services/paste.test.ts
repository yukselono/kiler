/** Nottan envanter güncelleme (SPEC §5.20): kayıtların yazılması. */
import type { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db/client";
import * as schema from "@/lib/db/schema";
import { listLots } from "@/lib/services/inventory";
import { addToList } from "@/lib/services/list";
import { consumeLot, createLot } from "@/lib/services/lots";
import { applyPaste, PasteError, pasteLots } from "@/lib/services/paste";
import { createImportTestDb } from "../import/db";
import { makeUser } from "../settings/db";
import { catalogId, onboard, TODAY } from "./helpers";

let db: Db;
let client: PGlite;

beforeAll(async () => {
  ({ db, client } = await createImportTestDb());
}, 60_000);
afterAll(async () => {
  await client?.close();
});

async function setup() {
  const u = await makeUser(db);
  const id = await onboard(db, u.id);
  const [kiler] = await db.select().from(schema.location).where(eq(schema.location.householdId, id));
  const dry = await catalogId(db, "kuru-gida");
  const rice = await createLot(db, id, u.id, { catalogItemId: dry, locationId: kiler.id, quantity: 1000, unit: "g", dateType: "TETT", price: 80, note: "Fiş (Migros): BALDO PİRİNÇ 1KG" });
  return { u, id, kiler, dry, rice };
}
const stock = (id: string) => db.select().from(schema.lot).where(eq(schema.lot.householdId, id));

describe("nottan güncelleme", () => {
  it("özet: belge satırı ve paket boyutu gelir, kullanıcının kendi notu gelmez", async () => {
    const { u, id, dry } = await setup();
    await createLot(db, id, u.id, { catalogItemId: dry, quantity: 1, unit: "adet", note: "Gizli not" });
    const lots = await pasteLots(db, id, TODAY);
    expect(lots.map((l) => [l.receiptText, l.pack]).sort()).toEqual([
      ["BALDO PİRİNÇ 1KG", { size: 1, unit: "kg" }],
      [null, null],
    ].sort());
    expect(JSON.stringify(lots)).not.toContain("Gizli");
  });

  it("aynı ürünün aynı tarihli ayrı kayıtları işaretlenir; tarihi ya da yeri farklı olan ayrı kalır", async () => {
    const { u, id, kiler, dry } = await setup();
    const add = (over: object = {}) => createLot(db, id, u.id, { catalogItemId: dry, locationId: kiler.id, quantity: 6, unit: "kutu", note: "Fiş (Migros): ORNEK TON 6X80G", ...over });
    const [a, b, dated, elsewhere] = [await add(), await add(), await add({ expiresOn: "2029-02-24", dateType: "TETT" }), await add({ locationId: null })];
    const group = new Map((await pasteLots(db, id, TODAY)).map((l) => [l.id, l.group]));
    expect(group.get(a.id)).toBeTruthy();
    expect(group.get(b.id)).toBe(group.get(a.id));
    expect([group.get(dated.id), group.get(elsewhere.id)]).toEqual([null, null]);
  });

  it("kaydın yalnızca miktarı ve tarihi değişir, geçmişe yazılır; tarih yoksa eskisi kalır", async () => {
    const { u, id, kiler, rice } = await setup();
    const res = await applyPaste(db, id, u.id, { rows: [{ lotId: rice.id, name: "Baldo pirinç", quantity: 2000, unit: "g", expiresOn: "2028-10-31", datePrecision: "day", dateType: "SKT" }] });
    expect(res).toEqual({ updated: 1, created: 0, settled: [] });
    const [l] = await stock(id);
    expect(l).toMatchObject({ id: rice.id, quantity: 2000, unit: "g", expiresOn: "2028-10-31", datePrecision: "day", dateType: "TETT", locationId: kiler.id, price: 80, note: rice.note });
    const log = await db.select().from(schema.auditLog).where(eq(schema.auditLog.entityId, rice.id));
    expect(log.some((a) => a.action === "update" && "expiresOn" in (a.change ?? {}))).toBe(true);

    await applyPaste(db, id, u.id, { rows: [{ lotId: rice.id, name: "Baldo pirinç", quantity: null, unit: "g" }] });
    expect((await stock(id))[0]).toMatchObject({ quantity: 2000, expiresOn: "2028-10-31", version: l.version });
  });

  it("yeni kayıt notta yazan adla görünür; ürün ikinci kez açılmaz; ay hassasiyeti ve tarih türü", async () => {
    const { u, id, kiler, dry } = await setup();
    const aa = await catalogId(db, "pil-aa");
    await addToList(db, id, u.id, [{ catalogItemId: aa, quantity: 20, unit: "adet" }]);
    const res = await applyPaste(db, id, u.id, {
      locationId: kiler.id,
      rows: [
        { catalogItemId: dry, name: "Tel şehriye", quantity: 2, unit: "paket", expiresOn: "2028-10-09", dateType: "SKT" },
        { catalogItemId: dry, name: "Tel ŞEHRİYE", quantity: 1, unit: "paket", expiresOn: "2029-10-09", dateType: "SKT" },
        { catalogItemId: aa, name: "AA pil", quantity: 20, unit: "adet", expiresOn: "2035-12-31", datePrecision: "month", dateType: "SKT" },
        { newCategory: "Bebek", name: "Burun spreyi", quantity: 1, unit: "kutu", expiresOn: "2028-01-01", dateType: "SKT" },
      ],
    });
    expect(res).toMatchObject({ updated: 0, created: 4 });
    expect(res.settled).toHaveLength(1);
    const rows = await listLots(db, id, TODAY);
    const noodles = rows.filter((r) => r.title === "Tel şehriye");
    expect(noodles).toHaveLength(2);
    expect(new Set(noodles.map((r) => r.lot.productId)).size).toBe(1);
    expect(noodles[0].lot).toMatchObject({ dateType: "TETT", locationId: kiler.id });
    expect(rows.find((r) => r.item.id === aa)!.lot).toMatchObject({ dateType: "SKT", datePrecision: "month", expiresOn: "2035-12-31" });
    expect(rows.find((r) => r.item.name === "Burun spreyi")!.lot.dateType).toBe("SKT");
  });

  it("bir satır geçersizse hiçbiri yazılmaz: tüketilmiş kayıt, başka hanenin kaydı ya da kalemi, yinelenen kayıt", async () => {
    const a = await setup();
    const b = await setup();
    const add = { catalogItemId: a.dry, name: "Makarna", quantity: 2, unit: "paket" };
    await expect(applyPaste(db, a.id, a.u.id, { rows: [add, { lotId: b.rice.id, name: "Pirinç", quantity: 9, unit: "g" }] })).rejects.toBeInstanceOf(PasteError);
    const [foreign] = await db.insert(schema.catalogItem).values({ householdId: b.id, slug: "h-ozel", name: "Özel", category: "Gıda", unit: "adet" }).returning();
    await expect(applyPaste(db, a.id, a.u.id, { rows: [add, { ...add, catalogItemId: foreign.id }] })).rejects.toBeInstanceOf(PasteError);
    const same = { lotId: a.rice.id, name: "Pirinç", quantity: 5, unit: "g" };
    await expect(applyPaste(db, a.id, a.u.id, { rows: [same, same] })).rejects.toThrow();
    await consumeLot(db, a.id, a.u.id, a.rice.id);
    await expect(applyPaste(db, a.id, a.u.id, { rows: [add, same] })).rejects.toBeInstanceOf(PasteError);
    expect(await stock(a.id)).toHaveLength(1);
    expect((await stock(b.id))[0].quantity).toBe(1000);
  });
});
