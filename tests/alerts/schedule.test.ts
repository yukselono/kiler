import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  instantDecision,
  isDigestDue,
  isQuietHour,
  lastDigestSlot,
  nextDigestSlot,
  nextSendTime,
  sendAfterFor,
  shouldSendInstant,
} from "@/lib/alerts/schedule";
import { resolveNotify } from "@/lib/notify";
import { TZ } from "./helpers";

const settings = resolveNotify(); // 22–08 sessiz, Pazar 10:00 özet
const utc = (iso: string) => new Date(iso);

describe("AC-ALR-03: sessiz saatte tetiklenen anlık uyarı ertesi gün 08:00'de", () => {
  it.each([
    ["22:00 TR", "2026-12-09T19:00:00Z", "2026-12-10T05:00:00Z"],
    ["23:30 TR", "2026-12-09T20:30:00Z", "2026-12-10T05:00:00Z"],
    ["03:00 TR", "2026-12-10T00:00:00Z", "2026-12-10T05:00:00Z"],
    ["07:59 TR", "2026-12-10T04:59:00Z", "2026-12-10T05:00:00Z"],
  ])("%s → 08:00 TR (05:00 UTC)", (_label, now, expected) => {
    expect(nextSendTime(utc(now), settings, TZ).toISOString()).toBe(new Date(expected).toISOString());
  });

  it.each([
    ["12:00 TR", "2026-12-10T09:00:00Z"],
    ["08:00 TR", "2026-12-10T05:00:00Z"],
    ["21:59 TR", "2026-12-10T18:59:00Z"],
  ])("%s → şimdi", (_label, now) => {
    expect(nextSendTime(utc(now), settings, TZ)).toEqual(utc(now));
  });

  it("instantDecision sessiz saatte bekletir, 08:00'de gönderir", () => {
    const alert = { rule: "EXPIRY_SOON", channel: "instant" as const };
    expect(instantDecision(alert, settings, utc("2026-12-09T19:00:00Z"), TZ)).toEqual({
      action: "wait",
      until: utc("2026-12-10T05:00:00Z"),
      reason: "quiet_hours",
    });
    expect(shouldSendInstant(alert, settings, utc("2026-12-09T19:00:00Z"), TZ)).toBe(false);
    expect(shouldSendInstant(alert, settings, utc("2026-12-10T05:00:00Z"), TZ)).toBe(true);
  });
});

describe("isQuietHour", () => {
  it("22–08 gece yarısını sarar", () => {
    const hours = Array.from({ length: 24 }, (_, h) => h);
    const quiet = hours.filter((h) => isQuietHour(new Date(Date.UTC(2026, 11, 10, h - 3, 30)), settings, TZ));
    expect(quiet).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 22, 23]);
  });

  it("sarmayan aralık ve başlangıç = bitiş (sessiz saat yok)", () => {
    const at = (h: number) => new Date(Date.UTC(2026, 11, 10, h - 3, 0));
    const lunch = { quietStart: 13, quietEnd: 15 };
    expect([12, 13, 14, 15].map((h) => isQuietHour(at(h), lunch, TZ))).toEqual([false, true, true, false]);
    expect(nextSendTime(at(13), lunch, TZ)).toEqual(at(15));
    expect([0, 8, 22].map((h) => isQuietHour(at(h), { quietStart: 8, quietEnd: 8 }, TZ))).toEqual([false, false, false]);
  });

  it("başka saat dilimi verilirse o dilimin yerel saati kullanılır", () => {
    // 2026-12-10 03:30 UTC = 22:30 New York (önceki gün) → sessiz; 13:00 UTC = 08:00 New York → değil
    expect(isQuietHour(utc("2026-12-10T03:30:00Z"), settings, "America/New_York")).toBe(true);
    expect(nextSendTime(utc("2026-12-10T03:30:00Z"), settings, "America/New_York").toISOString()).toBe("2026-12-10T13:00:00.000Z");
  });
});

