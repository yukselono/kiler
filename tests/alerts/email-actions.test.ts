/** E-posta düğmeleri (SPEC §7.4, AC-ALR-04): tek kullanım, onay sayfasının yan etkisizliği, roller, geri alma. */
import { randomUUID } from "node:crypto";
import type { PGlite } from "@electric-sql/pglite";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db/client";
import * as schema from "@/lib/db/schema";
import { EMAIL_ACTION_ERROR, previewEmailAction, runEmailAction } from "@/lib/services/email-actions";
import { createActionToken } from "@/lib/services/notify";
import { createImportTestDb, makeHouseholdFixture } from "../import/db";

const NOW = new Date("2026-11-02T09:00:00Z");
const DAY = 86_400_000;

let db: Db;
let client: PGlite;

beforeAll(async () => {
  ({ db, client } = await createImportTestDb());
});
afterAll(async () => {
  await client.close();
});

async function catalogId(slug: string) {
  const [row] = await db.select({ id: schema.catalogItem.id }).from(schema.catalogItem).where(eq(schema.catalogItem.slug, slug));
  return row.id;
}

async function setup() {
  const ctx = await makeHouseholdFixture(db);
  const [l] = await db
    .insert(schema.lot)
    .values({
      householdId: ctx.householdId,
      catalogItemId: await catalogId("pil-aa"),
      quantity: 4,
      unit: "adet",
      dateType: "SKT",
      expiresOn: "2026-11-20",
      createdBy: ctx.userId,
      updatedBy: ctx.userId,
    })
    .returning();
  const [a] = await db
    .insert(schema.alert)
    .values({
      householdId: ctx.householdId,
      rule: "EXPIRY_SOON",
      subjectType: "lot",
      subjectId: l.id,
      severity: "high",
      title: "AA pil 18 gün içinde doluyor",
    })
    .returning();
  return { ...ctx, lotId: l.id, alertId: a.id };
}

type Ctx = Awaited<ReturnType<typeof setup>>;

async function token(ctx: Ctx, action: "consume" | "snooze7" | "add_to_list" | "unsubscribe", over: { userId?: string; alertId?: string; subjectId?: string } = {}) {
  const url = await createActionToken(
    db,
    {
      householdId: ctx.householdId,
      userId: over.userId ?? ctx.userId,
      alertId: over.alertId ?? ctx.alertId,
      action,
      subjectId: over.subjectId ?? (action === "consume" ? ctx.lotId : null),
    },
    NOW,
  );
  return url.split("/").pop()!;
}

async function lotStatus(id: string) {
  const [row] = await db.select({ status: schema.lot.status }).from(schema.lot).where(eq(schema.lot.id, id));
  return row.status;
}

async function addViewer(householdId: string) {
  const userId = `u_${randomUUID()}`;
  await db.insert(schema.user).values({ id: userId, name: "", email: `${userId}@example.com`, emailVerified: true });
  await db.insert(schema.membership).values({ householdId, userId, role: "viewer" });
  return userId;
}

describe("AC-ALR-04: Tüketildi bağlantısı bir kez çalışır", () => {
  it("ilk tıklama lotu tüketir, ikinci tıklama 'kullanıldı' der", async () => {
    const ctx = await setup();
    const t = await token(ctx, "consume");

    expect(await runEmailAction(db, t, NOW)).toEqual({ ok: true, action: "consume" });
    expect(await lotStatus(ctx.lotId)).toBe("consumed");

    expect(await runEmailAction(db, t, NOW)).toEqual({ ok: false, reason: EMAIL_ACTION_ERROR.used, status: 410 });
    expect(await previewEmailAction(db, t, NOW)).toEqual({ ok: false, reason: EMAIL_ACTION_ERROR.used });
  });

  it("aynı anda iki tıklamadan yalnızca biri çalışır", async () => {
    const ctx = await setup();
    const t = await token(ctx, "consume");
    const results = await Promise.all([runEmailAction(db, t, NOW), runEmailAction(db, t, NOW)]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok)).toEqual([{ ok: false, reason: EMAIL_ACTION_ERROR.used, status: 410 }]);
  });

  it("onay sayfası (GET) hiçbir şeyi değiştirmez", async () => {
    const ctx = await setup();
    const t = await token(ctx, "consume");
    const p = await previewEmailAction(db, t, NOW);
    expect(p).toEqual({ ok: true, action: "consume", subjectTitle: "AA pil 18 gün içinde doluyor" });
    expect(await previewEmailAction(db, t, NOW)).toEqual(p);
    expect(await lotStatus(ctx.lotId)).toBe("active");
  });
});

