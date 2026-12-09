/**
 * Web Push dağıtımı (dispatchHousehold + lib/services/push): sahte fetch ile. Anlık uyarı e-postaya ek olarak abone
 * cihazlara gider; aynı kurallar (sessiz saat, tekrar gönderim) uygulanır; 404/410 aboneliği siler, diğer hatalar
 * sayacı artırır ve gönderim kaydını geri alır.
 */
import { createDecipheriv, createECDH, createHmac, randomBytes } from "node:crypto";
import type { PGlite } from "@electric-sql/pglite";
import { and, eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/lib/db/client";
import * as schema from "@/lib/db/schema";
import type { SendEmailInput, SendEmailResult } from "@/lib/email/send";
import { b64urlEncode, generateVapidKeys } from "@/lib/push/crypto";
import { encodePushMessage, isAllowedPushEndpoint, MAX_PAYLOAD_BYTES, type PushConfig } from "@/lib/push/send";
import { evaluateHousehold } from "@/lib/services/alerts";
import { dispatchHousehold } from "@/lib/services/notify";
import {
  alertPushMessage,
  MAX_SUBSCRIPTIONS_PER_USER,
  pushSubscriptionsForExport,
  removePushSubscription,
  savePushSubscription,
  userAgentLabel,
} from "@/lib/services/push";
import { createImportTestDb } from "../import/db";
import { addMember, makeUser } from "../settings/db";
import { HOUR, makeAlertingHousehold, NOW } from "../cron/helpers";

const mail = vi.hoisted(() => ({ sent: [] as SendEmailInput[] }));
vi.mock("@/lib/email/send", () => ({
  sendEmail: async (input: SendEmailInput): Promise<SendEmailResult> => {
    mail.sent.push(input);
    return { ok: true, id: `re_${mail.sent.length}` };
  },
}));

let db: Db;
let client: PGlite;
const config: PushConfig = { keys: generateVapidKeys(), subject: "mailto:yonetici@example.com" };

beforeAll(async () => {
  ({ db, client } = await createImportTestDb());
});
afterAll(async () => {
  await client.close();
});
beforeEach(() => {
  mail.sent = [];
});
afterEach(() => {
  vi.restoreAllMocks();
});

/** Tarayıcı tarafı: anahtar çifti + auth sırrı; gelen gövdeyi çözer. */
function makeDevice(n = 1) {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const auth = randomBytes(16);
  return {
    endpoint: `https://fcm.googleapis.com/fcm/send/cihaz-${n}-${randomBytes(4).toString("hex")}`,
    keys: { p256dh: b64urlEncode(ecdh.getPublicKey()), auth: b64urlEncode(auth) },
    decrypt(body: Uint8Array) {
      const buf = Buffer.from(body);
      const salt = buf.subarray(0, 16);
      const asPublic = buf.subarray(21, 86);
      const ct = buf.subarray(86);
      const h = (k: Buffer, d: Buffer) => createHmac("sha256", k).update(d).digest();
      const secret = ecdh.computeSecret(asPublic);
      const ikm = h(h(auth, secret), Buffer.concat([Buffer.from("WebPush: info\0"), ecdh.getPublicKey(), asPublic, Buffer.from([1])]));
      const prk = h(salt, ikm);
      const d = createDecipheriv("aes-128-gcm", h(prk, Buffer.from("Content-Encoding: aes128gcm\0\x01")).subarray(0, 16), h(prk, Buffer.from("Content-Encoding: nonce\0\x01")).subarray(0, 12));
      d.setAuthTag(ct.subarray(ct.length - 16));
      const out = Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]);
      return JSON.parse(out.subarray(0, out.lastIndexOf(2)).toString()) as Record<string, string>;
    },
  };
}

type Call = { url: string; init: RequestInit };
function fakeFetch(status: number | ((url: string) => number)) {
  const calls: Call[] = [];
  const fn = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    calls.push({ url: u, init: init ?? {} });
    return new Response(null, { status: typeof status === "function" ? status(u) : status });
  });
  return { fetchImpl: fn as unknown as typeof fetch, calls };
}

async function setup() {
  const ctx = await makeAlertingHousehold(db);
  await evaluateHousehold(db, ctx.householdId, { now: NOW });
  const device = makeDevice();
  await savePushSubscription(db, ctx.userId, null, device, "Chrome · Android");
  return { ...ctx, device };
}

