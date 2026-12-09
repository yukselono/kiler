import type { PGlite } from "@electric-sql/pglite";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db/client";
import { invite, membership } from "@/lib/db/schema";
import {
  acceptInvite,
  assertCanCreateHousehold,
  changeMemberRole,
  countOwnedHouseholds,
  createInvite,
  getInvitePreview,
  hashInviteToken,
  INVITE_DAILY_LIMIT,
  INVITE_DAILY_LIMIT_PER_USER,
  INVITE_EMAIL_SUBJECT,
  INVITE_TTL_DAYS,
  inviteInputSchema,
  inviteUrl,
  isSoleOwner,
  listMembers,
  listPendingInvites,
  maskEmail,
  MAX_OWNED_HOUSEHOLDS,
  removeMember,
  revokeInvite,
  SharingError,
} from "@/lib/services/invites";
import { addMember, createTestDb, makeHousehold, makeUser } from "./db";

const DAY = 86_400_000;
const T0 = new Date("2026-03-01T09:00:00Z");
const at = (days: number) => new Date(T0.getTime() + days * DAY);

let db: Db;
let client: PGlite;

beforeAll(async () => {
  ({ db, client } = await createTestDb());
});
afterAll(async () => {
  await client.close();
});

async function setup() {
  const owner = await makeUser(db, { name: "Ayşe Yılmaz" });
  const hh = await makeHousehold(db, owner, { name: "Yılmaz ailesi" });
  return { owner, hh };
}

async function codeOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    if (e instanceof SharingError) return e.code;
    throw e;
  }
  return "ok";
}

async function roleOf(householdId: string, userId: string) {
  const [m] = await db
    .select({ role: membership.role })
    .from(membership)
    .where(and(eq(membership.householdId, householdId), eq(membership.userId, userId)));
  return m?.role ?? null;
}

