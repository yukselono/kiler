/**
 * "Kişisel verilerim (JSON)": yalnızca kullanıcının kendi verisi ve üyesi olduğu haneler; belirteç ve QR anahtarı
 * gibi erişim sırları dosyaya girmez; ek modüller genişletme noktasından bölüm ekleyebilir.
 */
import { randomUUID } from "node:crypto";
import type { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db/client";
import * as s from "@/lib/db/schema";
import { collectPersonalData, HOUSEHOLD_SECTIONS, PERSONAL_EXPORT_FORMAT } from "@/lib/export/personal";
import { addMember, createTestDb, makeHousehold, makeUser } from "../settings/db";

let db: Db;
let client: PGlite;

beforeAll(async () => {
  ({ db, client } = await createTestDb());
});
afterAll(async () => {
  await client.close();
});

describe("collectPersonalData", () => {
  it("hesap, üyelikler, haneler (kişiler + sağlık alanları), rızalar ve e-posta kayıtları; başkasının hanesi yok", async () => {
    const now = new Date("2026-12-09T10:00:00Z");
    const a = await makeUser(db, { name: "Ayşe", email: `ayse-${randomUUID()}@example.com` });
    const b = await makeUser(db, { name: "Berk" });

    const mine = await makeHousehold(db, a, { name: "Evimiz", city: "İzmir", healthConsentAt: now, healthConsentBy: a.id });
    await db.update(s.membership).set({ notify: { digest: false } }).where(eq(s.membership.householdId, mine.id));
    const [mother] = await db
      .insert(s.person)
      .values({ householdId: mine.id, nickname: "Anne", birthDate: "1990-03-01", sex: "female", pregnancyDue: "2027-03-01", dietNote: "fıstık alerjisi" })
      .returning();
    const [baby] = await db
      .insert(s.person)
      .values({ householdId: mine.id, nickname: "Bebek", birthDate: "2026-06-01", birthPrecision: "day", usesDiapers: true, diaperSize: "3", sort: 1 })
      .returning();
    await db.update(s.person).set({ breastfeedingForPersonId: baby.id }).where(eq(s.person.id, mother.id));
    await db.insert(s.pet).values({ householdId: mine.id, name: "Pamuk", species: "Kedi", foodGPerDay: 60 });
    const qrToken = `qr-${randomUUID()}`;
    await db.insert(s.location).values({ householdId: mine.id, name: "Kiler", qrToken });
    await db.insert(s.device).values({ householdId: mine.id, name: "Fener", batteryType: "AA" });

    const shared = await makeHousehold(db, b, { name: "Annemler" });
    await addMember(db, shared.id, a.id, "viewer");
    const foreign = await makeHousehold(db, b, { name: "Berk'in evi" });
    await db.insert(s.person).values({ householdId: foreign.id, nickname: "Gizli", birthDate: "1980-01-01", dietNote: "başkasının notu" });

    const token = `tok-${randomUUID()}`;
    await db.insert(s.session).values([
      { id: randomUUID(), token, userId: a.id, expiresAt: new Date(now.getTime() + 86_400_000), userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1" },
      { id: randomUUID(), token: `old-${randomUUID()}`, userId: a.id, expiresAt: new Date(now.getTime() - 1000) },
      { id: randomUUID(), token: `b-${randomUUID()}`, userId: b.id, expiresAt: new Date(now.getTime() + 86_400_000) },
    ]);
    await db.insert(s.emailLog).values([
      { to: a.email.toUpperCase(), subject: "Kiler giriş kodunuz", kind: "otp", status: "sent", html: "<p>gizli içerik</p>" },
      { to: b.email, subject: "Berk'e uyarı", kind: "alert", status: "sent" },
    ]);

    const data = await collectPersonalData(db, a.id, now);
    const json = JSON.stringify(data);

    expect(data.format).toBe(PERSONAL_EXPORT_FORMAT);
    expect(data.account).toMatchObject({ id: a.id, email: a.email, name: "Ayşe" });
    expect(data.memberships.map((m) => [m.householdName, m.role])).toEqual([
      ["Evimiz", "owner"],
      ["Annemler", "viewer"],
    ]);
    expect(data.memberships[0].notificationSettings.digest).toBe(false);
    expect(data.consents).toEqual([{ kind: "health_data", householdId: mine.id, householdName: "Evimiz", givenAt: now.toISOString() }]);

    expect(data.households.map((h) => h.name)).toEqual(["Evimiz", "Annemler"]);
    const home = data.households[0] as Record<string, unknown> & { people: Record<string, unknown>[] };
    expect(home.settings).toMatchObject({ city: "İzmir" });
    expect(home.healthConsent).toEqual({ givenAt: now.toISOString(), givenByYou: true });
    expect(home.people[0]).toMatchObject({
      nickname: "Anne",
      birthDate: "1990-03-01",
      health: { pregnancyDue: "2027-03-01", breastfeedingFor: "Bebek", dietNote: "fıstık alerjisi", hasRegularMeds: false },
    });
    expect(home.people[1]).toMatchObject({ nickname: "Bebek", diaperSize: "3", usesDiapers: true });
    expect(home.pets).toEqual([expect.objectContaining({ name: "Pamuk", species: "Kedi" })]);
    expect(home.locations).toEqual([expect.objectContaining({ name: "Kiler" })]);
    expect(home.devices).toEqual([expect.objectContaining({ name: "Fener", batteryType: "AA" })]);

    expect(data.sessions).toHaveLength(1);
    expect(data.sessions[0].device).toBe("Safari · iOS");
    expect(data.emails).toEqual([expect.objectContaining({ kind: "otp", subject: "Kiler giriş kodunuz" })]);

    // Başkasının hanesi, oturum belirteçleri, QR anahtarı ve e-posta içeriği dosyada yok.
    expect(json).not.toContain("Berk'in evi");
    expect(json).not.toContain("başkasının notu");
    expect(json).not.toContain("Berk'e uyarı");
    expect(json).not.toContain(token);
    expect(json).not.toContain(qrToken);
    expect(json).not.toContain("gizli içerik");
  });

  it("genişletme noktası: hane bölümü yalnızca kullanıcının hanelerinde çağrılır", async () => {
    const a = await makeUser(db);
    const b = await makeUser(db);
    const mine = await makeHousehold(db, a);
    await makeHousehold(db, b);
    const seen: string[] = [];
    HOUSEHOLD_SECTIONS.push({
      key: "emergencyCard",
      collect: async (_db, { householdId }) => {
        seen.push(householdId);
        return { contacts: [] };
      },
    });
    try {
      const data = await collectPersonalData(db, a.id);
      expect(seen).toEqual([mine.id]);
      expect(data.households[0].emergencyCard).toEqual({ contacts: [] });
    } finally {
      HOUSEHOLD_SECTIONS.pop();
    }
  });

  it("hanesi olmayan kullanıcı", async () => {
    const u = await makeUser(db);
    const data = await collectPersonalData(db, u.id);
    expect(data.households).toEqual([]);
    expect(data.memberships).toEqual([]);
  });
});
