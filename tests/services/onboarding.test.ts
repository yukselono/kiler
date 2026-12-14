/**
 * Karşılama sihirbazı (app/kurulum → createHousehold): hane, sahip üyeliği, kişiler, evcil hayvanlar, konumlar,
 * donma testi görevi, ev planı + acil çanta ve hedeflerin ilk hesabı tek seferde kurulur.
 */
import type { PGlite } from "@electric-sql/pglite";
import { and, asc, eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db/client";
import * as schema from "@/lib/db/schema";
import { onboardingSchema } from "@/lib/schemas";
import { getDashboard } from "@/lib/services/dashboard";
import { BAG_PLAN_NAME, homePlanName } from "@/lib/services/household";
import { createImportTestDb } from "../import/db";
import { makeUser } from "../settings/db";
import { catalogId, onboard, onboardingInput, TODAY } from "./helpers";

let db: Db;
let client: PGlite;

beforeAll(async () => {
  ({ db, client } = await createImportTestDb());
}, 60_000);

afterAll(async () => {
  await client?.close();
});

describe("createHousehold (karşılama)", () => {
  it("hane, sahip üyeliği, kişiler (sırayla), evcil hayvan ve konumlar oluşur", async () => {
    const u = await makeUser(db);
    const id = await onboard(db, u.id);

    const [hh] = await db.select().from(schema.household).where(eq(schema.household.id, id));
    expect(hh).toMatchObject({ name: "Yılmaz ailesi", city: "İzmir", floor: "mid", heating: "combi", cooking: "gas", balcony: "closed" });
    // Sağlık rızası verilmedi
    expect(hh.healthConsentAt).toBeNull();

    const members = await db.select().from(schema.membership).where(eq(schema.membership.householdId, id));
    expect(members).toEqual([expect.objectContaining({ userId: u.id, role: "owner" })]);

    const people = await db.select().from(schema.person).where(eq(schema.person.householdId, id)).orderBy(asc(schema.person.sort));
    expect(people.map((p) => [p.nickname, p.sort])).toEqual([
      ["Baba", 0],
      ["Anne", 1],
      ["Deniz", 2],
    ]);

    const pets = await db.select().from(schema.pet).where(eq(schema.pet.householdId, id));
    expect(pets).toEqual([expect.objectContaining({ name: "Pamuk", species: "kedi", foodGPerDay: 60 })]);

    const locs = await db.select().from(schema.location).where(eq(schema.location.householdId, id)).orderBy(asc(schema.location.sort));
    expect(locs.map((l) => [l.name, l.heated])).toEqual([
      ["Kiler", true],
      ["Balkon dolabı", false],
    ]);
    // Her konumun ayrı, tahmin edilemez QR anahtarı var
    expect(new Set(locs.map((l) => l.qrToken)).size).toBe(2);
    for (const l of locs) expect(l.qrToken.length).toBeGreaterThanOrEqual(20);
  });

  it("ısıtılmayan ve kış sıcaklığı bilinmeyen konuma donma testi görevi açılır (kış başladıysa bugün)", async () => {
    const u = await makeUser(db);
    const id = await onboard(db, u.id, {
      locations: [
        { name: "Kiler", heated: true },
        { name: "Balkon dolabı", heated: false },
        { name: "Depo", heated: false, winterMinC: 4 },
      ],
    });
    const checks = await db
      .select({ check: schema.check, location: schema.location })
      .from(schema.check)
      .innerJoin(schema.location, eq(schema.location.id, schema.check.locationId))
      .where(eq(schema.check.householdId, id));
    expect(checks).toHaveLength(1);
    expect(checks[0].location.name).toBe("Balkon dolabı");
    expect(checks[0].check).toMatchObject({ kind: "freeze_test", intervalDays: 365, nextDueOn: TODAY });

    // Kış başlamadan kurulan hanede görev kış başlangıcına (varsayılan 15 Ekim) kurulur
    const early = await onboard(db, u.id, { locations: [{ name: "Balkon", heated: false }] }, "2026-08-01");
    const [c] = await db.select().from(schema.check).where(eq(schema.check.householdId, early));
    expect(c.nextDueOn).toBe("2026-10-15");
  });

  it("ev planı + acil çanta; ikisinin de hedefleri hesaplanır", async () => {
    const u = await makeUser(db);
    const id = await onboard(db, u.id);
    const plans = await db.select().from(schema.plan).where(eq(schema.plan.householdId, id)).orderBy(asc(schema.plan.sort));
    expect(plans.map((p) => ({ name: p.name, days: p.days, evacuation: p.evacuation, active: p.active }))).toEqual([
      { name: homePlanName(14), days: 14, evacuation: false, active: true },
      { name: BAG_PLAN_NAME, days: 3, evacuation: true, active: true },
    ]);
    expect(plans[0].outages).toEqual(["power", "water"]);
    expect(plans[1].outages).toEqual(["power", "water", "gas", "comms"]);

    const water = await catalogId(db, "icme-suyu");
    const targets = await db
      .select()
      .from(schema.target)
      .where(inArray(schema.target.planId, plans.map((p) => p.id)));
    for (const p of plans) {
      const own = targets.filter((t) => t.planId === p.id);
      expect(own.length).toBeGreaterThan(0);
      const w = own.find((t) => t.catalogItemId === water);
      expect(w?.quantity ?? 0).toBeGreaterThan(0);
    }
    // 14 günlük planın su hedefi 3 günlük çantanınkinden büyük
    const waterOf = (planId: string) => targets.find((t) => t.planId === planId && t.catalogItemId === water)!.quantity;
    expect(waterOf(plans[0].id)).toBeGreaterThan(waterOf(plans[1].id));
  });

  it("acil çanta istenmezse tek plan; plan adı verilirse o ad kullanılır", async () => {
    const u = await makeUser(db);
    const id = await onboard(db, u.id, { createBagPlan: false, plan: { name: "Kış planı", days: 30 } });
    const plans = await db.select().from(schema.plan).where(eq(schema.plan.householdId, id));
    expect(plans).toEqual([expect.objectContaining({ name: "Kış planı", days: 30, evacuation: false })]);
  });

  it("emzirme bağlantısı yalnızca sağlık rızasıyla kurulur", async () => {
    const u = await makeUser(db);
    const people = [
      { key: "anne", nickname: "Anne", birthDate: "1992-01-01", sex: "female" as const, breastfeedingForKey: "bebek" },
      { key: "bebek", nickname: "Bebek", birthDate: "2026-09-01", birthPrecision: "day" as const, infantFeeding: "breast" as const },
    ];
    const linked = await onboard(db, u.id, { people, healthConsent: true });
    const unlinked = await onboard(db, u.id, { people, healthConsent: false });

    const mother = async (householdId: string) => {
      const [row] = await db
        .select()
        .from(schema.person)
        .where(and(eq(schema.person.householdId, householdId), eq(schema.person.nickname, "Anne")));
      return row;
    };
    const baby = async (householdId: string) => {
      const [row] = await db
        .select()
        .from(schema.person)
        .where(and(eq(schema.person.householdId, householdId), eq(schema.person.nickname, "Bebek")));
      return row;
    };
    expect((await mother(linked)).breastfeedingForPersonId).toBe((await baby(linked)).id);
    expect((await mother(unlinked)).breastfeedingForPersonId).toBeNull();
  });

  it("şema: kişisiz ya da adsız hane reddedilir, varsayılanlar doldurulur", () => {
    expect(() => onboardingSchema.parse(onboardingInput({ people: [] }))).toThrow(/En az bir kişi/);
    expect(() => onboardingSchema.parse(onboardingInput({ name: "  " }))).toThrow();
    expect(() => onboardingSchema.parse(onboardingInput({ plan: { days: 0 } }))).toThrow(/En az 1 gün/);
    const parsed = onboardingSchema.parse({ ...onboardingInput(), pets: undefined, locations: undefined, createBagPlan: undefined });
    expect(parsed).toMatchObject({ pets: [], locations: [], createBagPlan: true, healthConsent: false });
  });

  it("yeni hanenin panosu: kritik eksikler görünür; nakit ve belge kopyası listeye eklenecekler arasında değil", async () => {
    const u = await makeUser(db);
    const id = await onboard(db, u.id);
    const d = await getDashboard(db, id, TODAY);
    expect(d.lotCount).toBe(0);
    const gap = async (slug: string) => {
      const itemId = await catalogId(db, slug);
      return d.criticalGaps.find((g) => g.catalogItemId === itemId);
    };
    expect(await gap("icme-suyu")).toMatchObject({ buyable: true });
    expect(await gap("nakit-para")).toMatchObject({ buyable: false });
    expect(await gap("belge-kopyalari")).toMatchObject({ buyable: false });
    // Doğalgazlı ocak elektrik + su kesintisinde çalışır: kamp ocağı ve kartuş yedek, Kritik eksiklerde yok
    expect(await gap("kamp-ocagi")).toBeUndefined();
    expect(await gap("kamp-ocagi-kartus")).toBeUndefined();
  });

  it("aynı kullanıcı ikinci hane kurabilir; haneler birbirine karışmaz", async () => {
    const u = await makeUser(db);
    const a = await onboard(db, u.id, { name: "Ev" });
    const b = await onboard(db, u.id, { name: "Yazlık", people: [{ key: "x", nickname: "Ben", birthDate: "1980-01-01" }] });
    expect(a).not.toBe(b);
    const memberships = await db.select().from(schema.membership).where(eq(schema.membership.userId, u.id));
    expect(memberships.map((m) => m.role).sort()).toEqual(["owner", "owner"]);
    const peopleB = await db.select().from(schema.person).where(eq(schema.person.householdId, b));
    expect(peopleB.map((p) => p.nickname)).toEqual(["Ben"]);
  });
});
