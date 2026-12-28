/**
 * Özellik servisleri (PGlite + genel katalog): döner kiler otomatik pilotu, aile kartı, deprem hazırlığı,
 * özerklik servisi, kesinti kiti, kağıt yedek verisi.
 */
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db/client";
import * as schema from "@/lib/db/schema";
import { autonomyDigest, getAutonomy } from "@/lib/services/autonomy";
import { getFamilyCard, getQuakeContext, loadFamilyCardForExport, saveFamilyCard, setFamilyCardCheck } from "@/lib/services/family-card";
import { loadHouseholdModel } from "@/lib/services/model";
import { buildOutageKit } from "@/lib/services/outage";
import { loadGoBagPrint, loadInventoryPrint } from "@/lib/services/print";
import { applyRotationAutopilot, setRotationAutopilot } from "@/lib/services/rotation-autopilot";
import { createImportTestDb, makeHouseholdFixture } from "../import/db";

let db: Db;
let fx: Awaited<ReturnType<typeof makeHouseholdFixture>>;
const TODAY = "2026-12-09";

async function itemId(slug: string) {
  const [row] = await db.select({ id: schema.catalogItem.id }).from(schema.catalogItem).where(eq(schema.catalogItem.slug, slug));
  return row.id;
}

beforeAll(async () => {
  ({ db } = await createImportTestDb());
  fx = await makeHouseholdFixture(db);
  await db.insert(schema.person).values([
    { householdId: fx.householdId, nickname: "Baba", birthDate: "1986-12-01", sex: "male" },
    { householdId: fx.householdId, nickname: "Anne", birthDate: "1991-12-01", sex: "female" },
  ]);
});

describe("döner kiler otomatik pilotu", () => {
  it("kapalıyken hiçbir şey yapmaz", async () => {
    expect(await applyRotationAutopilot(db, fx.householdId, fx.userId, TODAY)).toBeNull();
    const [hh] = await db.select().from(schema.household).where(eq(schema.household.id, fx.householdId));
    expect(hh.rotationAppliedMonth).toBeNull();
  });

  it("plan 30 günden kısaysa ayı işaretler ama eklemez", async () => {
    await setRotationAutopilot(db, fx.householdId, true);
    const r = await applyRotationAutopilot(db, fx.householdId, fx.userId, TODAY);
    expect(r).toMatchObject({ month: "2026-12", added: 0, noRotation: true });
    expect(await applyRotationAutopilot(db, fx.householdId, fx.userId, "2026-12-20")).toBeNull();
  });

  it("30+ günlük planda o ayın miktarları listeye; aynı ay ikinci kez eklenmez; yeni ayda yeniden", async () => {
    await db.update(schema.plan).set({ days: 90 }).where(eq(schema.plan.id, fx.planId));
    const jan = await applyRotationAutopilot(db, fx.householdId, fx.userId, "2027-01-02");
    expect(jan?.noRotation).toBe(false);
    expect(jan?.added).toBeGreaterThan(0);
    const items = await db.select().from(schema.listItem).where(eq(schema.listItem.householdId, fx.householdId));
    expect(items.length).toBe(jan?.added);
    expect(items.every((i) => i.note?.startsWith("Döner kiler 2027-01"))).toBe(true);
    const kcalRow = items.find((i) => i.catalogItemId === null || i.unit === "paket");
    expect(kcalRow?.unit).toBe("paket"); // kalori → paket

    // Aynı ay, eşzamanlı iki açılış: yalnızca biri ekler
    const again = await Promise.all([
      applyRotationAutopilot(db, fx.householdId, fx.userId, "2027-01-15"),
      applyRotationAutopilot(db, fx.householdId, fx.userId, "2027-01-20"),
    ]);
    expect(again).toEqual([null, null]);
    expect((await db.select().from(schema.listItem).where(eq(schema.listItem.householdId, fx.householdId))).length).toBe(items.length);

    // Şubat: eklenir (listede işaretsiz aynı kalem varsa büyük miktar kalır → güncelleme sayısı)
    const feb = await applyRotationAutopilot(db, fx.householdId, fx.userId, "2027-02-01");
    expect(feb?.month).toBe("2027-02");
    expect((feb?.added ?? 0) + (feb?.updated ?? 0)).toBeGreaterThanOrEqual(0);
    // Geçmiş aya dönüş (saat farkı vb.) yeniden eklemez
    expect(await applyRotationAutopilot(db, fx.householdId, fx.userId, "2027-01-31")).toBeNull();
  });
});