describe("makine saat diliminden bağımsız", () => {
  const original = process.env.TZ;
  beforeAll(() => {
    process.env.TZ = "America/Los_Angeles";
  });
  afterAll(() => {
    if (original === undefined) delete process.env.TZ;
    else process.env.TZ = original;
  });

  it("TZ=America/Los_Angeles iken de 22:00 TR → 08:00 TR", () => {
    expect(new Date(Date.UTC(2026, 11, 9, 19)).getHours()).toBe(11); // yerel saat gerçekten değişti
    expect(nextSendTime(utc("2026-12-09T19:00:00Z"), settings, TZ).toISOString()).toBe("2026-12-10T05:00:00.000Z");
    expect(lastDigestSlot(utc("2026-12-13T07:00:00Z"), settings, TZ).toISOString()).toBe("2026-12-13T07:00:00.000Z");
  });
});

describe("Haftalık özet (Pazar 10:00 TR)", () => {
  // 2026-12-13 Pazar; 10:00 TR = 07:00 UTC
  const sunday10 = utc("2026-12-13T07:00:00Z");
  const prevSunday10 = utc("2026-12-06T07:00:00Z");

  it("en son özet dilimi", () => {
    expect(lastDigestSlot(sunday10, settings, TZ)).toEqual(sunday10);
    expect(lastDigestSlot(utc("2026-12-13T06:59:00Z"), settings, TZ)).toEqual(prevSunday10); // 09:59 TR
    expect(lastDigestSlot(utc("2026-12-12T20:00:00Z"), settings, TZ)).toEqual(prevSunday10); // Cumartesi 23:00
    expect(lastDigestSlot(utc("2026-12-16T12:00:00Z"), settings, TZ)).toEqual(sunday10); // Çarşamba
    expect(nextDigestSlot(utc("2026-12-13T06:59:00Z"), settings, TZ)).toEqual(sunday10);
    expect(nextDigestSlot(sunday10, settings, TZ)).toEqual(utc("2026-12-20T07:00:00Z"));
  });

  it("Pazar 10:00'da özet zamanı; aynı dilimde ikinci kez değil", () => {
    // Geçen haftanın özeti gönderilmiş; Pazar 09:59'da henüz değil
    const lastWeek = utc("2026-12-06T07:05:00Z");
    expect(isDigestDue(utc("2026-12-13T06:59:00Z"), settings, lastWeek, TZ)).toBe(false);
    expect(isDigestDue(sunday10, settings, lastWeek, TZ)).toBe(true);

    // 10:05'te gönderildi → aynı gün ve hafta içinde tekrar yok
    const sent = utc("2026-12-13T07:05:00Z");
    expect(isDigestDue(utc("2026-12-13T08:00:00Z"), settings, sent, TZ)).toBe(false);
    expect(isDigestDue(utc("2026-12-19T20:00:00Z"), settings, sent, TZ)).toBe(false);
    // Günlük iş Pazar 10:00'ı kaçırdıysa (ör. yalnızca 08:00'de çalışıyor) Pazartesi 08:00'de gönderilir
    expect(isDigestDue(utc("2026-12-14T05:00:00Z"), settings, lastWeek, TZ)).toBe(true);
    // Sonraki Pazar yeniden
    expect(isDigestDue(utc("2026-12-20T07:00:00Z"), settings, sent, TZ)).toBe(true);
  });

  it("hiç özet gönderilmediyse hemen; özet kapalı ya da abonelikten çıkıldıysa hiç", () => {
    expect(isDigestDue(utc("2026-12-16T12:00:00Z"), settings, null, TZ)).toBe(true);
    expect(isDigestDue(sunday10, { ...settings, digest: false }, null, TZ)).toBe(false);
    expect(isDigestDue(sunday10, { ...settings, unsubscribed: true }, null, TZ)).toBe(false);
  });

  it("üyenin seçtiği gün ve saat: Çarşamba 19:00", () => {
    const wed19 = { ...settings, digestDay: 3, digestHour: 19 };
    expect(lastDigestSlot(utc("2026-12-16T16:00:00Z"), wed19, TZ)).toEqual(utc("2026-12-16T16:00:00Z"));
    expect(lastDigestSlot(utc("2026-12-16T15:59:00Z"), wed19, TZ)).toEqual(utc("2026-12-09T16:00:00Z"));
  });
});

