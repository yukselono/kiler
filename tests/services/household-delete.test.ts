/**
 * Hane silme (deleteHousehold): hanenin tüm verisi (kişiler, konumlar, lotlar, ürünler, haneye özel katalog kalemleri,
 * planlar ve hedefler, liste, siparişler ve satırları, uyarılar ve teslimleri, denetim kaydı, aile kartı…) silinir;
 * kullanıcı hesapları, genel katalog ve başka hanenin verisi kalır.
 */
import { randomUUID } from "node:crypto";
import type { PGlite } from "@electric-sql/pglite";
import { count, eq, getTableColumns, is, isNull } from "drizzle-orm";
import { type AnyPgColumn, PgTable } from "drizzle-orm/pg-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db/client";
import * as schema from "@/lib/db/schema";
import { saveFamilyCard } from "@/lib/services/family-card";
import { addToList } from "@/lib/services/list";
import { consumeLot, createLot, createLotWithProduct } from "@/lib/services/lots";
import { createOrderFromList } from "@/lib/services/orders";
import { deleteHousehold, householdNameMatches } from "@/lib/services/settings";
import { createImportTestDb } from "../import/db";
import { addMember, makeUser } from "../settings/db";
import { catalogId, onboard, TODAY } from "./helpers";

let db: Db;
let client: PGlite;

beforeAll(async () => {
  ({ db, client } = await createImportTestDb());
}, 60_000);

afterAll(async () => {
  await client?.close();
});

/** Şemadaki `household_id` sütunu olan tüm tablolar (yeni tablo eklenince test kendiliğinden kapsar). */
const householdTables = (Object.entries(schema) as [string, unknown][])
  .filter(([, value]) => is(value, PgTable))
  .map(([name, value]) => {
    const table = value as PgTable;
    return { name, table, col: (getTableColumns(table) as Record<string, AnyPgColumn | undefined>).householdId };
  })
  .filter((t): t is { name: string; table: PgTable; col: AnyPgColumn } => !!t.col);

async function rowsByTable(householdId: string) {
  const out: Record<string, number> = {};
  for (const t of householdTables) {
    const [r] = await db.select({ n: count() }).from(t.table).where(eq(t.col, householdId));
    out[t.name] = r.n;
  }
  return out;
}

/** Karşılama + her türden kayıt: lot (ürünlü), haneye özel kalem, liste, sipariş, uyarı + teslim, e-posta belirteci… */
async function richHousehold(name: string) {
  const owner = await makeUser(db);
  const editor = await makeUser(db);
  const householdId = await onboard(db, owner.id, { name });
  await addMember(db, householdId, editor.id, "editor");
  const water = await catalogId(db, "icme-suyu");
  const [kiler] = await db.select().from(schema.location).where(eq(schema.location.householdId, householdId));
  const [homePlan] = await db.select().from(schema.plan).where(eq(schema.plan.householdId, householdId));

  const [ownItem] = await db
    .insert(schema.catalogItem)
    .values({ householdId, slug: `h-${randomUUID()}`, name: "Kedi ilacı", category: "Sağlık", unit: "adet" })
    .returning();
  await db.insert(schema.catalogPref).values({ householdId, catalogItemId: water, preferredSource: "Bim" });

  const l1 = await createLotWithProduct(
    db,
    householdId,
    owner.id,
    { catalogItemId: water, quantity: 10, unit: "L", dateType: "TETT", expiresOn: "2027-05-31", locationId: kiler.id },
    { name: "Erikli 5 L", brand: "Erikli", barcode: "8690000000001" },
  );
  const l2 = await createLot(db, householdId, owner.id, { catalogItemId: ownItem.id, quantity: 2, unit: "adet" });
  await consumeLot(db, householdId, editor.id, l1.id, { amount: 1 });

  await addToList(db, householdId, owner.id, [
    { catalogItemId: water, planId: homePlan.id, quantity: 20, unit: "L" },
    { catalogItemId: null, title: "Mum", quantity: 6, unit: "adet" },
  ]);
  const items = await db.select().from(schema.listItem).where(eq(schema.listItem.householdId, householdId));
  const order = await createOrderFromList(db, householdId, owner.id, [items[0].id], { site: "Migros", eta: "2026-12-12" });

  const [a] = await db
    .insert(schema.alert)
    .values({ householdId, rule: "EXPIRY_SOON", subjectType: "lot", subjectId: l2.id, severity: "medium", title: "Yakında" })
    .returning();
  await db.insert(schema.alertDelivery).values({ alertId: a.id, userId: owner.id, channel: "digest" });
  await db.insert(schema.emailActionToken).values({
    tokenHash: randomUUID(),
    alertId: a.id,
    householdId,
    userId: owner.id,
    action: "consume",
    subjectId: l2.id,
    expiresAt: new Date(Date.now() + 86_400_000),
  });
  await db.insert(schema.invite).values({ householdId, email: "davet@example.com", tokenHash: randomUUID(), expiresAt: new Date(Date.now() + 86_400_000), invitedBy: owner.id });
  await db.insert(schema.scoreSnapshot).values({ householdId, planId: homePlan.id, on: TODAY, score: 0.4, criticalScore: 0.3 });
  await db.insert(schema.dispatchClaim).values({ householdId, slot: `${TODAY}@05` });
  await saveFamilyCard(db, householdId, owner.id, { assemblyArea: "Okul bahçesi", contacts: [{ name: "Teyze", phone: "05000000000" }], importantNumbers: [] });

  return { householdId, owner, editor, orderId: order.id, alertId: a.id, ownItemId: ownItem.id, lotIds: [l1.id, l2.id] };
}