describe("geçersiz bağlantılar", () => {
  it("tanınmayan, bozuk ve süresi dolmuş bağlantılar", async () => {
    const ctx = await setup();
    expect(await runEmailAction(db, "x".repeat(32), NOW)).toMatchObject({ ok: false, reason: EMAIL_ACTION_ERROR.unknown });
    expect(await runEmailAction(db, "../../etc/passwd", NOW)).toMatchObject({ ok: false, reason: EMAIL_ACTION_ERROR.unknown });

    const t = await token(ctx, "consume");
    const later = new Date(NOW.getTime() + 8 * DAY);
    expect(await previewEmailAction(db, t, later)).toEqual({ ok: false, reason: EMAIL_ACTION_ERROR.expired });
    expect(await runEmailAction(db, t, later)).toMatchObject({ ok: false, reason: EMAIL_ACTION_ERROR.expired });
    expect(await lotStatus(ctx.lotId)).toBe("active");
  });

  it("stokta olmayan lot: kalıcı ret, bağlantı kullanılmış sayılır", async () => {
    const ctx = await setup();
    await db.update(schema.lot).set({ status: "discarded" }).where(eq(schema.lot.id, ctx.lotId));
    const t = await token(ctx, "consume");
    expect(await runEmailAction(db, t, NOW)).toEqual({ ok: false, reason: EMAIL_ACTION_ERROR.lotGone, status: 410 });
    expect(await lotStatus(ctx.lotId)).toBe("discarded");
    expect(await previewEmailAction(db, t, NOW)).toEqual({ ok: false, reason: EMAIL_ACTION_ERROR.used });
  });
});

describe("roller", () => {
  it("izleyici tüketemez ama abonelikten çıkabilir", async () => {
    const ctx = await setup();
    const viewer = await addViewer(ctx.householdId);

    const consume = await token(ctx, "consume", { userId: viewer });
    expect(await runEmailAction(db, consume, NOW)).toEqual({ ok: false, reason: EMAIL_ACTION_ERROR.viewer, status: 410 });
    expect(await lotStatus(ctx.lotId)).toBe("active");

    const unsub = await token(ctx, "unsubscribe", { userId: viewer });
    expect(await runEmailAction(db, unsub, NOW)).toEqual({ ok: true, action: "unsubscribe" });
    const [m] = await db
      .select({ notify: schema.membership.notify })
      .from(schema.membership)
      .where(and(eq(schema.membership.householdId, ctx.householdId), eq(schema.membership.userId, viewer)));
    expect(m.notify).toMatchObject({ unsubscribed: true });
  });

  it("haneden çıkarılmış üye işlem yapamaz", async () => {
    const ctx = await setup();
    const t = await token(ctx, "consume");
    await db.delete(schema.membership).where(eq(schema.membership.householdId, ctx.householdId));
    expect(await runEmailAction(db, t, NOW)).toEqual({ ok: false, reason: EMAIL_ACTION_ERROR.notMember, status: 410 });
    expect(await lotStatus(ctx.lotId)).toBe("active");
  });
});

describe("diğer işlemler", () => {
  it("7 gün ertele", async () => {
    const ctx = await setup();
    expect(await runEmailAction(db, await token(ctx, "snooze7"), NOW)).toEqual({ ok: true, action: "snooze7" });
    const [a] = await db.select().from(schema.alert).where(eq(schema.alert.id, ctx.alertId));
    expect(a.state).toBe("snoozed");
    expect(a.snoozeUntil?.toISOString()).toBe(new Date(NOW.getTime() + 7 * DAY).toISOString());
  });

  it("listeye ekle (lot uyarısı): aynı miktarda yenisi listeye girer", async () => {
    const ctx = await setup();
    expect(await runEmailAction(db, await token(ctx, "add_to_list"), NOW)).toEqual({ ok: true, action: "add_to_list" });
    const items = await db.select().from(schema.listItem).where(eq(schema.listItem.householdId, ctx.householdId));
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ catalogItemId: await catalogId("pil-aa"), quantity: 4, unit: "adet" });
  });

  it("beklenmeyen hata: işlem geri alınır, bağlantı yeniden denenebilir", async () => {
    const ctx = await setup();
    // Eksik uyarısı, var olmayan bir plana bağlı: listeye eklerken yabancı anahtar hatası (Refusal değil).
    const [gap] = await db
      .insert(schema.alert)
      .values({
        householdId: ctx.householdId,
        rule: "MISSING_CRITICAL",
        subjectType: "target",
        subjectId: "x",
        severity: "critical",
        title: "İçme suyu eksik",
        payload: { planId: randomUUID(), slug: "icme-suyu", gap: 10, unit: "L" },
      })
      .returning();
    const t = await token(ctx, "add_to_list", { alertId: gap.id });
    const r = await runEmailAction(db, t, NOW);
    expect(r).toMatchObject({ ok: false, status: 500 });
    expect(await previewEmailAction(db, t, NOW)).toMatchObject({ ok: true, action: "add_to_list" });
    expect(await db.select().from(schema.listItem).where(eq(schema.listItem.householdId, ctx.householdId))).toHaveLength(0);
  });
});