const pushDeliveries = (userId: string) =>
  db
    .select()
    .from(schema.alertDelivery)
    .where(and(eq(schema.alertDelivery.userId, userId), eq(schema.alertDelivery.channel, "push")));

describe("dispatchHousehold: Web Push", () => {
  it("anlık uyarıyı şifreli, VAPID imzalı, TTL ve aciliyetle cihaza gönderir; e-posta da gider", async () => {
    const ctx = await setup();
    const f = fakeFetch(201);
    const r = await dispatchHousehold(db, ctx.householdId, NOW, { pushConfig: config, fetchImpl: f.fetchImpl });
    expect(r).toMatchObject({ pushes: 1, failedPushes: 0, instantEmails: 1 });
    expect(f.calls).toHaveLength(1);
    const { url, init } = f.calls[0];
    expect(url).toBe(ctx.device.endpoint);
    const headers = init.headers as Record<string, string>;
    expect(headers["Content-Encoding"]).toBe("aes128gcm");
    expect(headers.TTL).toBe("86400");
    expect(headers.Urgency).toBe("high");
    expect(headers.Authorization).toMatch(/^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=/);
    expect(headers.Topic).toMatch(/^uyari-[0-9a-f]{8}$/);
    const msg = ctx.device.decrypt(init.body as Uint8Array);
    // Kritik eksikler + tarihi geçen pil: tek bildirim
    expect(msg.title).toMatch(/^Evimiz: \d+ yeni uyarı$/);
    expect(msg.body).toContain("SKT geçti");
    expect(msg.body).toContain("Kritik eksikler");
    expect(msg.tag).toBe(`kiler-uyari-${ctx.householdId}`);
    expect(msg.url).toBe("/uyarilar");

    const delivered = await pushDeliveries(ctx.userId);
    expect(delivered.length).toBeGreaterThan(1);
    const [sub] = await db.select().from(schema.pushSubscription).where(eq(schema.pushSubscription.userId, ctx.userId));
    expect(sub.lastSuccessAt).not.toBeNull();
    expect(sub.failureCount).toBe(0);

    // Sonraki dilim: aynı uyarı yeniden gönderilmez.
    const again = await dispatchHousehold(db, ctx.householdId, new Date(NOW.getTime() + 6 * HOUR), { pushConfig: config, fetchImpl: f.fetchImpl });
    expect(again.pushes).toBe(0);
    expect(f.calls).toHaveLength(1);
  });

  it("410: abonelik silinir, kayıt korunur (yeniden denenmez)", async () => {
    const ctx = await setup();
    const f = fakeFetch(410);
    const r = await dispatchHousehold(db, ctx.householdId, NOW, { pushConfig: config, fetchImpl: f.fetchImpl });
    expect(r).toMatchObject({ pushes: 0, failedPushes: 0 });
    expect(await db.select().from(schema.pushSubscription).where(eq(schema.pushSubscription.userId, ctx.userId))).toHaveLength(0);
    expect((await pushDeliveries(ctx.userId)).length).toBeGreaterThan(0);
  });

  it("500: hata sayacı artar, kayıt geri alınır ve sonraki dilimde yeniden denenir", async () => {
    const ctx = await setup();
    const failing = fakeFetch(500);
    const r = await dispatchHousehold(db, ctx.householdId, NOW, { pushConfig: config, fetchImpl: failing.fetchImpl });
    expect(r).toMatchObject({ pushes: 0, failedPushes: 1, instantEmails: 1 });
    const [sub] = await db.select().from(schema.pushSubscription).where(eq(schema.pushSubscription.userId, ctx.userId));
    expect(sub.failureCount).toBe(1);
    expect(await pushDeliveries(ctx.userId)).toHaveLength(0);

    const ok = fakeFetch(201);
    const retry = await dispatchHousehold(db, ctx.householdId, new Date(NOW.getTime() + 6 * HOUR), { pushConfig: config, fetchImpl: ok.fetchImpl });
    expect(retry.pushes).toBe(1);
    expect(ok.calls).toHaveLength(1);
    // E-posta zaten gitmişti; yeniden gönderilmez.
    expect(mail.sent.filter((m) => m.kind === "alert")).toHaveLength(1);
  });

  it("ağ hatası (zaman aşımı) da geçici hata sayılır", async () => {
    const ctx = await setup();
    const fetchImpl = vi.fn(async () => {
      throw Object.assign(new Error("zaman aşımı"), { name: "TimeoutError" });
    }) as unknown as typeof fetch;
    const r = await dispatchHousehold(db, ctx.householdId, NOW, { pushConfig: config, fetchImpl });
    expect(r.failedPushes).toBe(1);
  });

  it("sessiz saatte gönderilmez (e-postayla aynı kural)", async () => {
    const ctx = await setup();
    const f = fakeFetch(201);
    const night = new Date("2026-12-09T20:30:00Z"); // 23:30 Türkiye
    const r = await dispatchHousehold(db, ctx.householdId, night, { pushConfig: config, fetchImpl: f.fetchImpl });
    expect(r.pushes).toBe(0);
    expect(f.calls).toHaveLength(0);
  });

  it("üyenin push ayarı kapalıysa gönderilmez; e-postadan çıkmış üyeye yine gönderilir", async () => {
    const ctx = await setup();
    await db
      .update(schema.membership)
      .set({ notify: { push: false } })
      .where(eq(schema.membership.userId, ctx.userId));
    const f = fakeFetch(201);
    expect((await dispatchHousehold(db, ctx.householdId, NOW, { pushConfig: config, fetchImpl: f.fetchImpl })).pushes).toBe(0);
    expect(f.calls).toHaveLength(0);

    const other = await makeUser(db);
    await addMember(db, ctx.householdId, other.id, "viewer");
    await db
      .update(schema.membership)
      .set({ notify: { unsubscribed: true } })
      .where(and(eq(schema.membership.userId, other.id), eq(schema.membership.householdId, ctx.householdId)));
    await savePushSubscription(db, other.id, null, makeDevice(2), null);
    mail.sent = [];
    const r = await dispatchHousehold(db, ctx.householdId, new Date(NOW.getTime() + 6 * HOUR), { pushConfig: config, fetchImpl: f.fetchImpl });
    expect(r.pushes).toBe(1);
    expect(mail.sent.filter((m) => m.to === `${other.id}@example.com`)).toHaveLength(0);
  });

  it("push anahtarları yoksa abonelik okunmaz, istek atılmaz", async () => {
    const ctx = await setup();
    const f = fakeFetch(201);
    const r = await dispatchHousehold(db, ctx.householdId, NOW, { pushConfig: null, fetchImpl: f.fetchImpl });
    expect(r.pushes).toBe(0);
    expect(f.calls).toHaveLength(0);
    expect(r.instantEmails).toBe(1);
  });

  it("başka hanenin aboneliğine gönderilmez", async () => {
    const ctx = await setup();
    await db.delete(schema.pushSubscription).where(eq(schema.pushSubscription.userId, ctx.userId));
    const [otherHh] = await db.insert(schema.household).values({ name: "Yazlık" }).returning();
    await savePushSubscription(db, ctx.userId, otherHh.id, makeDevice(3), null);
    const f = fakeFetch(201);
    await dispatchHousehold(db, ctx.householdId, NOW, { pushConfig: config, fetchImpl: f.fetchImpl });
    expect(f.calls).toHaveLength(0);
  });
});

