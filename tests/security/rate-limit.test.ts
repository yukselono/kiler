/** Uygulama istek sınırı (app_rate_limit): sabit pencere, atomik sayaç; barkod araması kuralları. PGlite ile. */
import type { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db/client";
import { appRateLimit } from "@/lib/db/schema";
import { BARCODE_RATE_RULES, consumeBarcodeLimit, consumeRateLimit } from "@/lib/security/rate-limit";
import { createTestDb } from "../settings/db";

const T0 = new Date("2026-06-01T12:00:00Z");
const after = (ms: number) => new Date(T0.getTime() + ms);

let db: Db;
let client: PGlite;

beforeAll(async () => {
  ({ db, client } = await createTestDb());
});
afterAll(async () => {
  await client.close();
});

describe("consumeRateLimit", () => {
  it("pencere içinde en fazla `max` istek; pencere bitince sıfırlanır", async () => {
    const rule = { windowMs: 60_000, max: 3 };
    const results = [];
    for (let i = 0; i < 4; i++) results.push(await consumeRateLimit(db, "test:a", rule, after(i * 1000)));
    expect(results.map((r) => [r.allowed, r.count])).toEqual([
      [true, 1],
      [true, 2],
      [true, 3],
      [false, 4],
    ]);
    expect(results[3].resetAt).toEqual(after(60_000));
    // Reddedilen istek pencereyi uzatmaz
    expect((await consumeRateLimit(db, "test:a", rule, after(59_999))).allowed).toBe(false);
    const fresh = await consumeRateLimit(db, "test:a", rule, after(60_000));
    expect(fresh).toEqual({ allowed: true, count: 1, resetAt: after(120_000) });
    // Anahtar başına tek satır
    expect(await db.select().from(appRateLimit).where(eq(appRateLimit.key, "test:a"))).toHaveLength(1);
  });

  it("anahtarlar birbirinden bağımsızdır", async () => {
    const rule = { windowMs: 60_000, max: 1 };
    expect((await consumeRateLimit(db, "test:b", rule, T0)).allowed).toBe(true);
    expect((await consumeRateLimit(db, "test:c", rule, T0)).allowed).toBe(true);
    expect((await consumeRateLimit(db, "test:b", rule, T0)).allowed).toBe(false);
  });

  it("eşzamanlı isteklerde sayaç kaybolmaz", async () => {
    const rule = { windowMs: 60_000, max: 5 };
    const results = await Promise.all(Array.from({ length: 10 }, () => consumeRateLimit(db, "test:paralel", rule, T0)));
    expect(results.filter((r) => r.allowed)).toHaveLength(5);
    expect(results.map((r) => r.count).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });
});

describe("barkod araması sınırı", () => {
  it(`kullanıcı başına dakikada ${BARCODE_RATE_RULES.minute.max}, günde ${BARCODE_RATE_RULES.day.max}`, async () => {
    const user = "u_barkod";
    for (let i = 0; i < BARCODE_RATE_RULES.minute.max; i++) {
      expect((await consumeBarcodeLimit(db, user, after(i * 100))).allowed).toBe(true);
    }
    const blocked = await consumeBarcodeLimit(db, user, after(10_000));
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterS).toBe(50);
    // Başka kullanıcı etkilenmez
    expect((await consumeBarcodeLimit(db, "u_baska", after(10_000))).allowed).toBe(true);
    // Bir dakika sonra yeniden açılır
    expect((await consumeBarcodeLimit(db, user, after(60_000))).allowed).toBe(true);
  });

  it("günlük sınır dakikalık pencereden bağımsız sayılır", async () => {
    const user = "u_gunluk";
    let allowed = 0;
    // Her dakikada 50 istek: dakikalık sınıra takılmadan günlük sınır dolar
    for (let minute = 0; allowed < BARCODE_RATE_RULES.day.max; minute++) {
      for (let i = 0; i < 50 && allowed < BARCODE_RATE_RULES.day.max; i++) {
        const r = await consumeBarcodeLimit(db, user, after(minute * 60_000 + i));
        expect(r.allowed).toBe(true);
        allowed++;
      }
    }
    const blocked = await consumeBarcodeLimit(db, user, after(30 * 60_000));
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterS).toBeGreaterThan(23 * 3600);
    expect((await consumeBarcodeLimit(db, user, after(86_400_000))).allowed).toBe(true);
  });
});
