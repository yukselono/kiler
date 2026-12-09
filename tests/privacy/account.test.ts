/**
 * Hesap silme: hane kararları (sil / ayrıl / engelle), e-posta kodu doğrulaması ve kişisel veri temizliği.
 */
import { randomUUID } from "node:crypto";
import type { PGlite } from "@electric-sql/pglite";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db/client";
import * as s from "@/lib/db/schema";
import {
  AccountDeletionError,
  DELETE_CODE_MAX_ATTEMPTS,
  DELETE_CODE_RESEND_MS,
  DELETE_CODE_TTL_MS,
  deleteAccount,
  deleteAccountWithCode,
  deletionCodeIdentifier,
  emailMatches,
  issueDeletionCode,
  planAccountDeletion,
  verifyDeletionCode,
} from "@/lib/services/account";
import { addMember, createTestDb, makeHousehold, makeUser } from "../settings/db";

let db: Db;
let client: PGlite;

beforeAll(async () => {
  ({ db, client } = await createTestDb());
});
afterAll(async () => {
  await client.close();
});

async function expectCode(p: Promise<unknown>, code: AccountDeletionError["code"]) {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(AccountDeletionError);
  expect((err as AccountDeletionError).code).toBe(code);
  return err as AccountDeletionError;
}

const count = async (table: Parameters<Db["$count"]>[0], where?: Parameters<Db["$count"]>[1]) => db.$count(table, where);

describe("planAccountDeletion", () => {
  it("tek üye → sil, başka sahip var → ayrıl, düzenleyici → ayrıl, tek sahip + başka üye → engel", async () => {
    const a = await makeUser(db);
    const b = await makeUser(db);
    const alone = await makeHousehold(db, a, { name: "Yalnız" });
    const shared = await makeHousehold(db, a, { name: "Ortak" });
    await addMember(db, shared.id, b.id, "owner");
    const guest = await makeHousehold(db, b, { name: "Misafir" });
    await addMember(db, guest.id, a.id, "editor");

    let plan = await planAccountDeletion(db, a.id);
    expect(plan.deleteHouseholds.map((h) => h.name)).toEqual(["Yalnız"]);
    expect(plan.leaveHouseholds.map((h) => h.name).sort()).toEqual(["Misafir", "Ortak"]);
    expect(plan.blocking).toEqual([]);

    const blocked = await makeHousehold(db, a, { name: "Kalabalık" });
    await addMember(db, blocked.id, b.id, "viewer");
    plan = await planAccountDeletion(db, a.id);
    expect(plan.blocking).toEqual([{ id: blocked.id, name: "Kalabalık", otherMembers: 1 }]);

    // Engel varken hiçbir şey silinmez.
    const err = await expectCode(deleteAccount(db, a.id), "sole_owner");
    expect(err.message).toContain("“Kalabalık”");
    expect(err.message).toContain("başka bir üyeyi sahip yapın");
    expect(await count(s.user, eq(s.user.id, a.id))).toBe(1);
    expect(await count(s.household, eq(s.household.id, alone.id))).toBe(1);
  });
});