describe("abonelikler", () => {
  it("aynı uç nokta yeniden kaydedilince güncellenir (başka hesaba geçer); kendi aboneliği silinir", async () => {
    const a = await makeUser(db);
    const b = await makeUser(db);
    const device = makeDevice(4);
    await savePushSubscription(db, a.id, null, device, null);
    await savePushSubscription(db, b.id, null, device, "Firefox · Linux");
    const rows = await db.select().from(schema.pushSubscription).where(eq(schema.pushSubscription.endpoint, device.endpoint));
    expect(rows).toHaveLength(1);
    expect(rows[0].userId).toBe(b.id);
    expect(await removePushSubscription(db, a.id, device.endpoint)).toBe(false);
    expect(await removePushSubscription(db, b.id, device.endpoint)).toBe(true);
  });

  it(`kullanıcı başına en fazla ${MAX_SUBSCRIPTIONS_PER_USER} cihaz; bilinmeyen push hizmeti ve bozuk anahtar reddedilir`, async () => {
    const u = await makeUser(db);
    for (let i = 0; i < MAX_SUBSCRIPTIONS_PER_USER + 2; i++) await savePushSubscription(db, u.id, null, makeDevice(100 + i), null);
    expect(await db.select().from(schema.pushSubscription).where(eq(schema.pushSubscription.userId, u.id))).toHaveLength(MAX_SUBSCRIPTIONS_PER_USER);
    await expect(savePushSubscription(db, u.id, null, { ...makeDevice(), endpoint: "https://evil.example.com/push" }, null)).rejects.toThrow();
    await expect(savePushSubscription(db, u.id, null, { ...makeDevice(), keys: { p256dh: "AAAA", auth: "BBBB" } }, null)).rejects.toThrow();
  });

  it("kişisel veri dışa aktarımı: cihaz etiketi ve hizmet; uç nokta ve anahtarlar yok", async () => {
    const u = await makeUser(db);
    const device = makeDevice(7);
    await savePushSubscription(db, u.id, null, device, "Firefox · Android");
    const out = await pushSubscriptionsForExport(db, u.id);
    expect(out).toEqual([{ device: "Firefox · Android", pushService: "fcm.googleapis.com", createdAt: expect.any(String), lastSuccessAt: null, failureCount: 0 }]);
    expect(JSON.stringify(out)).not.toContain(device.keys.auth);
    expect(JSON.stringify(out)).not.toContain(device.endpoint);
  });

  it("izin verilen uç noktalar", () => {
    expect(isAllowedPushEndpoint("https://fcm.googleapis.com/fcm/send/x")).toBe(true);
    expect(isAllowedPushEndpoint("https://web.push.apple.com/QG")).toBe(true);
    expect(isAllowedPushEndpoint("https://updates.push.services.mozilla.com/wpush/v2/x")).toBe(true);
    expect(isAllowedPushEndpoint("https://wns2-db5p.notify.windows.com/w/?token=x")).toBe(true);
    expect(isAllowedPushEndpoint("http://fcm.googleapis.com/fcm/send/x")).toBe(false);
    expect(isAllowedPushEndpoint("https://fcm.googleapis.com.evil.com/x")).toBe(false);
    expect(isAllowedPushEndpoint("https://169.254.169.254/latest")).toBe(false);
    expect(isAllowedPushEndpoint("https://user:pw@fcm.googleapis.com/x")).toBe(false);
  });

  it("cihaz etiketi tam User-Agent yerine kısa ad", () => {
    expect(userAgentLabel("Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36")).toBe("Chrome · Android");
    expect(userAgentLabel("Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1")).toBe("Safari · iOS");
    expect(userAgentLabel(null)).toBeNull();
  });
});