describe("davet oluşturma", () => {
  it("token'ın yalnızca SHA-256 özetini saklar, 7 gün geçerli", async () => {
    const { owner, hh } = await setup();
    const { token, invite: row } = await createInvite(db, {
      householdId: hh.id,
      email: "  Mehmet@Example.COM ",
      role: "viewer",
      invitedBy: owner.id,
      now: T0,
    });
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(row.tokenHash).toBe(hashInviteToken(token));
    expect(row.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(row.tokenHash).not.toContain(token);
    expect(row.email).toBe("mehmet@example.com");
    expect(row.role).toBe("viewer");
    expect(row.expiresAt.getTime() - T0.getTime()).toBe(INVITE_TTL_DAYS * DAY);

    const stored = await db.select().from(invite).where(eq(invite.householdId, hh.id));
    expect(JSON.stringify(stored)).not.toContain(token);
  });

  it("aynı adrese yeniden davet eski bağlantıyı geçersiz kılar", async () => {
    const { owner, hh } = await setup();
    const first = await createInvite(db, { householdId: hh.id, email: "zeynep@example.com", role: "editor", invitedBy: owner.id, now: T0 });
    const second = await createInvite(db, { householdId: hh.id, email: "Zeynep@example.com", role: "viewer", invitedBy: owner.id, now: at(1) });
    expect(second.token).not.toBe(first.token);

    const pending = await listPendingInvites(db, hh.id, at(1));
    expect(pending.map((p) => p.id)).toEqual([second.invite.id]);
    expect(pending[0].invitedByName).toBe("Ayşe Yılmaz");

    const user = await makeUser(db, { email: "zeynep@example.com" });
    expect(await codeOf(acceptInvite(db, { token: first.token, userId: user.id, now: at(1) }))).toBe("expired");
    expect(await codeOf(acceptInvite(db, { token: second.token, userId: user.id, now: at(1) }))).toBe("ok");
    expect(await roleOf(hh.id, user.id)).toBe("viewer");
  });

  it("zaten üye olan adresi reddeder (büyük/küçük harf önemsiz)", async () => {
    const { owner, hh } = await setup();
    const member = await makeUser(db, { email: "uye@example.com" });
    await addMember(db, hh.id, member.id, "editor");
    expect(
      await codeOf(createInvite(db, { householdId: hh.id, email: "UYE@example.com", role: "viewer", invitedBy: owner.id, now: T0 })),
    ).toBe("already_member");
  });

  it("24 saatte en fazla INVITE_DAILY_LIMIT davet", async () => {
    const { owner, hh } = await setup();
    for (let i = 0; i < INVITE_DAILY_LIMIT; i++) {
      await createInvite(db, { householdId: hh.id, email: `k${i}@example.com`, role: "viewer", invitedBy: owner.id, now: T0 });
    }
    expect(
      await codeOf(createInvite(db, { householdId: hh.id, email: "fazla@example.com", role: "viewer", invitedBy: owner.id, now: T0 })),
    ).toBe("rate_limited");
    // Bir gün sonra yeniden açılır
    expect(
      await codeOf(createInvite(db, { householdId: hh.id, email: "fazla@example.com", role: "viewer", invitedBy: owner.id, now: at(1.01) })),
    ).toBe("ok");
  });

  it("davet eden kişi başına günlük sınır tüm hanelerinde birlikte sayılır", async () => {
    const owner = await makeUser(db, { name: "Çok davetçi" });
    const a = await makeHousehold(db, owner, { name: "Ev A" });
    const b = await makeHousehold(db, owner, { name: "Ev B" });
    const half = INVITE_DAILY_LIMIT_PER_USER / 2;
    for (let i = 0; i < half; i++) {
      await createInvite(db, { householdId: a.id, email: `a${i}@example.com`, role: "viewer", invitedBy: owner.id, now: T0 });
      await createInvite(db, { householdId: b.id, email: `b${i}@example.com`, role: "viewer", invitedBy: owner.id, now: T0 });
    }
    // Hane başına sınır dolmadı ama kişi başına doldu
    expect(
      await codeOf(createInvite(db, { householdId: a.id, email: "fazla@example.com", role: "viewer", invitedBy: owner.id, now: at(0.5) })),
    ).toBe("rate_limited_user");
    // Aynı hanelerin başka sahibi davet gönderebilir
    const coOwner = await makeUser(db);
    await addMember(db, a.id, coOwner.id, "owner");
    expect(
      await codeOf(createInvite(db, { householdId: a.id, email: "fazla@example.com", role: "viewer", invitedBy: coOwner.id, now: at(0.5) })),
    ).toBe("ok");
    // 24 saat sonra yeniden açılır
    expect(
      await codeOf(createInvite(db, { householdId: b.id, email: "yarin@example.com", role: "viewer", invitedBy: owner.id, now: at(1.01) })),
    ).toBe("ok");
  });

  it("davet e-postasının konusu sabittir (kullanıcı metni içermez)", () => {
    expect(INVITE_EMAIL_SUBJECT).toBe("Kiler'de bir haneye davet edildiniz");
  });

  it("e-posta ve rol doğrulaması", () => {
    expect(inviteInputSchema.safeParse({ email: "gecersiz", role: "editor" }).success).toBe(false);
    expect(inviteInputSchema.safeParse({ email: "a@b.co", role: "owner" }).success).toBe(false);
    const ok = inviteInputSchema.parse({ email: " A@B.CO ", role: "editor" });
    expect(ok.email).toBe("a@b.co");
    expect(inviteUrl("http://localhost:3000/", "abc")).toBe("http://localhost:3000/davet/abc");
  });
});

describe("davet kabulü", () => {
  it("üyelik oluşturur ve daveti kullanıldı olarak işaretler", async () => {
    const { owner, hh } = await setup();
    const { token, invite: row } = await createInvite(db, { householdId: hh.id, email: "ali@example.com", role: "editor", invitedBy: owner.id, now: T0 });
    const ali = await makeUser(db, { email: "ali@example.com" });

    const preview = await getInvitePreview(db, token, { userId: ali.id, now: at(2) });
    expect(preview).toMatchObject({ status: "valid", householdName: "Yılmaz ailesi", role: "editor", inviterName: "Ayşe Yılmaz", memberRole: null });

    const res = await acceptInvite(db, { token, userId: ali.id, now: at(2) });
    expect(res).toEqual({ householdId: hh.id, role: "editor", alreadyMember: false });
    expect(await roleOf(hh.id, ali.id)).toBe("editor");

    const [after] = await db.select().from(invite).where(eq(invite.id, row.id));
    expect(after.acceptedAt?.getTime()).toBe(at(2).getTime());
    expect(after.acceptedBy).toBe(ali.id);
    expect(await listPendingInvites(db, hh.id, at(2))).toEqual([]);

    const usedPreview = await getInvitePreview(db, token, { userId: ali.id, now: at(3) });
    expect(usedPreview).toMatchObject({ status: "used", acceptedByViewer: true, memberRole: "editor" });
  });

  it("tek kullanımlık: başka kullanıcı → 'used'; aynı kullanıcı ikinci kez → zararsız", async () => {
    const { owner, hh } = await setup();
    const { token } = await createInvite(db, { householdId: hh.id, email: "can@example.com", role: "viewer", invitedBy: owner.id, now: T0 });
    const can = await makeUser(db, { email: "can@example.com" });
    const other = await makeUser(db);
    await acceptInvite(db, { token, userId: can.id, now: at(1) });

    expect(await codeOf(acceptInvite(db, { token, userId: other.id, now: at(1) }))).toBe("used");
    expect(await roleOf(hh.id, other.id)).toBeNull();

    const again = await acceptInvite(db, { token, userId: can.id, now: at(1) });
    expect(again).toEqual({ householdId: hh.id, role: "viewer", alreadyMember: true });

    // Haneden çıkarılan kişi eski bağlantıyla geri dönemez
    await removeMember(db, hh.id, can.id);
    expect(await codeOf(acceptInvite(db, { token, userId: can.id, now: at(2) }))).toBe("used");
    expect(await roleOf(hh.id, can.id)).toBeNull();
  });

  it("7 günden sonra süresi dolar", async () => {
    const { owner, hh } = await setup();
    const { token } = await createInvite(db, { householdId: hh.id, email: "eda@example.com", role: "editor", invitedBy: owner.id, now: T0 });
    const eda = await makeUser(db, { email: "eda@example.com" });
    expect((await getInvitePreview(db, token, { now: at(7) })).status).toBe("expired");
    expect(await codeOf(acceptInvite(db, { token, userId: eda.id, now: at(7) }))).toBe("expired");
    expect(await codeOf(acceptInvite(db, { token, userId: eda.id, now: at(6.99) }))).toBe("ok");
  });

  it("iptal edilen davet kabul edilemez", async () => {
    const { owner, hh } = await setup();
    const { token, invite: row } = await createInvite(db, { householdId: hh.id, email: "nur@example.com", role: "editor", invitedBy: owner.id, now: T0 });
    await revokeInvite(db, hh.id, row.id, at(1));
    const nur = await makeUser(db);
    expect(await codeOf(acceptInvite(db, { token, userId: nur.id, now: at(1) }))).toBe("expired");
    expect(await codeOf(revokeInvite(db, hh.id, row.id, at(1)))).toBe("invite_not_found");
  });

  it("başka hanenin davetini iptal edemez", async () => {
    const a = await setup();
    const b = await setup();
    const { invite: row } = await createInvite(db, { householdId: a.hh.id, email: "x@example.com", role: "viewer", invitedBy: a.owner.id, now: T0 });
    expect(await codeOf(revokeInvite(db, b.hh.id, row.id, at(1)))).toBe("invite_not_found");
    expect(await listPendingInvites(db, a.hh.id, at(1))).toHaveLength(1);
  });

  it("geçersiz token → 'invalid'", async () => {
    const u = await makeUser(db);
    expect(await codeOf(acceptInvite(db, { token: "yok", userId: u.id }))).toBe("invalid");
    expect(await codeOf(acceptInvite(db, { token: "a".repeat(43), userId: u.id }))).toBe("invalid");
    expect((await getInvitePreview(db, "../../etc")).status).toBe("invalid");
    expect((await getInvitePreview(db, "b".repeat(43))).status).toBe("invalid");
  });

  it("zaten üye olan kullanıcının rolü değişmez (sahip düşürülmez)", async () => {
    const { owner, hh } = await setup();
    const { token } = await createInvite(db, { householdId: hh.id, email: "baska@example.com", role: "viewer", invitedBy: owner.id, now: T0 });
    // Davet gönderildikten sonra bu adresin sahibi başka yoldan sahip olarak eklendi.
    const baska = await makeUser(db, { email: "baska@example.com" });
    await addMember(db, hh.id, baska.id, "owner");
    const res = await acceptInvite(db, { token, userId: baska.id, now: at(1) });
    expect(res).toEqual({ householdId: hh.id, role: "owner", alreadyMember: true });
    expect(await roleOf(hh.id, baska.id)).toBe("owner");
  });

  it("yalnızca davet edilen adresle kabul edilir (büyük/küçük harf önemsiz); başka hesap daveti tüketemez", async () => {
    const { owner, hh } = await setup();
    const { token, invite: row } = await createInvite(db, { householdId: hh.id, email: "Selin@Example.com", role: "editor", invitedBy: owner.id, now: T0 });

    // Bağlantı iletilmiş: başka hesap (ve hane sahibinin kendisi) kabul edemez, davet bekler durumda kalır.
    const stranger = await makeUser(db, { email: "yabanci@example.com" });
    expect(await codeOf(acceptInvite(db, { token, userId: stranger.id, now: at(1) }))).toBe("email_mismatch");
    expect(await codeOf(acceptInvite(db, { token, userId: owner.id, now: at(1) }))).toBe("email_mismatch");
    expect(await roleOf(hh.id, stranger.id)).toBeNull();
    expect((await listPendingInvites(db, hh.id, at(1))).map((p) => p.id)).toEqual([row.id]);

    const selin = await makeUser(db, { email: "SELIN@example.COM" });
    expect(await acceptInvite(db, { token, userId: selin.id, now: at(1) })).toEqual({ householdId: hh.id, role: "editor", alreadyMember: false });
    expect(await roleOf(hh.id, selin.id)).toBe("editor");
  });

  it("e-posta maskeleme", () => {
    expect(maskEmail("mehmet@example.com")).toBe("me•••@example.com");
    expect(maskEmail("ab@example.com")).toBe("a•••@example.com");
    expect(maskEmail("a@example.com")).toBe("a•••@example.com");
    expect(maskEmail("gecersiz")).toBe("•••");
  });
});

describe("hane sayısı sınırı", () => {
  it(`kullanıcı en fazla ${MAX_OWNED_HOUSEHOLDS} haneye sahip olabilir; üyesi olduğu haneler sayılmaz`, async () => {
    const u = await makeUser(db);
    const other = await setup();
    await addMember(db, other.hh.id, u.id, "editor");
    for (let i = 0; i < MAX_OWNED_HOUSEHOLDS; i++) {
      await assertCanCreateHousehold(db, u.id);
      await makeHousehold(db, u, { name: `Ev ${i}` });
    }
    expect(await countOwnedHouseholds(db, u.id)).toBe(MAX_OWNED_HOUSEHOLDS);
    expect(await codeOf(assertCanCreateHousehold(db, u.id))).toBe("household_limit");
  });
});

describe("üyeler ve son sahip", () => {
  it("son sahip düşürülemez, çıkarılamaz, ayrılamaz", async () => {
    const { owner, hh } = await setup();
    const ed = await makeUser(db, { name: "" , email: "ed@example.com" });
    await addMember(db, hh.id, ed.id, "editor");

    expect(await codeOf(changeMemberRole(db, hh.id, owner.id, "editor"))).toBe("last_owner");
    expect(await codeOf(removeMember(db, hh.id, owner.id))).toBe("last_owner");
    expect(await codeOf(removeMember(db, hh.id, owner.id, { self: true }))).toBe("sole_owner_leave");

    const members = await listMembers(db, hh.id);
    expect(members.map((m) => [m.email, m.role])).toEqual([
      [owner.email, "owner"],
      ["ed@example.com", "editor"],
    ]);
    expect(isSoleOwner(members, owner.id)).toBe(true);

    // İkinci bir sahip olunca ilk sahip ayrılabilir
    await changeMemberRole(db, hh.id, ed.id, "owner");
    expect(isSoleOwner(await listMembers(db, hh.id), owner.id)).toBe(false);
    await removeMember(db, hh.id, owner.id, { self: true });
    expect(await roleOf(hh.id, owner.id)).toBeNull();
    expect(await codeOf(changeMemberRole(db, hh.id, ed.id, "viewer"))).toBe("last_owner");
  });

  it("rol değiştirme ve üye çıkarma", async () => {
    const { hh } = await setup();
    const v = await makeUser(db);
    await addMember(db, hh.id, v.id, "viewer");
    await changeMemberRole(db, hh.id, v.id, "editor");
    expect(await roleOf(hh.id, v.id)).toBe("editor");
    await removeMember(db, hh.id, v.id);
    expect(await roleOf(hh.id, v.id)).toBeNull();
    expect(await codeOf(removeMember(db, hh.id, v.id))).toBe("not_member");
    expect(await codeOf(changeMemberRole(db, hh.id, "yok", "viewer"))).toBe("not_member");
  });
});
