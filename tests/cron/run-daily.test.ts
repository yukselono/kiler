/**
 * Günlük iş (runDaily): günde bir değerlendirme, dilim kilidiyle tekil dağıtım, eşzamanlı iki çalıştırma,
 * süre bütçesi, hane sırası, zamanlama özeti ve yönetici uyarısının seyreltilmesi.
 */
import type { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/lib/db/client";
import * as schema from "@/lib/db/schema";
import type { SendEmailInput } from "@/lib/email/send";
import { formatCronLog, householdsInRunOrder, runDaily } from "@/lib/services/cron";
import { createImportTestDb } from "../import/db";
import { DAY, HOUR, makeAlertingHousehold, NOW, withEnv } from "./helpers";

const mail = vi.hoisted(() => ({ sent: [] as SendEmailInput[], ok: true }));

vi.mock("@/lib/email/send", () => ({
  sendEmail: async (input: SendEmailInput) => {
    mail.sent.push(input);
    return mail.ok ? { ok: true, id: `re_${mail.sent.length}` } : { ok: false, error: "x" };
  },
}));

let db: Db;
let client: PGlite;
let restoreEnv: () => void = () => {};

beforeAll(async () => {
  ({ db, client } = await createImportTestDb());
});
afterAll(async () => {
  await client.close();
});
beforeEach(async () => {
  mail.sent = [];
  mail.ok = true;
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  // Her test kendi hanelerini görsün.
  await db.delete(schema.household);
  await db.delete(schema.cronState);
});
afterEach(() => {
  restoreEnv();
  restoreEnv = () => {};
  vi.restoreAllMocks();
});

const kinds = () => mail.sent.map((m) => m.kind).sort();

describe("runDaily", () => {
  it("ilk çalıştırma değerlendirir ve dağıtır; özet sayıları ve aşama sürelerini içerir", async () => {
    const ctx = await makeAlertingHousehold(db);
    const s = await runDaily(db, NOW, { purge: false });

    expect(s).toMatchObject({ slot: "2026-12-09@07", households: 1, evaluated: 1, skipped: 0, deferred: 0, dispatched: 1, alreadyDispatched: 0, errors: [] });
    expect(s.instantEmails).toBe(1);
    expect(s.digestEmails).toBe(1);
    expect(s.emails).toBe(2);
    expect(kinds()).toEqual(["alert", "digest"]);
    for (const k of ["load", "eval", "dispatch", "purge", "total"] as const) expect(typeof s.ms[k]).toBe("number");

    const [hh] = await db.select().from(schema.household).where(eq(schema.household.id, ctx.householdId));
    expect(hh.lastEvaluatedOn).toBe("2026-12-09");

    // Günlük satırı: sayılar ve süreler; e-posta adresi yok.
    const line = formatCronLog(s);
    expect(line).toMatch(/^\[cron\] slot=2026-12-09@07 households=1 evaluated=1 skipped=0 deferred=0 dispatched=1 .* emails=2 .*ms: load=\d+ eval=\d+ dispatch=\d+ purge=\d+ total=\d+$/);
    expect(line).not.toContain("@example.com");
    const logged = vi.mocked(console.log).mock.calls.flat().join("\n");
    expect(logged).toContain("[cron] slot=2026-12-09@07");
    expect(logged).not.toContain("@example.com");
  });

  it("aynı gün sonraki çalıştırma değerlendirmeyi atlar, yalnızca dağıtır; zaten gönderileni yeniden göndermez", async () => {
    const ctx = await makeAlertingHousehold(db);
    await runDaily(db, NOW, { purge: false });
    const before = await db.select().from(schema.alert).where(eq(schema.alert.householdId, ctx.householdId));
    mail.sent = [];

    const later = new Date(NOW.getTime() + 6 * HOUR); // 15:00 UTC dilimi
    const s = await runDaily(db, later, { purge: false });
    expect(s).toMatchObject({ slot: "2026-12-09@15", evaluated: 0, skipped: 1, dispatched: 1, emails: 0 });
    expect(mail.sent).toHaveLength(0);

    // evaluateHousehold çalışmadı: uyarıların last_seen_at'i değişmedi.
    const after = await db.select().from(schema.alert).where(eq(schema.alert.householdId, ctx.householdId));
    expect(after.map((a) => a.lastSeenAt.getTime()).sort()).toEqual(before.map((a) => a.lastSeenAt.getTime()).sort());
  });

  it("ertesi gün yeniden değerlendirir", async () => {
    await makeAlertingHousehold(db);
    await runDaily(db, NOW, { purge: false });
    const s = await runDaily(db, new Date(NOW.getTime() + DAY), { purge: false });
    expect(s).toMatchObject({ evaluated: 1, skipped: 0 });
  });

  it("aynı dilimde ikinci çalıştırma dağıtmaz (Vercel'in iki kez tetiklemesi, GitHub Actions)", async () => {
    await makeAlertingHousehold(db);
    await runDaily(db, NOW, { purge: false });
    mail.sent = [];
    const s = await runDaily(db, new Date(NOW.getTime() + 20 * 60_000), { purge: false });
    expect(s).toMatchObject({ slot: "2026-12-09@07", dispatched: 0, alreadyDispatched: 1, emails: 0 });
    expect(mail.sent).toHaveLength(0);
  });

  it("eşzamanlı iki çalıştırma: her e-posta bir kez gider", async () => {
    await makeAlertingHousehold(db);
    await makeAlertingHousehold(db);
    const [a, b] = await Promise.all([runDaily(db, NOW, { purge: false }), runDaily(db, NOW, { purge: false })]);

    expect(a.dispatched + b.dispatched).toBe(2);
    expect(a.alreadyDispatched + b.alreadyDispatched).toBe(2);
    expect(a.emails + b.emails).toBe(4);
    // İki hane × (anlık + özet); aynı alıcıya aynı türden ikinci e-posta yok.
    expect(mail.sent).toHaveLength(4);
    const keys = mail.sent.map((m) => `${m.to}|${m.kind}`);
    expect(new Set(keys).size).toBe(4);
    const deliveries = await db.select().from(schema.alertDelivery);
    const pairs = deliveries.map((d) => `${d.alertId}|${d.userId}|${d.channel}`);
    expect(new Set(pairs).size).toBe(pairs.length);
  });

  it("süre bütçesi dolunca yeni haneye başlanmaz (yine de en az bir hane işlenir)", async () => {
    await makeAlertingHousehold(db);
    await makeAlertingHousehold(db);
    await makeAlertingHousehold(db);
    const s = await runDaily(db, NOW, { budgetMs: 0, purge: false });
    expect(s).toMatchObject({ households: 3, deferred: 2, evaluated: 1, dispatched: 1 });
    expect(mail.sent).toHaveLength(2);
  });

  it("sıra: hiç dağıtılmamış ve en uzun süredir dağıtılmamış haneler önce", async () => {
    const recent = await makeAlertingHousehold(db);
    const old = await makeAlertingHousehold(db);
    const never = await makeAlertingHousehold(db);
    await db.insert(schema.dispatchClaim).values([
      { householdId: recent.householdId, slot: "2026-12-08@15", claimedAt: new Date(NOW.getTime() - 18 * HOUR) },
      { householdId: old.householdId, slot: "2026-12-01@15", claimedAt: new Date(NOW.getTime() - 8 * DAY) },
    ]);
    const order = (await householdsInRunOrder(db)).map((h) => h.id);
    expect(order).toEqual([never.householdId, old.householdId, recent.householdId]);

    // Bütçe yalnızca bir haneye yetince sıranın başındaki (hiç dağıtılmamış) hane işlenir.
    const s = await runDaily(db, NOW, { budgetMs: 0, purge: false });
    expect(s).toMatchObject({ dispatched: 1, deferred: 2 });
    const claims = await db.select().from(schema.dispatchClaim).where(eq(schema.dispatchClaim.slot, s.slot));
    expect(claims.map((c) => c.householdId)).toEqual([never.householdId]);

    // Sonraki dilimde sıra değişir: az önce dağıtılan hane sona geçer.
    const order2 = (await householdsInRunOrder(db)).map((h) => h.id);
    expect(order2).toEqual([old.householdId, recent.householdId, never.householdId]);
  });

  it("bir hanenin hatası diğerlerini durdurmaz; ADMIN_EMAIL'e en fazla 6 saatte bir kısa uyarı gider", async () => {
    restoreEnv = withEnv({ ADMIN_EMAIL: "yonetici@example.com" });
    await makeAlertingHousehold(db);
    const broken = await makeAlertingHousehold(db);
    await db.update(schema.household).set({ timezone: "Mars/Olympus" }).where(eq(schema.household.id, broken.householdId));

    const s = await runDaily(db, NOW, { purge: false });
    expect(s.errors).toHaveLength(1);
    expect(s.errors[0]).toMatchObject({ householdId: broken.householdId, phase: "evaluate" });
    expect(s.dispatched).toBe(1);
    expect(s.adminAlert).toBe("sent");
    const alerts = mail.sent.filter((m) => m.kind === "cron_alert");
    expect(alerts).toHaveLength(1);
    expect(alerts[0].to).toBe("yonetici@example.com");
    expect(alerts[0].subject).toContain("1 hata");

    mail.sent = [];
    const again = await runDaily(db, new Date(NOW.getTime() + 2 * HOUR), { purge: false });
    expect(again.errors).toHaveLength(1);
    expect(again.adminAlert).toBe("throttled");
    expect(mail.sent.filter((m) => m.kind === "cron_alert")).toHaveLength(0);

    const third = await runDaily(db, new Date(NOW.getTime() + 7 * HOUR), { purge: false });
    expect(third.adminAlert).toBe("sent");
  });

  it("hata yoksa ya da ADMIN_EMAIL tanımsızsa yönetici uyarısı gönderilmez", async () => {
    restoreEnv = withEnv({ ADMIN_EMAIL: undefined });
    const broken = await makeAlertingHousehold(db);
    await db.update(schema.household).set({ timezone: "Mars/Olympus" }).where(eq(schema.household.id, broken.householdId));
    const s = await runDaily(db, NOW, { purge: false });
    expect(s.errors).toHaveLength(1);
    expect(s.adminAlert).toBeNull();
    expect(mail.sent.filter((m) => m.kind === "cron_alert")).toHaveLength(0);
  });

  it("temizlik günde bir kez çalışır", async () => {
    const first = await runDaily(db, NOW);
    expect(first.purge).not.toBeNull();
    const second = await runDaily(db, new Date(NOW.getTime() + 2 * HOUR));
    expect(second.purge).toBeNull();
    const nextDay = await runDaily(db, new Date(NOW.getTime() + DAY));
    expect(nextDay.purge).not.toBeNull();
  });
});
