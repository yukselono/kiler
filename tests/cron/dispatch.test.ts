/**
 * dispatchHousehold: dilim kilidi, "en fazla bir kez" gönderim kaydı (çökme sınırsız tekrar gönderime yol açmaz),
 * başarısız gönderimin geri alınması, toplu belirteç ekleme, List-Unsubscribe başlıkları, engellenen adresler.
 */
import type { PGlite } from "@electric-sql/pglite";
import { and, eq, ne } from "drizzle-orm";
import { render, toPlainText } from "react-email";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/lib/db/client";
import * as schema from "@/lib/db/schema";
import type { SendEmailInput, SendEmailResult } from "@/lib/email/send";
import { evaluateHousehold } from "@/lib/services/alerts";
import { dispatchHousehold, dispatchSlot, TOKEN_TTL_MS, UNSUBSCRIBE_TTL_MS, unsubscribeHeaders } from "@/lib/services/notify";
import { createImportTestDb } from "../import/db";
import { addMember, makeUser } from "../settings/db";
import { catalogId, DAY, deliveriesFor, HOUR, makeAlertingHousehold, NOW, withEnv } from "./helpers";

const mail = vi.hoisted(() => ({
  sent: [] as SendEmailInput[],
  behave: "ok" as "ok" | "fail" | "crash" | "suppressed",
  crashFor: null as string | null,
}));

vi.mock("@/lib/email/send", () => ({
  sendEmail: async (input: SendEmailInput): Promise<SendEmailResult> => {
    mail.sent.push(input);
    if (mail.behave === "crash" || mail.crashFor === input.to) throw new Error("süreç gönderimden hemen sonra öldü");
    if (mail.behave === "fail") return { ok: false, error: "rate_limit_exceeded" };
    if (mail.behave === "suppressed") return { ok: false, suppressed: true, error: "suppressed" };
    return { ok: true, id: `re_${mail.sent.length}` };
  },
}));

let db: Db;
let client: PGlite;

