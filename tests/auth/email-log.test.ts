/**
 * Gönderim kaydı (email_log): Resend ile gerçek gönderimde giriş kodu kayda düz yazılmaz;
 * geliştirici posta kutusunda ise konu ve içerik olduğu gibi saklanır (/dev/posta ve e2e buna dayanır).
 */
import type { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { createElement } from "react";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/lib/db/client";
import { emailLog } from "@/lib/db/schema";
import { sendEmail } from "@/lib/email/send";
import { createTestDb } from "../settings/db";

type SendResult = { data: { id: string } | null; error: { message: string } | null };

const state = vi.hoisted(() => ({
  devMailbox: false,
  result: { data: { id: "re_test_1" }, error: null } as SendResult,
  sent: [] as Array<Record<string, unknown>>,
}));

vi.mock("resend", () => ({
  Resend: class {
    emails = {
      send: async (payload: Record<string, unknown>) => {
        state.sent.push(payload);
        return state.result;
      },
    };
  },
}));

vi.mock("@/lib/env", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/env")>();
  return { ...actual, isDevMailbox: () => state.devMailbox };
});

const CODE = "482913";
const otpMail = (to: string) => ({
  to,
  subject: `Kiler giriş kodunuz: ${CODE}`,
  logSubject: "Kiler giriş kodunuz",
  react: createElement("p", null, `Giriş kodunuz: ${CODE}`),
  kind: "otp",
});

let db: Db;
let client: PGlite;

beforeAll(async () => {
  ({ db, client } = await createTestDb());
});
afterAll(async () => {
  await client.close();
});
beforeEach(() => {
  state.devMailbox = false;
  state.result = { data: { id: "re_test_1" }, error: null };
  state.sent = [];
});

async function logFor(to: string) {
  return db.select().from(emailLog).where(eq(emailLog.to, to));
}

describe("email_log ve giriş kodu", () => {
  it("gerçek gönderimde e-postanın konusu kodu içerir ama kayda kodsuz konu yazılır", async () => {
    const to = "gonderim@example.com";
    const res = await sendEmail({ ...otpMail(to), db });

    expect(res).toEqual({ ok: true, id: "re_test_1" });
    expect(state.sent[0]?.subject).toBe(`Kiler giriş kodunuz: ${CODE}`);
    const rows = await logFor(to);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ subject: "Kiler giriş kodunuz", status: "sent", providerId: "re_test_1", html: null, text: null });
    expect(JSON.stringify(rows[0])).not.toContain(CODE);
  });

  it("gönderim başarısız olunca da kod kayda düşmez", async () => {
    const to = "hata@example.com";
    state.result = { data: null, error: { message: "The kiler.store domain is not verified." } };
    const res = await sendEmail({ ...otpMail(to), db });

    expect(res.ok).toBe(false);
    const [row] = await logFor(to);
    expect(row).toMatchObject({ subject: "Kiler giriş kodunuz", status: "failed", error: "The kiler.store domain is not verified." });
    expect(JSON.stringify(row)).not.toContain(CODE);
  });

  it("logSubject verilmeyen e-postalarda konu olduğu gibi yazılır", async () => {
    const to = "uyari@example.com";
    await sendEmail({ to, subject: "3 ürünün tarihi yaklaşıyor", react: createElement("p", null, "Uyarı"), kind: "alert", db });

    const [row] = await logFor(to);
    expect(row).toMatchObject({ subject: "3 ürünün tarihi yaklaşıyor", status: "sent" });
  });

  it("geliştirici posta kutusunda konu ve içerik kodla birlikte saklanır, Resend çağrılmaz", async () => {
    const to = "gelistirme@example.com";
    state.devMailbox = true;
    vi.spyOn(console, "log").mockImplementation(() => {});
    await sendEmail({ ...otpMail(to), db });

    expect(state.sent).toHaveLength(0);
    const [row] = await logFor(to);
    expect(row).toMatchObject({ subject: `Kiler giriş kodunuz: ${CODE}`, status: "dev" });
    expect(row.text).toContain(CODE);
  });
});
