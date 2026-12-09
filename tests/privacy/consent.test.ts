/**
 * Sağlık bilgileri için açık rıza (KVKK md. 6): rıza yokken sağlık alanları kaydedilmez ve öneri motoruna gitmez;
 * rıza geri alınınca tüm kişilerden silinir; motor alanlar boşken çalışmaya devam eder.
 */
import type { PGlite } from "@electric-sql/pglite";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db/client";
import { auditLog, household, person, plan } from "@/lib/db/schema";
import { onboardingSchema, type PersonForm } from "@/lib/schemas";
import {
  countPeopleWithHealthData,
  getHealthConsent,
  grantHealthConsent,
  hasHealthConsent,
  withdrawHealthConsent,
} from "@/lib/services/consent";
import { createHousehold, upsertPerson } from "@/lib/services/household";
import { loadHouseholdModel } from "@/lib/services/model";
import { recomputeTargets } from "@/lib/services/targets";
import { createImportTestDb } from "../import/db";
import { makeHousehold, makeUser } from "../settings/db";

let db: Db;
let client: PGlite;

beforeAll(async () => {
  ({ db, client } = await createImportTestDb());
});
afterAll(async () => {
  await client.close();
});

const TODAY = "2026-12-09";

const mother = (over: Partial<PersonForm> = {}): PersonForm => ({
  key: "anne",
  nickname: "Anne",
  birthDate: "1990-03-01",
  sex: "female",
  pregnancyDue: "2027-03-01",
  hasRegularMeds: true,
  medsPlanDiscussed: true,
  dietNote: "fıstık alerjisi",
  dietFlags: ["vegetarian"],
  ...over,
});

async function personRow(id: string) {
  const [row] = await db.select().from(person).where(eq(person.id, id));
  return row;
}

describe("upsertPerson ve rıza", () => {
  it("rıza yokken sağlık alanları boş kaydedilir; diğer alanlar (vejetaryen, bez bedeni) kalır", async () => {
    const hh = await makeHousehold(db, await makeUser(db));
    const id = await upsertPerson(db, hh.id, mother());
    const row = await personRow(id);
    expect(row).toMatchObject({
      nickname: "Anne",
      pregnancyDue: null,
      hasRegularMeds: false,
      medsPlanDiscussed: false,
      dietNote: null,
      dietFlags: ["vegetarian"],
    });

    const baby = await upsertPerson(db, hh.id, {
      key: "b",
      nickname: "Bebek",
      birthDate: "2026-06-01",
      birthPrecision: "day",
      usesDiapers: true,
      diaperSize: "3",
    });
    expect((await personRow(baby)).diaperSize).toBe("3");
    // emzirme bağlantısı da sağlık bilgisidir
    await upsertPerson(db, hh.id, mother({ key: id, id, breastfeedingForKey: baby }));
    expect((await personRow(id)).breastfeedingForPersonId).toBeNull();
  });

  it("rıza verilince kaydedilir; rızayı veren ve zaman saklanır; ikinci rıza ilkini değiştirmez", async () => {
    const owner = await makeUser(db, { name: "Ayşe" });
    const other = await makeUser(db);
    const hh = await makeHousehold(db, owner);
    expect(await hasHealthConsent(db, hh.id)).toBe(false);
    const at = new Date("2026-12-01T10:00:00Z");
    await grantHealthConsent(db, hh.id, owner.id, at);
    await grantHealthConsent(db, hh.id, other.id, new Date("2026-12-05T10:00:00Z"));
    expect(await getHealthConsent(db, hh.id)).toEqual({ givenAt: at, givenBy: owner.id, givenByName: "Ayşe" });

    const id = await upsertPerson(db, hh.id, mother());
    expect(await personRow(id)).toMatchObject({
      pregnancyDue: "2027-03-01",
      hasRegularMeds: true,
      medsPlanDiscussed: true,
      dietNote: "fıstık alerjisi",
    });
    const logs = await db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.householdId, hh.id), eq(auditLog.entity, "household")));
    expect(logs.map((l) => l.action)).toEqual(["health_consent_granted"]);
  });

  it("rıza geri alınınca tüm kişilerin sağlık alanları silinir; kayıtta sağlık bilgisi yok", async () => {
    const owner = await makeUser(db);
    const hh = await makeHousehold(db, owner);
    await grantHealthConsent(db, hh.id, owner.id);
    const a = await upsertPerson(db, hh.id, mother());
    const b = await upsertPerson(db, hh.id, mother({ key: "x", nickname: "Teyze", pregnancyDue: null, dietNote: "glütensiz" }));
    expect(await countPeopleWithHealthData(db, hh.id)).toBe(2);

    await withdrawHealthConsent(db, hh.id, owner.id);
    expect(await getHealthConsent(db, hh.id)).toBeNull();
    for (const id of [a, b]) {
      expect(await personRow(id)).toMatchObject({
        pregnancyDue: null,
        breastfeedingForPersonId: null,
        hasRegularMeds: false,
        medsPlanDiscussed: false,
        dietNote: null,
        dietFlags: ["vegetarian"],
      });
    }
    expect(await countPeopleWithHealthData(db, hh.id)).toBe(0);
    const logs = await db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.householdId, hh.id), eq(auditLog.entity, "household")));
    expect(logs.map((l) => l.action)).toEqual(["health_consent_granted", "health_consent_withdrawn"]);
    expect(JSON.stringify(logs.map((l) => l.change))).not.toContain("glütensiz");
  });
});