describe("deleteHousehold", () => {
  it("hanenin tüm tablolardaki verisi silinir; başka hane, kullanıcılar ve genel katalog kalır", async () => {
    const a = await richHousehold("Silinecek ev");
    const b = await richHousehold("Kalan ev");
    const [globalBefore] = await db.select({ n: count() }).from(schema.catalogItem).where(isNull(schema.catalogItem.householdId));

    const before = await rowsByTable(a.householdId);
    // Fikstür gerçekten geniş: en az bu tablolarda veri var
    for (const name of [
      "membership",
      "person",
      "pet",
      "location",
      "plan",
      "catalogItem",
      "catalogPref",
      "product",
      "lot",
      "check",
      "orders",
      "listItem",
      "alert",
      "auditLog",
      "invite",
      "scoreSnapshot",
      "dispatchClaim",
      "emailActionToken",
      "familyCard",
    ]) {
      expect(before[name], name).toBeGreaterThan(0);
    }
    const bBefore = await rowsByTable(b.householdId);

    await deleteHousehold(db, a.householdId);

    const after = await rowsByTable(a.householdId);
    expect(Object.entries(after).filter(([, n]) => n > 0)).toEqual([]);
    expect(await db.select().from(schema.household).where(eq(schema.household.id, a.householdId))).toEqual([]);

    // Hane kimliği olmayan bağlı tablolar da temizlenir
    expect(await db.select().from(schema.orderLine).where(eq(schema.orderLine.orderId, a.orderId))).toEqual([]);
    expect(await db.select().from(schema.alertDelivery).where(eq(schema.alertDelivery.alertId, a.alertId))).toEqual([]);
    expect(await db.select().from(schema.target).innerJoin(schema.plan, eq(schema.plan.id, schema.target.planId)).where(eq(schema.plan.householdId, a.householdId))).toEqual([]);
    expect(await db.select().from(schema.catalogItem).where(eq(schema.catalogItem.id, a.ownItemId))).toEqual([]);

    // Kullanıcı hesapları kalır (yalnızca üyelikleri gider)
    for (const u of [a.owner, a.editor]) {
      expect(await db.select().from(schema.user).where(eq(schema.user.id, u.id))).toHaveLength(1);
    }
    // Genel katalog ve diğer hane dokunulmadan kalır
    const [globalAfter] = await db.select({ n: count() }).from(schema.catalogItem).where(isNull(schema.catalogItem.householdId));
    expect(globalAfter.n).toBe(globalBefore.n);
    expect(await rowsByTable(b.householdId)).toEqual(bBefore);
    expect(await db.select().from(schema.orderLine).where(eq(schema.orderLine.orderId, b.orderId))).not.toEqual([]);
  });

  it("olmayan haneyi silmek hata vermez ve hiçbir şeye dokunmaz", async () => {
    const c = await richHousehold("Dokunulmaz");
    const before = await rowsByTable(c.householdId);
    await deleteHousehold(db, randomUUID());
    expect(await rowsByTable(c.householdId)).toEqual(before);
  });
});

describe("householdNameMatches (silme onayı)", () => {
  it("baş/son boşluk, çoklu boşluk ve Türkçe büyük/küçük harf önemsiz; boş yazı eşleşmez", () => {
    expect(householdNameMatches("  ışık  EVİ ", "Işık evi")).toBe(true);
    expect(householdNameMatches("Işık   evi", "Işık evi")).toBe(true);
    expect(householdNameMatches("Isik evi", "Işık evi")).toBe(false);
    expect(householdNameMatches("", "")).toBe(false);
    expect(householdNameMatches("Ev", "Evimiz")).toBe(false);
  });
});