describe("doğrulama kodu", () => {
  it("6 hane, yalnızca özeti saklanır; bekleme süresi; hatalı denemeler sayılır ve sınırda kod silinir", async () => {
    const u = await makeUser(db);
    const t0 = new Date("2026-12-09T10:00:00Z");
    const code = await issueDeletionCode(db, u.id, t0);
    expect(code).toMatch(/^\d{6}$/);
    const [row] = await db.select().from(s.verification).where(eq(s.verification.identifier, deletionCodeIdentifier(u.id)));
    expect(row.value).not.toContain(code);

    await expectCode(issueDeletionCode(db, u.id, new Date(t0.getTime() + 10_000)), "cooldown");

    const wrong = code === "000000" ? "111111" : "000000";
    const first = await expectCode(verifyDeletionCode(db, u.id, wrong, t0), "code_invalid");
    expect(first.message).toBe(`Kod hatalı. ${DELETE_CODE_MAX_ATTEMPTS - 1} deneme hakkınız kaldı.`);
    for (let i = 2; i < DELETE_CODE_MAX_ATTEMPTS; i++) await expectCode(verifyDeletionCode(db, u.id, wrong, t0), "code_invalid");
    await expectCode(verifyDeletionCode(db, u.id, wrong, t0), "too_many_attempts");
    // Kod silindi: doğru kod da artık geçmez.
    await expectCode(verifyDeletionCode(db, u.id, code, t0), "code_missing");
  });

  it("süresi dolan kod reddedilir; yeni kod eskisini geçersiz kılar; boşluklu yapıştırma kabul edilir", async () => {
    const u = await makeUser(db);
    const t0 = new Date("2026-12-09T10:00:00Z");
    const old = await issueDeletionCode(db, u.id, t0);
    await expectCode(verifyDeletionCode(db, u.id, old, new Date(t0.getTime() + DELETE_CODE_TTL_MS + 1)), "code_expired");

    const t1 = new Date(t0.getTime() + DELETE_CODE_RESEND_MS + 1);
    const a = await issueDeletionCode(db, u.id, t1);
    const t2 = new Date(t1.getTime() + DELETE_CODE_RESEND_MS + 1);
    const b = await issueDeletionCode(db, u.id, t2);
    if (a !== b) await expectCode(verifyDeletionCode(db, u.id, a, t2), "code_invalid");
    await expect(verifyDeletionCode(db, u.id, `${b.slice(0, 3)} ${b.slice(3)}`, t2)).resolves.toBeUndefined();
  });

  it("e-posta onayı: büyük/küçük harf ve boşluk önemsiz; uyuşmazlık deneme hakkından düşmez", async () => {
    expect(emailMatches("  Ali@Example.com ", "ali@example.com")).toBe(true);
    expect(emailMatches("", "")).toBe(false);
    const u = await makeUser(db, { email: `kod-${randomUUID()}@example.com` });
    const code = await issueDeletionCode(db, u.id);
    await expectCode(
      deleteAccountWithCode(db, { userId: u.id, email: u.email, code, confirmEmail: "baska@example.com" }),
      "email_mismatch",
    );
    const [row] = await db.select().from(s.verification).where(eq(s.verification.identifier, deletionCodeIdentifier(u.id)));
    expect(JSON.parse(row.value).a).toBe(0);
    await deleteAccountWithCode(db, { userId: u.id, email: u.email, code, confirmEmail: u.email.toUpperCase() });
    expect(await count(s.user, eq(s.user.id, u.id))).toBe(0);
    expect(await count(s.verification, eq(s.verification.identifier, deletionCodeIdentifier(u.id)))).toBe(0);
  });
});