beforeAll(async () => {
  ({ db, client } = await createImportTestDb());
});
afterAll(async () => {
  await client.close();
});
beforeEach(() => {
  mail.sent = [];
  mail.behave = "ok";
  mail.crashFor = null;
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

async function setup() {
  const ctx = await makeAlertingHousehold(db);
  await evaluateHousehold(db, ctx.householdId, { now: NOW });
  return ctx;
}

const instantMails = () => mail.sent.filter((m) => m.kind === "alert");

describe("dispatchSlot", () => {
  it("en son çalıştırma saatine (UTC 05, 07, 15) yuvarlar; 05'ten önce önceki günün 15'i", () => {
    expect(dispatchSlot(new Date("2026-12-09T05:00:00Z"))).toBe("2026-12-09@05");
    expect(dispatchSlot(new Date("2026-12-09T05:41:00Z"))).toBe("2026-12-09@05");
    expect(dispatchSlot(new Date("2026-12-09T07:00:01Z"))).toBe("2026-12-09@07");
    expect(dispatchSlot(new Date("2026-12-09T14:59:59Z"))).toBe("2026-12-09@07");
    expect(dispatchSlot(new Date("2026-12-09T23:10:00Z"))).toBe("2026-12-09@15");
    expect(dispatchSlot(new Date("2026-12-09T02:00:00Z"))).toBe("2026-12-08@15");
    expect(dispatchSlot(new Date("2027-01-01T03:00:00Z"))).toBe("2026-12-31@15");
  });
});

describe("dispatchHousehold: tekil dağıtım", () => {
  it("aynı dilimde ikinci çağrı hiçbir şey yapmaz; sonraki dilimde gönderilmiş uyarı yeniden gitmez", async () => {
    const ctx = await setup();
    const first = await dispatchHousehold(db, ctx.householdId, NOW);
    expect(first).toMatchObject({ skipped: false, instantEmails: 1, digestEmails: 1 });

    const second = await dispatchHousehold(db, ctx.householdId, new Date(NOW.getTime() + 10 * 60_000));
    expect(second.skipped).toBe(true);

    const nextSlot = await dispatchHousehold(db, ctx.householdId, new Date(NOW.getTime() + 6 * HOUR));
    expect(nextSlot).toMatchObject({ skipped: false, instantEmails: 0, digestEmails: 0 });
    expect(instantMails()).toHaveLength(1);
    expect(mail.sent.filter((m) => m.kind === "digest")).toHaveLength(1);

    const [claim] = await db
      .select()
      .from(schema.dispatchClaim)
      .where(and(eq(schema.dispatchClaim.householdId, ctx.householdId), eq(schema.dispatchClaim.slot, dispatchSlot(NOW))));
    expect(claim.finishedAt).not.toBeNull();
  });

  it("eşzamanlı iki dağıtımdan yalnızca biri gönderir", async () => {
    const ctx = await setup();
    const [a, b] = await Promise.all([dispatchHousehold(db, ctx.householdId, NOW), dispatchHousehold(db, ctx.householdId, NOW)]);
    expect([a.skipped, b.skipped].sort()).toEqual([false, true]);
    expect(instantMails()).toHaveLength(1);
  });

  it("gönderimden sonra çökme: kayıt önceden yazıldığı için sonraki dilimler yeniden göndermez", async () => {
    const ctx = await setup();
    mail.behave = "crash";
    await expect(dispatchHousehold(db, ctx.householdId, NOW)).rejects.toThrow("süreç");
    expect(instantMails()).toHaveLength(1);
    expect((await deliveriesFor(db, ctx.userId)).some((d) => d.channel === "instant")).toBe(true);

    mail.behave = "ok";
    // Aynı dilim kilitli kalır (bir şey kaydedildi); sonraki dilimler ve günler yeniden göndermez.
    expect((await dispatchHousehold(db, ctx.householdId, NOW)).skipped).toBe(true);
    for (const h of [6, 22, 30, 46]) await dispatchHousehold(db, ctx.householdId, new Date(NOW.getTime() + h * HOUR));
    expect(instantMails()).toHaveLength(1);
  });

  it("gönderilemeyen e-posta: kayıt ve belirteçler geri alınır, sonraki dilimde bir kez yeniden denenir", async () => {
    const ctx = await setup();
    mail.behave = "fail";
    const r = await dispatchHousehold(db, ctx.householdId, NOW);
    expect(r).toMatchObject({ instantEmails: 0, failedEmails: 2 });
    expect((await deliveriesFor(db, ctx.userId)).filter((d) => d.channel === "instant")).toHaveLength(0);
    const tokens = await db.select().from(schema.emailActionToken).where(eq(schema.emailActionToken.householdId, ctx.householdId));
    expect(tokens.filter((t) => t.action !== "unsubscribe" || t.alertId !== null)).toHaveLength(0);

    mail.behave = "ok";
    mail.sent = [];
    const retry = await dispatchHousehold(db, ctx.householdId, new Date(NOW.getTime() + 6 * HOUR));
    expect(retry.instantEmails).toBe(1);
    // Özet, önceki davranış gibi bir sonraki haftaya kalır (dilim işaretlendi).
    expect(retry.digestEmails).toBe(0);
    await dispatchHousehold(db, ctx.householdId, new Date(NOW.getTime() + 30 * HOUR));
    expect(instantMails()).toHaveLength(1);
  });

  it("bir üyedeki beklenmeyen hata diğer üyelerin e-postasını engellemez", async () => {
    const ctx = await setup();
    const other = await makeUser(db);
    await addMember(db, ctx.householdId, other.id, "editor");
    const [owner] = await db.select().from(schema.user).where(eq(schema.user.id, ctx.userId));
    mail.crashFor = owner.email;
    await expect(dispatchHousehold(db, ctx.householdId, NOW)).rejects.toThrow("süreç");
    expect(instantMails().map((m) => m.to).sort()).toEqual([owner.email, other.email].sort());
    expect((await deliveriesFor(db, other.id)).some((d) => d.channel === "instant")).toBe(true);
  });

  it("kayıttan önce hata (ör. üretimde imza anahtarı yok): kilit bırakılır, aynı dilimde yeniden denenebilir", async () => {
    const ctx = await setup();
    const restore = withEnv({ VERCEL_ENV: "production", EMAIL_ACTION_SECRET: undefined, BETTER_AUTH_SECRET: undefined });
    try {
      await expect(dispatchHousehold(db, ctx.householdId, NOW)).rejects.toThrow("EMAIL_ACTION_SECRET");
    } finally {
      restore();
    }
    expect(mail.sent).toHaveLength(0);
    const again = await dispatchHousehold(db, ctx.householdId, NOW);
    expect(again).toMatchObject({ skipped: false, instantEmails: 1 });
  });
});

describe("dispatchHousehold: e-posta içeriği", () => {
  it("belirteçler tek seferde eklenir; abonelikten çıkma 180 gün, diğerleri 7 gün geçerli", async () => {
    const ctx = await setup();
    await dispatchHousehold(db, ctx.householdId, NOW);
    const tokens = await db.select().from(schema.emailActionToken).where(eq(schema.emailActionToken.householdId, ctx.householdId));
    const unsub = tokens.filter((t) => t.action === "unsubscribe");
    const others = tokens.filter((t) => t.action !== "unsubscribe");
    expect(unsub).toHaveLength(2); // anlık + özet
    expect(others.length).toBeGreaterThanOrEqual(3); // tüketildi + listeye ekle + ertele
    for (const t of unsub) expect(t.expiresAt.getTime()).toBe(NOW.getTime() + UNSUBSCRIBE_TTL_MS);
    for (const t of others) expect(t.expiresAt.getTime()).toBe(NOW.getTime() + TOKEN_TTL_MS);
    expect(UNSUBSCRIBE_TTL_MS).toBe(180 * DAY);
    expect(TOKEN_TTL_MS).toBe(7 * DAY);
  });

  it("List-Unsubscribe + List-Unsubscribe-Post (RFC 8058) başlıkları ve Idempotency-Key", async () => {
    const ctx = await setup();
    await dispatchHousehold(db, ctx.householdId, NOW);
    expect(mail.sent).toHaveLength(2);
    for (const m of mail.sent) {
      expect(m.headers?.["List-Unsubscribe"]).toMatch(/^<http:\/\/localhost:3000\/api\/email-action\/[A-Za-z0-9_-]{32}>$/);
      expect(m.headers?.["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
      expect(m.idempotencyKey).toBe(`kiler/${m.kind}/${ctx.householdId}/${ctx.userId}/${dispatchSlot(NOW)}`);
    }
    expect(unsubscribeHeaders("https://x.test/a")).toEqual({
      "List-Unsubscribe": "<https://x.test/a>",
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    });
  });

  it("adresi engellenmiş üyeye bildirim gönderilmez", async () => {
    const ctx = await setup();
    const [u] = await db.select().from(schema.user).where(eq(schema.user.id, ctx.userId));
    await db.insert(schema.emailSuppression).values({ email: u.email.toLowerCase(), reason: "complaint" });
    const r = await dispatchHousehold(db, ctx.householdId, NOW);
    expect(r).toMatchObject({ skipped: false, instantEmails: 0, digestEmails: 0 });
    expect(mail.sent).toHaveLength(0);
  });

  it("gönderim sırasında engellenen adres: kayıt korunur, yeniden denenmez", async () => {
    const ctx = await setup();
    mail.behave = "suppressed";
    const r = await dispatchHousehold(db, ctx.householdId, NOW);
    expect(r).toMatchObject({ instantEmails: 0, failedEmails: 0 });
    mail.behave = "ok";
    mail.sent = [];
    await dispatchHousehold(db, ctx.householdId, new Date(NOW.getTime() + 6 * HOUR));
    expect(instantMails()).toHaveLength(0);
  });
});

describe("dispatchHousehold: yeni hane", () => {
  it("kritik eksikler ilk 3 gün e-postayla gitmez (özete de girmez); 3. gün 08:00'den sonra gider", async () => {
    const ctx = await makeAlertingHousehold(db);
    // Hane dün kuruldu (TR saatiyle 8 Aralık)
    await db.update(schema.household).set({ createdAt: new Date(NOW.getTime() - DAY) }).where(eq(schema.household.id, ctx.householdId));
    await evaluateHousehold(db, ctx.householdId, { now: NOW });
    const alerts = await db.select().from(schema.alert).where(eq(schema.alert.householdId, ctx.householdId));
    const critical = new Set(alerts.filter((a) => a.rule === "MISSING_CRITICAL").map((a) => a.id));
    expect(critical.size).toBeGreaterThan(0);
    for (const a of alerts.filter((x) => critical.has(x.id))) expect(a.sendAfter).toEqual(new Date("2026-12-11T05:00:00Z"));
    // Diğer anlık uyarılar (tarihi geçmiş pil) beklemez
    expect(alerts.find((a) => a.rule === "EXPIRED_SKT")!.sendAfter!.getTime()).toBeLessThanOrEqual(NOW.getTime());

    const first = await dispatchHousehold(db, ctx.householdId, NOW);
    expect(first).toMatchObject({ instantEmails: 1, digestEmails: 1 });
    const sentEarly = await deliveriesFor(db, ctx.userId);
    expect(sentEarly.some((d) => critical.has(d.alertId))).toBe(false);

    // 10 Aralık: hâlâ bekliyor
    await dispatchHousehold(db, ctx.householdId, new Date("2026-12-10T05:30:00Z"));
    expect((await deliveriesFor(db, ctx.userId)).some((d) => critical.has(d.alertId))).toBe(false);

    // 11 Aralık 08:00 TR sonrası: kritik eksikler tek e-postada
    mail.sent = [];
    await dispatchHousehold(db, ctx.householdId, new Date("2026-12-11T05:30:00Z"));
    expect(instantMails()).toHaveLength(1);
    const sent = (await deliveriesFor(db, ctx.userId)).filter((d) => critical.has(d.alertId) && d.channel === "instant");
    expect(sent.length).toBe(critical.size);
  });
});

describe("haftalık özet: tüketim planı (SPEC §5.21)", () => {
  it("yapılacak iş miktarla değil \"Yapılacak\" diye yazılır; \"Gördüm\" denmiş ürün yeniden hatırlatılmaz", async () => {
    const ctx = await makeAlertingHousehold(db);
    await db.update(schema.lot).set({ catalogItemId: await catalogId(db, "baklagil-konservesi"), dateType: "TETT", expiresOn: "2027-03-31", quantity: 6, unit: "kutu" }).where(eq(schema.lot.id, ctx.lotId));
    await evaluateHousehold(db, ctx.householdId, { now: NOW });
    await db.update(schema.alert).set({ state: "acknowledged" }).where(and(eq(schema.alert.householdId, ctx.householdId), eq(schema.alert.rule, "USE_SOON")));
    await db.insert(schema.alert).values({
      householdId: ctx.householdId,
      rule: "BELOW_TARGET",
      subjectType: "target",
      subjectId: `${ctx.planId}:is`,
      threshold: "80",
      severity: "low",
      channel: "digest",
      title: "Hedefin altında: Buluşma yerini yaz",
      payload: { planId: ctx.planId, planName: "Ev (14 gün)", name: "Buluşma yerini yaz", current: 0, target: 1, gap: 1, unit: "görev", message: "Karşılanma %0: 0 / 1 görev (Ev (14 gün))." },
    });
    await db.update(schema.alert).set({ state: "resolved" }).where(and(eq(schema.alert.householdId, ctx.householdId), eq(schema.alert.rule, "BELOW_TARGET"), ne(schema.alert.subjectId, `${ctx.planId}:is`)));
    await dispatchHousehold(db, ctx.householdId, NOW);
    const text = toPlainText(await render(mail.sent.find((m) => m.kind === "digest")!.react));
    expect(text).toMatch(/Buluşma yerini yaz\s+Yapılacak/);
    expect(text).not.toContain("görev");
    expect(text).not.toContain("6 kutu");
  });

  it("tüketmeye başlanacak ürün haftada bir özete girer, anlık e-posta üretmez; konu satırında sayısı yazar", async () => {
    const ctx = await makeAlertingHousehold(db);
    await db.delete(schema.lot).where(eq(schema.lot.id, ctx.lotId));
    await db.insert(schema.lot).values({
      householdId: ctx.householdId,
      catalogItemId: await catalogId(db, "baklagil-konservesi"),
      quantity: 6,
      unit: "kutu",
      dateType: "TETT",
      expiresOn: "2027-03-31",
      datePrecision: "month",
      createdBy: ctx.userId,
      updatedBy: ctx.userId,
    });
    await evaluateHousehold(db, ctx.householdId, { now: NOW });
    const digests = () => mail.sent.filter((m) => m.kind === "digest");
    expect(await dispatchHousehold(db, ctx.householdId, NOW)).toMatchObject({ digestEmails: 1 });
    expect(digests()).toHaveLength(1);
    expect(digests()[0].subject).toContain("1 ürünün zamanı geldi");
    const text = toPlainText(await render(digests()[0].react));
    expect(text).toContain("Şimdi bunları tüketin");
    expect(text).toMatch(/6 kutu\s+Son tarih Mar 2027/);
    // Tüketilecekler en üstte: hazırlık ve eksiklerden önce
    const order = ["Tarihi geçenler", "Şimdi bunları tüketin", "Hazırlık", "Hedefin altında"].map((t) => text.indexOf(t)).filter((i) => i >= 0);
    expect(order.length).toBeGreaterThanOrEqual(2);
    expect(order).toEqual([...order].sort((x, y) => x - y));
    expect(text.indexOf("Şimdi bunları tüketin")).toBe(order[0]);
    // Ham tarih ("2027-03-31") ve uzun çizgi yok
    expect(text.replace(/https?:\S+/g, "")).not.toMatch(/\d{4}-\d{2}-\d{2}|—/);
    expect(instantMails().every((m) => !m.subject.includes("tüketmeye"))).toBe(true);

    // Ertesi gün yinelenmez, bir sonraki özet gününde yeniden hatırlatılır
    expect(await dispatchHousehold(db, ctx.householdId, new Date(NOW.getTime() + DAY))).toMatchObject({ digestEmails: 0 });
    expect(await dispatchHousehold(db, ctx.householdId, new Date(NOW.getTime() + 5 * DAY))).toMatchObject({ digestEmails: 1 });
  });
});