describe("bildirim yükü", () => {
  it("sınırı aşan yük kısaltılır; yalnızca uygulama içi yol", () => {
    const json = encodePushMessage({ title: "Başlık ".repeat(100), body: "Çok uzun gövde ".repeat(1000), tag: "t", url: "https://kotu.example.com" });
    expect(Buffer.byteLength(json)).toBeLessThanOrEqual(MAX_PAYLOAD_BYTES);
    const parsed = JSON.parse(json);
    expect(parsed.url).toBe("/");
    expect(parsed.body.endsWith("…")).toBe(true);
  });

  it("birden çok uyarı tek bildirimde; kritik eksikler tek satır", () => {
    const base = { householdId: "h", subjectType: "lot", subjectId: "x", threshold: "", severity: "critical", channel: "instant", state: "open" } as const;
    const row = (rule: string, title: string, payload: Record<string, unknown> = {}) => ({ ...base, id: title, rule, title, payload }) as unknown as schema.AlertRow;
    const msg = alertPushMessage(
      [row("EXPIRED_SKT", "Pil: SKT geçti"), row("MISSING_CRITICAL", "Su eksik", { name: "İçme suyu" }), row("MISSING_CRITICAL", "Konserve eksik", { name: "Konserve" })],
      "Evimiz",
      "h1",
    );
    expect(msg.title).toBe("Evimiz: 2 yeni uyarı");
    expect(msg.body).toContain("Kritik eksikler (2): İçme suyu, Konserve");
    expect(msg.body).toContain("• Pil: SKT geçti");
    expect(msg.tag).toBe("kiler-uyari-h1");
    const single = alertPushMessage([row("EXPIRED_SKT", "Pil: SKT geçti", { message: "Yenisiyle değiştirin." })], "Evimiz", "h1");
    expect(single).toMatchObject({ title: "Pil: SKT geçti", body: "Yenisiyle değiştirin.\nEvimiz", url: "/uyarilar" });
  });
});