describe("deleteAccount — temizlik", () => {
  it("hesap ve kişisel verisi silinir, paylaşılan hane kalır, kimlik referansları boşaltılır", async () => {
    const now = new Date("2026-12-09T10:00:00Z");
    const a = await makeUser(db, { email: `silinecek-${randomUUID()}@example.com`, name: "Ali" });
    const b = await makeUser(db, { name: "Berk" });
    const c = await makeUser(db);
    const email = a.email;

    // Tek üyesi olunan hane (kişi, konum ve lot ile) → silinir
    const alone = await makeHousehold(db, a, { name: "Yalnız" });
    await db.insert(s.person).values({ householdId: alone.id, nickname: "Ali", birthDate: "1990-01-01" });
    const [cat] = await db.insert(s.catalogItem).values({ slug: `x-${randomUUID()}`, name: "Su", category: "Su", unit: "L", householdId: alone.id }).returning();
    await db.insert(s.lot).values({ householdId: alone.id, catalogItemId: cat.id, unit: "L", createdBy: a.id });

    // Ortak hane (B de sahip) → yalnızca üyelik silinir
    const shared = await makeHousehold(db, a, { name: "Ortak", healthConsentAt: now, healthConsentBy: a.id });
    await addMember(db, shared.id, b.id, "owner");
    const [sharedCat] = await db
      .insert(s.catalogItem)
      .values({ slug: `y-${randomUUID()}`, name: "Pil", category: "Enerji", unit: "adet", householdId: shared.id })
      .returning();
    const [sharedLot] = await db
      .insert(s.lot)
      .values({ householdId: shared.id, catalogItemId: sharedCat.id, unit: "adet", createdBy: a.id, updatedBy: a.id })
      .returning();
    const [li] = await db
      .insert(s.listItem)
      .values({ householdId: shared.id, title: "Pil", createdBy: a.id, checkedBy: a.id, checked: true })
      .returning();
    await db.insert(s.auditLog).values({ householdId: shared.id, userId: a.id, entity: "lot", entityId: sharedLot.id });

    // Davetler: A'nın gönderdiği bekleyen davet → iptal; A'nın kabul ettiği davet → silinir
    const [pending] = await db
      .insert(s.invite)
      .values({ householdId: shared.id, email: "c@example.com", tokenHash: randomUUID(), expiresAt: new Date(now.getTime() + 86_400_000), invitedBy: a.id })
      .returning();
    const other = await makeHousehold(db, c, { name: "Başka" });
    await addMember(db, other.id, a.id, "viewer");
    await db.insert(s.invite).values({
      householdId: other.id,
      email,
      tokenHash: randomUUID(),
      expiresAt: now,
      acceptedAt: now,
      acceptedBy: a.id,
      invitedBy: c.id,
    });

    // Better Auth kayıtları, uyarı teslimleri, e-posta eylem belirteçleri, gönderim kayıtları
    await db.insert(s.session).values({ id: randomUUID(), token: randomUUID(), userId: a.id, expiresAt: new Date(now.getTime() + 86_400_000) });
    await db.insert(s.account).values({ id: randomUUID(), accountId: a.id, providerId: "credential", userId: a.id });
    await db.insert(s.verification).values([
      { id: randomUUID(), identifier: `sign-in-otp-${email}`, value: "hash:0", expiresAt: now },
      { id: randomUUID(), identifier: `change-email-otp-${a.id}:yeni@example.com`, value: "hash:0", expiresAt: now },
      { id: randomUUID(), identifier: `delete-account-${randomUUID()}`, value: a.id, expiresAt: now },
      { id: randomUUID(), identifier: `sign-in-otp-${b.email}`, value: "hash:0", expiresAt: now },
    ]);
    const [al] = await db
      .insert(s.alert)
      .values({ householdId: shared.id, rule: "EXPIRY", subjectType: "lot", subjectId: sharedLot.id, severity: "high" })
      .returning();
    await db.insert(s.alertDelivery).values([
      { alertId: al.id, userId: a.id, channel: "instant" },
      { alertId: al.id, userId: b.id, channel: "instant" },
    ]);
    await db.insert(s.emailActionToken).values({ tokenHash: randomUUID(), alertId: al.id, householdId: shared.id, userId: a.id, action: "consume", expiresAt: now });
    await db.insert(s.emailLog).values([
      { to: email.toUpperCase(), subject: "Kiler giriş kodunuz", kind: "otp", status: "sent" },
      { to: email, subject: "Uyarı", kind: "alert", status: "sent" },
      { to: b.email, subject: "Uyarı", kind: "alert", status: "sent" },
    ]);

    const result = await deleteAccount(db, a.id, now);
    expect(result).toEqual({ deletedHouseholds: 1, leftHouseholds: 2 });

    // Hesap ve doğrudan bağlı kayıtlar
    expect(await count(s.user, eq(s.user.id, a.id))).toBe(0);
    expect(await count(s.session, eq(s.session.userId, a.id))).toBe(0);
    expect(await count(s.account, eq(s.account.userId, a.id))).toBe(0);
    expect(await count(s.membership, eq(s.membership.userId, a.id))).toBe(0);
    expect(await count(s.alertDelivery, eq(s.alertDelivery.userId, a.id))).toBe(0);
    expect(await count(s.alertDelivery, eq(s.alertDelivery.userId, b.id))).toBe(1);
    expect(await count(s.emailActionToken, eq(s.emailActionToken.userId, a.id))).toBe(0);
    expect(await count(s.emailLog, sql`lower(${s.emailLog.to}) = ${email}`)).toBe(0);
    expect(await count(s.emailLog, eq(s.emailLog.to, b.email))).toBe(1);
    const verifs = await db.select({ identifier: s.verification.identifier }).from(s.verification);
    expect(verifs.map((v) => v.identifier)).toContain(`sign-in-otp-${b.email}`);
    expect(verifs.filter((v) => v.identifier.includes(email) || v.identifier.includes(a.id))).toEqual([]);
    expect(await count(s.verification, eq(s.verification.value, a.id))).toBe(0);

    // Haneler
    expect(await count(s.household, eq(s.household.id, alone.id))).toBe(0);
    expect(await count(s.person, eq(s.person.householdId, alone.id))).toBe(0);
    const [sharedNow] = await db.select().from(s.household).where(eq(s.household.id, shared.id));
    expect(sharedNow.healthConsentBy).toBeNull();
    expect(sharedNow.healthConsentAt).toEqual(now);
    expect(await count(s.membership, eq(s.membership.householdId, shared.id))).toBe(1);

    // Kalan hanelerde kimlik referansları boşaltıldı
    const [lotNow] = await db.select().from(s.lot).where(eq(s.lot.id, sharedLot.id));
    expect(lotNow).toMatchObject({ createdBy: null, updatedBy: null });
    const [liNow] = await db.select().from(s.listItem).where(eq(s.listItem.id, li.id));
    expect(liNow).toMatchObject({ createdBy: null, checkedBy: null });
    expect(await count(s.auditLog, eq(s.auditLog.userId, a.id))).toBe(0);
    expect(await count(s.auditLog, eq(s.auditLog.householdId, shared.id))).toBe(1);

    // Davetler
    const [pendingNow] = await db.select().from(s.invite).where(eq(s.invite.id, pending.id));
    expect(pendingNow.expiresAt.getTime()).toBeLessThanOrEqual(now.getTime());
    expect(pendingNow.invitedBy).toBeNull();
    expect(await count(s.invite, eq(s.invite.email, email))).toBe(0);
  });

  it("olmayan hesap", async () => {
    await expectCode(deleteAccount(db, "yok"), "not_found");
  });
});