describe("aile acil durum kartı", () => {
  it("boş kart; kaydet; doğrulama; dışa aktarım", async () => {
    expect((await getFamilyCard(db, fx.householdId)).contacts).toEqual([]);
    expect(await loadFamilyCardForExport(db, fx.householdId)).toBeNull();

    const saved = await saveFamilyCard(db, fx.householdId, fx.userId, {
      assemblyArea: "  Merkez Parkı ",
      meetingPoint: "",
      outOfAreaName: "Ayşe",
      outOfAreaPhone: "+90 532 000 00 00",
      contacts: [{ name: "Komşu Ali", phone: "0 212 000 00 00", relation: "" }],
      gasValve: "Mutfak",
      waterValve: null,
      fuseBox: "Antre",
      importantNumbers: [],
      notes: null,
    });
    expect(saved).toMatchObject({ assemblyArea: "Merkez Parkı", meetingPoint: null, contacts: [{ name: "Komşu Ali", phone: "0 212 000 00 00" }] });
    expect(saved.contacts[0]).not.toHaveProperty("relation", "");

    await expect(
      saveFamilyCard(db, fx.householdId, fx.userId, { contacts: [{ name: "X", phone: "abc" }], importantNumbers: [] }),
    ).rejects.toThrow();

    const exported = await loadFamilyCardForExport(db, fx.householdId);
    expect(exported).toMatchObject({ outOfAreaName: "Ayşe", gasValve: "Mutfak", updatedBy: fx.userId });
    expect(typeof exported?.createdAt).toBe("string");
  });

  it("deprem maddesi işaretleri kayıt güncellemesinde korunur", async () => {
    await setFamilyCardCheck(db, fx.householdId, fx.userId, "bagNearExit", true);
    await saveFamilyCard(db, fx.householdId, fx.userId, { contacts: [], importantNumbers: [{ label: "Apartman yöneticisi", number: "0555 000 00 00" }] });
    const card = await getFamilyCard(db, fx.householdId);
    expect(card.checks).toEqual({ bagNearExit: true });
    expect(card.importantNumbers).toHaveLength(1);
    expect(card.gasValve).toBeNull(); // kaydedilen formda yoktu
  });

  it("deprem bağlamı: üst raftaki ağır ürünler ve çantanın yeri", async () => {
    const [ust] = await db.insert(schema.location).values({ householdId: fx.householdId, name: "Üst dolap", qrToken: randomUUID(), isHigh: true }).returning();
    await db.insert(schema.lot).values([
      { householdId: fx.householdId, catalogItemId: await itemId("icme-suyu"), locationId: ust.id, quantity: 10, unit: "L", dateType: "TETT", expiresOn: "2027-06-01" },
      { householdId: fx.householdId, catalogItemId: await itemId("icme-suyu"), locationId: fx.locationId, quantity: 3, unit: "L", status: "in_bag", dateType: "TETT", expiresOn: "2027-06-01" },
    ]);
    const q = await getQuakeContext(db, fx.householdId);
    expect(q.heavyHigh).toEqual([{ title: "İçme suyu", location: "Üst dolap" }]);
    expect(q.highLocations).toEqual(["Üst dolap"]);
    expect(q).toMatchObject({ hasBag: true, bagLocations: ["Kiler"] });
  });
});

describe("özerklik servisi ve kesinti kiti", () => {
  it("etkin planlar; ev planı önce; özet satırları", async () => {
    const model = await loadHouseholdModel(db, fx.householdId);
    const rows = await getAutonomy(db, model, TODAY);
    expect(rows.map((r) => r.plan.evacuation)).toEqual([false, true]);
    const water = rows[0].result.resources.find((r) => r.key === "water");
    expect(water?.stock).toBe(13); // evde kalınırsa çantadaki su da kullanılır (motorun kuralı)
    expect(rows[1].result.resources.find((r) => r.key === "water")?.stock).toBe(3); // çanta: yalnızca çantadakiler
    const digest = autonomyDigest(rows);
    expect(digest[0]).toMatchObject({ plan: "Ev (14 gün)", planDays: 90, days: rows[0].result.days });
    expect(digest[0].reason).toMatch(/^Stok yaklaşık/);
  });

  it("kit: ihtiyaçlar, kişi başı pay, yalnızca ilgili kalemler", async () => {
    const model = await loadHouseholdModel(db, fx.householdId);
    const kit = await buildOutageKit(db, model, TODAY, new Date("2026-12-09T10:00:00Z"));
    expect(kit).toMatchObject({ version: 1, householdId: fx.householdId, generatedAt: "2026-12-09T10:00:00.000Z", today: TODAY });
    expect(kit.rations.map((r) => r.nickname)).toEqual(["Baba", "Anne"]);
    expect(kit.needs.persons).toBe(2);
    const slugs = Object.values(kit.items).map((i) => i.slug);
    expect(slugs).toEqual(expect.arrayContaining(["icme-suyu", "powerbank"]));
    expect(slugs).not.toContain("su-bidonu");
    expect(kit.homePlan?.id).toBe(fx.planId);
    expect(kit.foodFacts).toEqual({});
  });
});

describe("kağıt yedek verisi", () => {
  it("envanter konum konum; konumsuzlar sonda", async () => {
    await db.insert(schema.lot).values({ householdId: fx.householdId, catalogItemId: await itemId("kuru-gida"), quantity: 2, unit: "kg", dateType: "TETT", expiresOn: "2027-03-31", datePrecision: "month", note: "Mercimek" });
    const locs = await loadInventoryPrint(db, fx.householdId);
    expect(locs.map((l) => l.name)).toEqual(["Kiler", "Üst dolap", "Konumu belirtilmemiş"]);
    expect(locs[0].rows[0]).toMatchObject({ title: "İçme suyu", notes: "acil çantada" });
    expect(locs[2].rows[0]).toMatchObject({ title: expect.stringContaining("kuru gıda"), expiry: "Mar 2027", dateType: "TETT", notes: "Mercimek" });
  });

  it("acil çanta: plan hedefleri ve çantadaki miktar; plan yoksa 72 saatlik hesap", async () => {
    const model = await loadHouseholdModel(db, fx.householdId);
    const bag = await loadGoBagPrint(db, model, TODAY);
    expect(bag).toMatchObject({ computed: false, planName: "Acil çanta", days: 3 });
    await db.delete(schema.plan).where(and(eq(schema.plan.householdId, fx.householdId), eq(schema.plan.evacuation, true)));
    const fallback = await loadGoBagPrint(db, await loadHouseholdModel(db, fx.householdId), TODAY);
    expect(fallback).toMatchObject({ computed: true, days: 3 });
    const water = fallback.items.find((i) => i.name === "İçme suyu");
    expect(water?.inBag).toBe("3 L");
    expect(fallback.items.length).toBeGreaterThan(5);
  });
});
