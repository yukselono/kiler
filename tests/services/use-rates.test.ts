/** Bir ürünün tüketim hızı (SPEC §5.21): lot sayfası, pano ve uyarı aynı hızı kullanır; başka hane etkilenmez. */
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db/client";
import { buildAlertState } from "@/lib/services/alerts";
import { getDashboard } from "@/lib/services/dashboard";
import { createLot } from "@/lib/services/lots";
import { loadHouseholdModel } from "@/lib/services/model";
import { getLotUse, loadUseRates, setLotUseRate } from "@/lib/services/use-rates";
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
  const add = async (slug: string, dateType: "TETT" | "SKT") =>
    createLot(db, id, u.id, { catalogItemId: await catalogId(db, slug), quantity: 4, unit: "kutu", dateType, expiresOn: "2030-11-30" });
  return { id, add };
}

describe("tüketim hızı", () => {
  it("yazılır, değiştirilir, silinince tahmine döner; pano ve uyarı durumu aynı değeri görür", async () => {
    const { id, add } = await setup();
    const other = await setup();
    const l = await add("baklagil-konservesi", "TETT");
    const before = (await getLotUse(db, id, l.id, TODAY))!;
    expect(before).toMatchObject({ custom: false, unit: "kutu" });
    expect(before.perMonth).toBeCloseTo(before.estimate);

    expect(await setLotUseRate(db, id, l.id, 1, TODAY)).toBe(true);
    expect(await setLotUseRate(db, id, l.id, 0.5, TODAY)).toBe(true);
    const own = (await getLotUse(db, id, l.id, TODAY))!;
    expect(own).toMatchObject({ custom: true, estimate: before.estimate });
    expect(own.perMonth).toBeCloseTo(0.5);
    expect(own.start < before.start).toBe(true);
    expect((await getDashboard(db, id, TODAY)).timeline.find((e) => e.lotId === l.id)?.start).toBe(own.start);
    const state = await buildAlertState(db, await loadHouseholdModel(db, id), TODAY);
    expect(Object.values(state.useRates!)).toEqual([0.5]);
    expect(await loadUseRates(db, other.id)).toEqual({});

    await setLotUseRate(db, id, l.id, null, TODAY);
    expect(await getLotUse(db, id, l.id, TODAY)).toEqual(before);
  });

  it("başka hanenin lotuna yazılamaz; ilaç gibi yenilenen üründe hız yok", async () => {
    const a = await setup();
    const b = await setup();
    const l = await a.add("baklagil-konservesi", "TETT");
    expect(await setLotUseRate(db, b.id, l.id, 3, TODAY)).toBe(false);
    expect(await getLotUse(db, b.id, l.id, TODAY)).toBeNull();
    expect(await getLotUse(db, a.id, (await a.add("baklagil-konservesi", "SKT")).id, TODAY)).toBeNull();
  });
});