describe("öneri motoru ve rıza", () => {
  it("rıza öncesinden kalan sağlık alanları motora gitmez; rıza verilince gider; geri alınınca motor çalışır", async () => {
    const owner = await makeUser(db);
    const hh = await makeHousehold(db, owner);
    // Rıza öncesi kayıt (doğrudan veritabanına)
    const [p] = await db
      .insert(person)
      .values({ householdId: hh.id, nickname: "Anne", birthDate: "1990-03-01", sex: "female", hasRegularMeds: true, pregnancyDue: "2027-02-01" })
      .returning();
    expect(await countPeopleWithHealthData(db, hh.id)).toBe(1);

    let model = await loadHouseholdModel(db, hh.id);
    expect(model.people[0]).toMatchObject({ id: p.id, hasRegularMeds: false, pregnancyDue: null });

    await grantHealthConsent(db, hh.id, owner.id);
    model = await loadHouseholdModel(db, hh.id);
    expect(model.people[0]).toMatchObject({ hasRegularMeds: true, pregnancyDue: "2027-02-01" });

    await withdrawHealthConsent(db, hh.id, owner.id);
    await db.insert(plan).values({ householdId: hh.id, name: "Ev", days: 14 });
    const results = await recomputeTargets(db, hh.id, { today: TODAY });
    expect(results).toHaveLength(1);
    expect(results[0].result.targets.length).toBeGreaterThan(0);
  });

  it("karşılama: rıza yoksa sağlık alanları atılır; rızayla hane rızalı kurulur ve hamilelik kalorisi hesaba girer", async () => {
    const u = await makeUser(db);
    const input = (healthConsent: boolean) =>
      onboardingSchema.parse({
        name: "Ev",
        people: [mother({ pregnancyDue: "2027-01-15" })],
        home: { floor: "mid", hasBoosterPump: false, heating: "combi", cooking: "gas", balcony: "closed", hasCar: false },
        plan: { days: 14 },
        createBagPlan: false,
        healthConsent,
      });

    const without = await createHousehold(db, u.id, input(false), TODAY);
    const [hhA] = await db.select().from(household).where(eq(household.id, without));
    expect(hhA.healthConsentAt).toBeNull();
    const [pa] = await db.select().from(person).where(eq(person.householdId, without));
    expect(pa).toMatchObject({ pregnancyDue: null, hasRegularMeds: false, dietNote: null });

    const withConsent = await createHousehold(db, u.id, input(true), TODAY);
    const [hhB] = await db.select().from(household).where(eq(household.id, withConsent));
    expect(hhB.healthConsentBy).toBe(u.id);
    expect(hhB.healthConsentAt).toBeInstanceOf(Date);
    const [pb] = await db.select().from(person).where(eq(person.householdId, withConsent));
    expect(pb).toMatchObject({ pregnancyDue: "2027-01-15", hasRegularMeds: true, dietNote: "fıstık alerjisi" });

    // Aynı kişi; yalnızca rıza farklı: rızalı hanede gıda hedefi (hamilelik eki) daha büyük olmalı.
    const kcal = async (householdId: string) => {
      const [r] = await recomputeTargets(db, householdId, { today: TODAY });
      return JSON.stringify(r.result.targets.map((t) => t.trace)).includes("hamilelik");
    };
    expect(await kcal(without)).toBe(false);
    expect(await kcal(withConsent)).toBe(true);
  });
});
