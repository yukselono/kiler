/**
 * Ortam doğrulaması ve üretimde "kapalı başarısızlık": eksik adlar raporlanır (değerler değil), derlemede sessiz;
 * üretimde geliştirici posta kutusu yok, anahtarsız e-posta başarısız, HMAC anahtarsız çalışmaz. Reply-To.
 * Ayrıca havuz ayarları, sağlık denetimi ve hata günlüğü biçimi.
 */
import type { PGlite } from "@electric-sql/pglite";
import { createElement } from "react";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/lib/db/client";
import { buildPoolConfig, isPooledConnection } from "@/lib/db/client";
import * as schema from "@/lib/db/schema";
import { sendEmail } from "@/lib/email/send";
import { emailActionKey, env, isDevMailbox, isDevMailboxVisible, reportEnvProblems, validateEnv } from "@/lib/env";
import { formatRequestError, redactPath, safeErrorMessage } from "@/lib/observability";
import { checkHealth } from "@/lib/services/health";
import { hashToken } from "@/lib/services/notify";
import { createTestDb } from "../settings/db";
import { withEnv } from "./helpers";

const state = vi.hoisted(() => ({ sent: [] as Array<Record<string, unknown>> }));

vi.mock("resend", () => ({
  Resend: class {
    emails = {
      send: async (payload: Record<string, unknown>, options?: Record<string, unknown>) => {
        state.sent.push({ ...payload, options });
        return { data: { id: `re_${state.sent.length}` }, error: null };
      },
    };
  },
}));

const PROD_OK = {
  VERCEL_ENV: "production",
  DATABASE_URL: "postgres://u:p@ep-x.eu-central-1.aws.neon.tech/kiler",
  BETTER_AUTH_SECRET: "x".repeat(32),
  APP_URL: "https://kiler.example.com",
  BETTER_AUTH_URL: "https://kiler.example.com",
  EMAIL_ACTION_SECRET: "y".repeat(32),
  CRON_SECRET: "z".repeat(32),
  RESEND_API_KEY: "re_123",
  EMAIL_FROM: "Kiler <bildirim@kiler.example.com>",
};

let db: Db;
let client: PGlite;
let restore: () => void = () => {};

beforeAll(async () => {
  ({ db, client } = await createTestDb());
});
afterAll(async () => {
  await client.close();
});
beforeEach(() => {
  state.sent = [];
});
afterEach(() => {
  restore();
  restore = () => {};
  vi.restoreAllMocks();
});

describe("validateEnv", () => {
  it("üretimde eksiksiz ortam geçerli", () => {
    expect(validateEnv(PROD_OK)).toEqual({ production: true, missing: [], invalid: [] });
  });

  it("üretimde eksik ve hatalı değişkenlerin adları (değerleri değil)", () => {
    const r = validateEnv({
      VERCEL_ENV: "production",
      BETTER_AUTH_SECRET: "kisa-gizli-deger",
      APP_URL: "http://kiler.example.com",
      ADMIN_EMAIL: "adres-degil",
      RESEND_WEBHOOK_SECRET: "whsec_!!!",
      EMAIL_FROM: "",
    });
    expect(r.missing.sort()).toEqual(["CRON_SECRET", "DATABASE_URL", "EMAIL_ACTION_SECRET", "EMAIL_FROM", "RESEND_API_KEY"]);
    expect(r.invalid.sort()).toEqual(["ADMIN_EMAIL", "APP_URL", "BETTER_AUTH_SECRET", "RESEND_WEBHOOK_SECRET"]);
    expect(JSON.stringify(r)).not.toContain("kisa-gizli-deger");
  });

  it("uygulama adresi: APP_URL ya da BETTER_AUTH_URL yeter", () => {
    const rest: Record<string, string | undefined> = { ...PROD_OK, APP_URL: undefined, BETTER_AUTH_URL: undefined };
    expect(validateEnv(rest).missing).toEqual(["APP_URL"]);
    expect(validateEnv({ ...rest, BETTER_AUTH_URL: "https://k.example.com" }).missing).toEqual([]);
  });

  it("geliştirmede ve önizlemede zorunlu değişken yok; isteğe bağlılar yine biçimce denetlenir", () => {
    expect(validateEnv({})).toEqual({ production: false, missing: [], invalid: [] });
    expect(validateEnv({ VERCEL_ENV: "preview" }).production).toBe(false);
    expect(validateEnv({ EMAIL_REPLY_TO: "Destek <destek@example.com>" }).invalid).toEqual([]);
    expect(validateEnv({ EMAIL_REPLY_TO: "destek" }).invalid).toEqual(["EMAIL_REPLY_TO"]);
  });

  it("reportEnvProblems: tek satır, yalnızca adlar; next build sırasında hiçbir şey yapmaz", () => {
    const log = vi.fn();
    expect(reportEnvProblems({ VERCEL_ENV: "production", NEXT_PHASE: "phase-production-build" }, log)).toBeNull();
    expect(log).not.toHaveBeenCalled();

    reportEnvProblems({ ...PROD_OK, CRON_SECRET: "", BETTER_AUTH_SECRET: "gizli-ama-kisa" }, log);
    expect(log).toHaveBeenCalledTimes(1);
    const line = String(log.mock.calls[0][0]);
    expect(line).toContain("CRON_SECRET");
    expect(line).toContain("BETTER_AUTH_SECRET");
    expect(line).not.toContain("gizli-ama-kisa");

    const quiet = vi.fn();
    reportEnvProblems(PROD_OK, quiet);
    expect(quiet).not.toHaveBeenCalled();
  });
});

