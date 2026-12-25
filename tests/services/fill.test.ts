/** Eksik kaydın tamamlanması ve geri alınması (SPEC §5.24); planda risk, yer ve çıkış çantası kaydı (§5.23). */
import type { PGlite } from "@electric-sql/pglite";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db/client";
import * as schema from "@/lib/db/schema";
import { fillLots, undoFill } from "@/lib/services/fill";
import { setBagPlan, setHouseholdPlace, upsertPlan } from "@/lib/services/household";
import { createLot, updateLot } from "@/lib/services/lots";
import { buildEngineInput, loadHouseholdModel } from "@/lib/services/model";
import { recomputeTargets } from "@/lib/services/targets";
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

const product = { name: "fıstık ezmesi", brand: "Örnek", packSize: 350, packUnit: "g", kcalPerPack: 2100, url: "https://www.migros.com.tr/ezme-p-1" };

describe("eksik kayıtlar", () => {
  it("ürün ve miktar yazılır, konum ve not kalır; geri alınınca ürün de gider", async () => {
    const u = await makeUser(db);
    const id = await onboard(db, u.id);
    const item = await catalogId(db, "kuru-gida");
    const base = { catalogItemId: item, dateType: "TETT" as const, expiresOn: "2028-05-01", note: "Fiş (Migros): ORNEK" };
    const a = await createLot(db, id, u.id, { ...base, quantity: 1, unit: "adet" });
    const b = await createLot(db, id, u.id, { ...base, quantity: 2, unit: "adet" });
    const rows = [a, b].map((l) => ({ lotId: l.id, version: l.version, quantity: l.quantity * 6, unit: "kutu", product }));
    await updateLot(db, id, u.id, b.id, { quantity: 1 });

    // Arama sürerken değişen kayda yazılmaz
    const r = await fillLots(db, id, u.id, rows);
    expect(r).toMatchObject({ skipped: 1, prev: [{ lotId: a.id, productId: null, quantity: 1, unit: "adet" }] });
    const lotOf = async (x: string) => (await db.select().from(schema.lot).where(eq(schema.lot.id, x)))[0];
    expect(await lotOf(a.id)).toMatchObject({ quantity: 6, unit: "kutu", expiresOn: "2028-05-01", note: base.note, productId: r.prev[0].created });
    expect(await lotOf(b.id)).toMatchObject({ quantity: 1, unit: "adet", productId: null });

    await undoFill(db, id, u.id, r.prev);
    expect(await lotOf(a.id)).toMatchObject({ quantity: 1, unit: "adet", productId: null });
    expect(await db.select().from(schema.product).where(eq(schema.product.id, r.prev[0].created))).toEqual([]);

    // Başka hanenin kaydına yazılamaz
    const other = await onboard(db, (await makeUser(db)).id);
    expect(await fillLots(db, other, null, [{ ...rows[0], version: (await lotOf(a.id)).version }])).toEqual({ prev: [], skipped: 1 });
  });
});

describe("planın riskleri", () => {
  it("risk ve yer hedefleri değiştirir; risk verilmezse seçim kalır, çanta kapatılınca silinmez", async () => {
    const u = await makeUser(db);
    const id = await onboard(db, u.id, { country: "TR", city: "Ankara", district: "Çankaya", createBagPlan: true, plan: { days: 14, outages: ["power"], risks: { salgin: "auto" } } });
    const [hh] = await db.select().from(schema.household).where(eq(schema.household.id, id));
    expect(hh).toMatchObject({ country: "TR", city: "Ankara", district: "Çankaya" });
    expect(hh.lat).toBeCloseTo(39.9, 0);
    const plans = () => db.select().from(schema.plan).where(eq(schema.plan.householdId, id)).orderBy(schema.plan.sort);
    const [home, bag] = await plans();
    expect([home.risks, bag.risks]).toEqual([{ salgin: "auto" }, null]);

    const mask = async () => {
      await recomputeTargets(db, id, { today: TODAY });
      const item = await catalogId(db, "ffp2-maske");
      return (await db.select().from(schema.target).where(and(eq(schema.target.planId, home.id), eq(schema.target.catalogItemId, item))))[0]?.quantity;
    };
    expect(await mask()).toBe(42);
    const form = { id: home.id, days: 14, outages: ["power" as const], evacuation: false, active: true };
    await upsertPlan(db, id, form);
    expect((await plans())[0].risks).toEqual({ salgin: "auto" });
    await upsertPlan(db, id, { ...form, risks: { deprem: "auto" } });
    // Çankaya'da orta, Ayaş'ta düşük
    expect(await mask()).toBe(15);
    await setHouseholdPlace(db, id, { country: "TR", city: "Ankara", district: "Ayaş" });
    expect(await mask()).toBeUndefined();
    const model = await loadHouseholdModel(db, id);
    expect(buildEngineInput(model, model.plans[0], TODAY).plan.risks).toEqual([{ key: "deprem", level: "low", source: "district" }]);

    await setBagPlan(db, id, false);
    expect((await plans()).map((p) => p.active)).toEqual([true, false]);
    await setBagPlan(db, id, true);
    expect((await plans()).map((p) => p.active)).toEqual([true, true]);

    // Türkiye dışında konum silinir; bilinmeyen ilçe saklanmaz
    await setHouseholdPlace(db, id, { country: "DE", city: "Berlin", district: "Mitte" });
    expect((await db.select().from(schema.household).where(eq(schema.household.id, id)))[0]).toMatchObject({ country: "DE", city: null, district: null, lat: null, lon: null });
  });
});
