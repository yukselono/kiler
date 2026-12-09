import type { PGlite } from "@electric-sql/pglite";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db/client";
import { check } from "@/lib/db/schema";
import { upsertLocation, upsertPet } from "@/lib/services/household";
import { createTestDb, makeHousehold, makeUser } from "./db";

let db: Db;
let client: PGlite;

beforeAll(async () => {
  ({ db, client } = await createTestDb());
});
afterAll(async () => {
  await client.close();
});

const TODAY = "2026-09-01";

async function freezeChecks(householdId: string, locationId: string) {
  return db
    .select()
    .from(check)
    .where(and(eq(check.householdId, householdId), eq(check.locationId, locationId), eq(check.kind, "freeze_test")));
}

describe("upsertLocation — donma testi görevi", () => {
  it("ısıtılmayan, kış sıcaklığı bilinmeyen yeni konum için görev açar (kış başlangıcına)", async () => {
    const hh = await makeHousehold(db, await makeUser(db), { seasonWinterStart: "10-15" });
    const id = await upsertLocation(db, hh.id, { name: "Balkon dolabı", heated: false }, TODAY);
    const rows = await freezeChecks(hh.id, id);
    expect(rows).toHaveLength(1);
    expect(rows[0].nextDueOn).toBe("2026-10-15");
  });

  it("ısıtılan konum sonradan ısıtılmıyor yapılınca görev açılır; tekrar kaydetmek ikinci görev açmaz", async () => {
    const hh = await makeHousehold(db, await makeUser(db));
    const id = await upsertLocation(db, hh.id, { name: "Depo", heated: true }, TODAY);
    expect(await freezeChecks(hh.id, id)).toHaveLength(0);

    await upsertLocation(db, hh.id, { id, name: "Depo", heated: false }, TODAY);
    expect(await freezeChecks(hh.id, id)).toHaveLength(1);

    await upsertLocation(db, hh.id, { id, name: "Depo (alt)", heated: false }, TODAY);
    expect(await freezeChecks(hh.id, id)).toHaveLength(1);
  });

  it("kış sıcaklığı girilince ya da konum ısıtılınca bekleyen görev kapanır", async () => {
    const hh = await makeHousehold(db, await makeUser(db));
    const a = await upsertLocation(db, hh.id, { name: "Balkon", heated: false }, TODAY);
    await upsertLocation(db, hh.id, { id: a, name: "Balkon", heated: false, winterMinC: -1 }, TODAY);
    expect(await freezeChecks(hh.id, a)).toHaveLength(0);

    const b = await upsertLocation(db, hh.id, { name: "Garaj", heated: false }, TODAY);
    await upsertLocation(db, hh.id, { id: b, name: "Garaj", heated: true }, TODAY);
    expect(await freezeChecks(hh.id, b)).toHaveLength(0);
  });

  it("başka hanenin konumu güncellenemez", async () => {
    const mine = await makeHousehold(db, await makeUser(db));
    const other = await makeHousehold(db, await makeUser(db));
    const id = await upsertLocation(db, other.id, { name: "Kiler", heated: true }, TODAY);
    await expect(upsertLocation(db, mine.id, { id, name: "Ele geçir", heated: false }, TODAY)).rejects.toThrow(
      "Konum bulunamadı.",
    );
    expect(await freezeChecks(mine.id, id)).toHaveLength(0);
  });
});

describe("upsertPet", () => {
  it("ekler ve günceller", async () => {
    const hh = await makeHousehold(db, await makeUser(db));
    const id = await upsertPet(db, hh.id, { name: "Pamuk", species: "Kedi", foodGPerDay: 60, waterLPerDay: 0.2 });
    expect(await upsertPet(db, hh.id, { id, name: "Pamuk", species: "Kedi", foodGPerDay: 70 })).toBe(id);
  });

  it("bilinmeyen ya da başka haneye ait kaydı sessizce geçmez", async () => {
    const mine = await makeHousehold(db, await makeUser(db));
    const other = await makeHousehold(db, await makeUser(db));
    const theirs = await upsertPet(db, other.id, { name: "Karabaş", species: "Köpek" });
    await expect(upsertPet(db, mine.id, { id: theirs, species: "Köpek" })).rejects.toThrow("Evcil hayvan bulunamadı.");
    await expect(
      upsertPet(db, mine.id, { id: "00000000-0000-4000-8000-000000000000", species: "Kedi" }),
    ).rejects.toThrow("Evcil hayvan bulunamadı.");
  });
});