describe("üretimde kapalı başarısızlık", () => {
  it("geliştirici posta kutusu üretimde DEV_MAILBOX=1 olsa bile kapalı", () => {
    restore = withEnv({ VERCEL_ENV: "production", RESEND_API_KEY: undefined, DEV_MAILBOX: "1" });
    expect(isDevMailbox()).toBe(false);
    expect(isDevMailboxVisible()).toBe(false);
    restore();
    restore = withEnv({ VERCEL_ENV: undefined, RESEND_API_KEY: undefined, DEV_MAILBOX: undefined });
    expect(isDevMailbox()).toBe(true);
    expect(isDevMailboxVisible()).toBe(true);
  });

  it("üretimde RESEND_API_KEY yoksa e-posta başarısız; geliştirici posta kutusuna yazılmaz", async () => {
    restore = withEnv({ VERCEL_ENV: "production", RESEND_API_KEY: undefined });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const r = await sendEmail({ db, to: "uretim@example.com", subject: "Kod: 123456", logSubject: "Kod", kind: "otp", react: createElement("p", null, "123456") });
    expect(r.ok).toBe(false);
    expect(state.sent).toHaveLength(0);
    expect(log).not.toHaveBeenCalled();
    const rows = (await db.select().from(schema.emailLog)).filter((x) => x.to === "uretim@example.com");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "failed", subject: "Kod", html: null, text: null });
  });

  it("üretimde imza anahtarı yoksa belirteç özeti hesaplanmaz (düz SHA-256'ya düşülmez)", () => {
    restore = withEnv({ VERCEL_ENV: "production", EMAIL_ACTION_SECRET: undefined, BETTER_AUTH_SECRET: undefined });
    expect(() => emailActionKey()).toThrow("EMAIL_ACTION_SECRET");
    expect(() => hashToken("abc")).toThrow();
    restore();
    restore = withEnv({ VERCEL_ENV: "production", EMAIL_ACTION_SECRET: "a".repeat(32) });
    expect(hashToken("abc")).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken("abc")).not.toBe(hashToken("abd"));
  });

  it("EMAIL_ACTION_SECRET yoksa BETTER_AUTH_SECRET kullanılır (mevcut bağlantılar geçerli kalır)", () => {
    restore = withEnv({ EMAIL_ACTION_SECRET: undefined, BETTER_AUTH_SECRET: "b".repeat(32) });
    expect(env.emailActionSecret).toBe("b".repeat(32));
  });
});

describe("Reply-To ve Idempotency-Key", () => {
  it("EMAIL_REPLY_TO tanımlıysa her e-postaya eklenir", async () => {
    restore = withEnv({ RESEND_API_KEY: "re_x", EMAIL_REPLY_TO: "destek@example.com", VERCEL_ENV: undefined });
    await sendEmail({ db, to: "a@example.com", subject: "s", kind: "alert", react: createElement("p", null, "x"), idempotencyKey: "kiler/alert/h/u/slot" });
    expect(state.sent[0]).toMatchObject({ replyTo: "destek@example.com", options: { idempotencyKey: "kiler/alert/h/u/slot" } });
  });

  it("tanımsızsa Reply-To yok", async () => {
    restore = withEnv({ RESEND_API_KEY: "re_x", EMAIL_REPLY_TO: undefined, VERCEL_ENV: undefined });
    await sendEmail({ db, to: "b@example.com", subject: "s", kind: "alert", react: createElement("p", null, "x") });
    expect(state.sent[0]).not.toHaveProperty("replyTo");
  });
});

