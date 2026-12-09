/**
 * Resend webhook'u: Svix imzası (node:crypto), kalıcı geri dönme/şikâyette adres engelleme, email_log durumu ve
 * sendEmail'in engellenen adrese göndermemesi. Rota: 401 hatalı imza, 200 bilinmeyen olay.
 */
import { randomUUID } from "node:crypto";
import type { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { createElement } from "react";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/lib/db/client";
import * as schema from "@/lib/db/schema";
import { sendEmail } from "@/lib/email/send";
import { signSvix, verifySvixSignature } from "@/lib/email/webhook";
import { createTestDb } from "../settings/db";
import { withEnv } from "./helpers";

const state = vi.hoisted(() => ({ db: null as unknown, sent: [] as Array<Record<string, unknown>> }));

vi.mock("@/lib/db/client", () => ({
  db: new Proxy(
    {},
    {
      get(_t, prop) {
        const real = state.db as Record<string | symbol, unknown>;
        const v = real[prop];
        return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(real) : v;
      },
    },
  ),
}));

vi.mock("resend", () => ({
  Resend: class {
    emails = {
      send: async (payload: Record<string, unknown>) => {
        state.sent.push(payload);
        return { data: { id: `re_${state.sent.length}` }, error: null };
      },
    };
  },
}));

const SECRET = `whsec_${Buffer.from("kiler-test-webhook-anahtari-32byte!").toString("base64")}`;
const nowSec = () => String(Math.floor(Date.now() / 1000));

let db: Db;
let client: PGlite;
let restore: () => void = () => {};
let POST: (req: Request) => Promise<Response>;

beforeAll(async () => {
  ({ db, client } = await createTestDb());
  state.db = db;
  ({ POST } = await import("@/app/api/webhooks/resend/route"));
});
afterAll(async () => {
  await client.close();
});
beforeEach(() => {
  state.sent = [];
  restore = withEnv({ RESEND_WEBHOOK_SECRET: SECRET, RESEND_API_KEY: "re_test_anahtar", EMAIL_REPLY_TO: undefined });
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  restore();
  vi.restoreAllMocks();
});

function signedRequest(event: unknown, over: { secret?: string; timestamp?: string; id?: string; signature?: string } = {}) {
  const body = JSON.stringify(event);
  const id = over.id ?? `msg_${randomUUID()}`;
  const timestamp = over.timestamp ?? nowSec();
  const sig = over.signature ?? `v1,${signSvix(over.secret ?? SECRET, id, timestamp, body)}`;
  return new Request("http://localhost/api/webhooks/resend", {
    method: "POST",
    headers: { "content-type": "application/json", "svix-id": id, "svix-timestamp": timestamp, "svix-signature": sig },
    body,
  });
}

const bounced = (to: string, emailId: string, type = "Permanent") => ({
  type: "email.bounced",
  created_at: new Date().toISOString(),
  data: { email_id: emailId, to: [to], from: "Kiler <bildirim@example.com>", subject: "x", bounce: { type, subType: "General", message: "mailbox unavailable" } },
});

describe("verifySvixSignature", () => {
  const body = '{"type":"email.sent"}';
  const ts = "1765000000";
  const at = Number(ts) * 1000;

  it("doğru imza; birden çok imzadan biri eşleşirse de geçerli", () => {
    const sig = signSvix(SECRET, "msg_1", ts, body);
    expect(verifySvixSignature(SECRET, { id: "msg_1", timestamp: ts, signature: `v1,${sig}` }, body, at)).toBe(true);
    expect(verifySvixSignature(SECRET, { id: "msg_1", timestamp: ts, signature: `v1,eski== v1,${sig}` }, body, at)).toBe(true);
  });

  it("gövde, kimlik, anahtar ya da sürüm farklıysa geçersiz", () => {
    const sig = signSvix(SECRET, "msg_1", ts, body);
    expect(verifySvixSignature(SECRET, { id: "msg_1", timestamp: ts, signature: `v1,${sig}` }, `${body} `, at)).toBe(false);
    expect(verifySvixSignature(SECRET, { id: "msg_2", timestamp: ts, signature: `v1,${sig}` }, body, at)).toBe(false);
    const other = `whsec_${Buffer.from("baska-anahtar").toString("base64")}`;
    expect(verifySvixSignature(other, { id: "msg_1", timestamp: ts, signature: `v1,${sig}` }, body, at)).toBe(false);
    expect(verifySvixSignature(SECRET, { id: "msg_1", timestamp: ts, signature: `v2,${sig}` }, body, at)).toBe(false);
    expect(verifySvixSignature(SECRET, { id: "msg_1", timestamp: ts, signature: null }, body, at)).toBe(false);
    expect(verifySvixSignature("", { id: "msg_1", timestamp: ts, signature: `v1,${sig}` }, body, at)).toBe(false);
  });

  it("zaman damgası ±5 dakika dışında geçersiz", () => {
    const sig = signSvix(SECRET, "msg_1", ts, body);
    const h = { id: "msg_1", timestamp: ts, signature: `v1,${sig}` };
    expect(verifySvixSignature(SECRET, h, body, at + 299_000)).toBe(true);
    expect(verifySvixSignature(SECRET, h, body, at + 301_000)).toBe(false);
    expect(verifySvixSignature(SECRET, h, body, at - 301_000)).toBe(false);
  });
});

describe("POST /api/webhooks/resend", () => {
  it("hatalı imza → 401; anahtar tanımsız → 401 (ayrıntı yok)", async () => {
    const bad = await POST(signedRequest({ type: "email.sent", data: {} }, { secret: `whsec_${Buffer.from("yanlis").toString("base64")}` }));
    expect(bad.status).toBe(401);
    const old = await POST(signedRequest({ type: "email.sent", data: {} }, { timestamp: String(Math.floor(Date.now() / 1000) - 600) }));
    expect(old.status).toBe(401);
    restore();
    restore = withEnv({ RESEND_WEBHOOK_SECRET: undefined });
    const unset = await POST(signedRequest({ type: "email.sent", data: {} }));
    expect(unset.status).toBe(401);
    expect(await unset.json()).toEqual({ error: "Yetkisiz." });
  });

  it("bilinmeyen olay türü → 200, hiçbir şey değişmez", async () => {
    const res = await POST(signedRequest({ type: "email.opened", data: { email_id: "re_x", to: ["x@example.com"] } }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, handled: false });
    expect(await db.select().from(schema.emailSuppression)).toHaveLength(0);
  });

  it("kalıcı geri dönme: adres engellenir, kayıt 'bounced' olur; sonraki e-postalar gönderilmez", async () => {
    const to = "Geri.Donen@Example.com";
    const sent = await sendEmail({ db, to, subject: "Uyarı", kind: "alert", react: createElement("p", null, "x") });
    expect(sent.ok).toBe(true);
    expect(state.sent).toHaveLength(1);

    const res = await POST(signedRequest(bounced(to, sent.id!)));
    expect(res.status).toBe(200);
    const [sup] = await db.select().from(schema.emailSuppression).where(eq(schema.emailSuppression.email, "geri.donen@example.com"));
    expect(sup).toMatchObject({ reason: "bounce", detail: "Permanent/General", providerId: sent.id });
    const [log] = await db.select().from(schema.emailLog).where(eq(schema.emailLog.providerId, sent.id!));
    expect(log.status).toBe("bounced");

    // Webhook yeniden denenebilir (idempotent).
    expect((await POST(signedRequest(bounced(to, sent.id!)))).status).toBe(200);

    // Engellenen adrese hiçbir tür gönderilmez (giriş kodu dahil); kayda "suppressed" yazılır.
    for (const kind of ["alert", "otp"]) {
      const r = await sendEmail({ db, to: "geri.donen@example.com", subject: "Tekrar", kind, react: createElement("p", null, "y") });
      expect(r).toMatchObject({ ok: false, suppressed: true });
    }
    expect(state.sent).toHaveLength(1);
    const logs = await db.select().from(schema.emailLog).where(eq(schema.emailLog.to, "geri.donen@example.com"));
    expect(logs.map((l) => l.status).sort()).toEqual(["suppressed", "suppressed"]);
  });

  it("geçici geri dönme adresi engellemez", async () => {
    const res = await POST(signedRequest(bounced("gecici@example.com", "re_t", "Transient")));
    expect(res.status).toBe(200);
    expect(await db.select().from(schema.emailSuppression).where(eq(schema.emailSuppression.email, "gecici@example.com"))).toHaveLength(0);
  });

  it("şikâyet: bildirimler engellenir, kullanıcının istediği giriş kodu yine gider; geri dönme şikâyetten güçlüdür", async () => {
    const to = "sikayet@example.com";
    const complained = { type: "email.complained", data: { email_id: "re_c", to: [to] } };
    expect((await POST(signedRequest(complained))).status).toBe(200);

    const alertMail = await sendEmail({ db, to, subject: "Uyarı", kind: "digest", react: createElement("p", null, "x") });
    expect(alertMail).toMatchObject({ ok: false, suppressed: true });
    const otp = await sendEmail({ db, to, subject: "Kod", logSubject: "Kod", kind: "otp", react: createElement("p", null, "1") });
    expect(otp.ok).toBe(true);
    expect(state.sent.map((p) => p.to)).toEqual([to]);

    await POST(signedRequest(bounced(to, "re_b")));
    await POST(signedRequest(complained));
    const [sup] = await db.select().from(schema.emailSuppression).where(eq(schema.emailSuppression.email, to));
    expect(sup.reason).toBe("bounce");
  });

  it("günlüğe e-posta adresi yazılmaz", async () => {
    await POST(signedRequest(bounced("gizli.kisi@example.com", "re_g")));
    const out = [...vi.mocked(console.log).mock.calls, ...vi.mocked(console.error).mock.calls].flat().join("\n");
    expect(out).toContain("email.bounced");
    expect(out).not.toContain("gizli.kisi");
  });
});