describe("instantDecision", () => {
  const now = utc("2026-12-10T09:00:00Z"); // 12:00 TR
  const base = { rule: "EXPIRY_SOON", channel: "instant" as const };

  it("kanal, üye ayarları ve durum", () => {
    expect(instantDecision(base, settings, now, TZ)).toEqual({ action: "send" });
    expect(instantDecision({ ...base, channel: "digest" }, settings, now, TZ)).toEqual({ action: "skip", reason: "digest_channel" });
    expect(instantDecision(base, { ...settings, instant: false }, now, TZ)).toEqual({ action: "skip", reason: "instant_disabled" });
    expect(instantDecision(base, { ...settings, unsubscribed: true }, now, TZ)).toEqual({ action: "skip", reason: "unsubscribed" });
    expect(instantDecision({ ...base, state: "snoozed" }, settings, now, TZ)).toEqual({ action: "skip", reason: "snoozed" });
    expect(instantDecision({ ...base, state: "acknowledged" }, settings, now, TZ)).toEqual({ action: "skip", reason: "acknowledged" });
    expect(instantDecision({ ...base, state: "resolved" }, settings, now, TZ)).toEqual({ action: "skip", reason: "resolved" });
    expect(instantDecision({ ...base, state: "notified" }, settings, now, TZ, { delivered: true })).toEqual({
      action: "skip",
      reason: "already_sent",
    });
    // varsayılan: notified = gönderildi (her çalıştırmada yeniden gönderilmez)
    expect(instantDecision({ ...base, state: "notified" }, settings, now, TZ)).toEqual({ action: "skip", reason: "already_sent" });
    // başka bir üyeye gönderilmiş (durum notified) ama bu üye almamış → gönder
    expect(instantDecision({ ...base, state: "notified" }, settings, now, TZ, { delivered: false })).toEqual({ action: "send" });
    // açık kayıt bu üyeye zaten gitmişse (ör. aynı çalıştırmada) → atla
    expect(instantDecision({ ...base, state: "open" }, settings, now, TZ, { delivered: true }).action).toBe("skip");
  });

  it("send_after gelecekteyse ve sessiz saate denk geliyorsa sessiz saat bitimine kadar bekler", () => {
    const later = { ...base, sendAfter: utc("2026-12-10T20:00:00Z") }; // 23:00 TR
    expect(instantDecision(later, settings, now, TZ)).toEqual({
      action: "wait",
      until: utc("2026-12-11T05:00:00Z"),
      reason: "not_before",
    });
  });

  it("MISSING_CRITICAL: yerel günde en fazla bir anlık e-posta", () => {
    const missing = { rule: "MISSING_CRITICAL", channel: "instant" as const };
    expect(instantDecision(missing, settings, now, TZ, { lastInstantSameRuleAt: utc("2026-12-10T05:00:00Z") })).toEqual({
      action: "wait",
      until: utc("2026-12-11T05:00:00Z"),
      reason: "daily_cap",
    });
    // dün 23:30 TR'de gönderilmiş (UTC'de aynı gün olsa da yerel gün farklı) → bugün gönderilebilir
    expect(instantDecision(missing, settings, utc("2026-12-10T05:30:00Z"), TZ, { lastInstantSameRuleAt: utc("2026-12-09T20:30:00Z") })).toEqual({
      action: "send",
    });
    // sınır diğer kurallara uygulanmaz
    expect(instantDecision(base, settings, now, TZ, { lastInstantSameRuleAt: utc("2026-12-10T05:00:00Z") })).toEqual({ action: "send" });
  });

  it("sendAfterFor: notBefore yoksa şimdi, varsa max(şimdi, notBefore)", () => {
    expect(sendAfterFor({}, now, TZ)).toEqual(now);
    expect(sendAfterFor({ notBefore: { date: "2026-12-10", hour: 18 } }, now, TZ)).toEqual(utc("2026-12-10T15:00:00Z"));
    expect(sendAfterFor({ notBefore: { date: "2026-12-10", hour: 8 } }, now, TZ)).toEqual(now);
  });
});