describe("veritabanı havuzu", () => {
  it("bağlantı/boşta zaman aşımları; statement_timeout yalnızca havuzsuz (doğrudan) bağlantıda", () => {
    const direct = buildPoolConfig("postgres://u:p@ep-x.eu-central-1.aws.neon.tech/kiler", {});
    expect(direct).toMatchObject({ connectionTimeoutMillis: 10_000, idleTimeoutMillis: 10_000, statement_timeout: 30_000, max: 10 });
    const pooled = buildPoolConfig("postgres://u:p@ep-x-pooler.eu-central-1.aws.neon.tech/kiler", {});
    expect(pooled.statement_timeout).toBeUndefined();
    expect(pooled.connectionTimeoutMillis).toBe(10_000);
    expect(isPooledConnection("postgres://u:p@db.local:6432/kiler?pgbouncer=true")).toBe(true);
    expect(buildPoolConfig("postgres://u:p@localhost/kiler", { DATABASE_STATEMENT_TIMEOUT_MS: "0" }).statement_timeout).toBeUndefined();
    expect(buildPoolConfig("postgres://u:p@localhost/kiler", { DATABASE_STATEMENT_TIMEOUT_MS: "5000" }).statement_timeout).toBe(5000);
  });
});

describe("sağlık denetimi", () => {
  it("veritabanı yanıt verirse up", async () => {
    const r = await checkHealth(() => db);
    expect(r).toMatchObject({ ok: true, db: "up" });
    expect(typeof r.ms).toBe("number");
  });

  it("hata ya da zaman aşımı → down; ayrıntı döndürülmez", async () => {
    const failing = { execute: () => Promise.reject(new Error("password authentication failed for user kiler")) } as unknown as Db;
    expect(await checkHealth(() => failing)).toEqual({ ok: false, db: "down", ms: expect.any(Number) });
    const hanging = { execute: () => new Promise(() => {}) } as unknown as Db;
    const r = await checkHealth(() => hanging, 50);
    expect(r).toMatchObject({ ok: false, db: "down" });
    expect(r.ms).toBeLessThan(1_000);
    const throwing = () => {
      throw new Error("DATABASE_URL tanımlı değil");
    };
    expect((await checkHealth(throwing)).db).toBe("down");
  });
});

describe("onRequestError günlüğü", () => {
  it("tek satır JSON; sorgu dizgisi ve belirteçler yazılmaz", () => {
    const err = Object.assign(new Error("boom"), { digest: "123" });
    const line = formatRequestError(
      err,
      { path: "/api/email-action/AbCdEfGhIjKlMnOpQrStUvWx?e=kisi@example.com", method: "POST", headers: { cookie: "gizli" } },
      { routerKind: "App Router", routePath: "/api/email-action/[token]", routeType: "route", renderSource: "server-rendering", revalidateReason: undefined },
    );
    const parsed = JSON.parse(line);
    expect(parsed).toMatchObject({ event: "request_error", route: "/api/email-action/[token]", path: "/api/email-action/:belirtec", method: "POST", digest: "123", name: "Error", message: "Error: boom", renderSource: "server-rendering" });
    expect(line).not.toContain("kisi@example.com");
    expect(line).not.toContain("gizli");
    expect(redactPath("/envanter?q=x#y")).toBe("/envanter");
  });

  it("hata metni: sorgu parametreleri ve e-posta adresleri yazılmaz", () => {
    const pgError = Object.assign(new Error('duplicate key value violates unique constraint "user_email_unique"'), { code: "23505" });
    const queryError = Object.assign(new Error('Failed query: insert into "user" values ($1)\nparams: kisi@example.com'), {
      name: "DrizzleQueryError",
      query: 'insert into "user" values ($1)',
      params: ["kisi@example.com"],
      cause: pgError,
    });
    const msg = safeErrorMessage(queryError);
    expect(msg).toBe('Error 23505: duplicate key value violates unique constraint "user_email_unique"');
    expect(safeErrorMessage(new Error("Invalid `to`: Ali <ali.veli@ornek.com.tr>"))).toBe("Error: Invalid `to`: Ali <<e-posta>>");
    expect(safeErrorMessage("x".repeat(500), 10)).toHaveLength(10);
  });
});
