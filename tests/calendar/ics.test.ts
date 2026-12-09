/**
 * iCalendar üretimi (RFC 5545): kaçış, satır katlama, gün boyu etkinlik, kalıcı UID'ler ve beslemenin etkinlikleri.
 */
import { describe, expect, it } from "vitest";
import { buildFeedEvents, type FeedInput } from "@/lib/calendar/events";
import { buildIcs, escapeText, foldLine, icsDate, icsTimestamp } from "@/lib/calendar/ics";

const octets = (s: string) => new TextEncoder().encode(s).length;

describe("escapeText (§3.3.11)", () => {
  it("ters bölü, noktalı virgül, virgül ve satır sonu", () => {
    expect(escapeText("a\\b;c,d\ne")).toBe("a\\\\b\\;c\\,d\\ne");
    expect(escapeText("satır1\r\nsatır2\rsatır3")).toBe("satır1\\nsatır2\\nsatır3");
    expect(escapeText("İki nokta: sorun değil")).toBe("İki nokta: sorun değil");
  });
});

describe("foldLine (§3.1)", () => {
  it("75 sekizliye kadar katlanmaz", () => {
    const line = `SUMMARY:${"a".repeat(67)}`;
    expect(octets(line)).toBe(75);
    expect(foldLine(line)).toBe(line);
  });

  it("uzun satır CRLF + boşlukla katlanır; her parça ≤ 75 sekizli; açılınca aynı", () => {
    const line = `DESCRIPTION:${"x".repeat(200)}`;
    const folded = foldLine(line);
    const parts = folded.split("\r\n");
    expect(parts.length).toBeGreaterThan(2);
    for (const p of parts) expect(octets(p)).toBeLessThanOrEqual(75);
    expect(parts.slice(1).every((p) => p.startsWith(" "))).toBe(true);
    expect(folded.replace(/\r\n /g, "")).toBe(line);
  });

  it("çok baytlı Türkçe karakterler ortadan bölünmez", () => {
    const line = `SUMMARY:${"ğüşıöçĞÜŞİÖÇ".repeat(12)}`;
    const folded = foldLine(line);
    for (const p of folded.split("\r\n")) {
      expect(octets(p)).toBeLessThanOrEqual(75);
      expect(p).not.toContain("�");
    }
    expect(folded.replace(/\r\n /g, "")).toBe(line);
  });
});

describe("buildIcs", () => {
  const now = new Date("2026-12-09T08:15:30.123Z");
  const ics = buildIcs({
    name: "Kiler · Ev; 1",
    timezone: "Europe/Istanbul",
    now,
    events: [
      { uid: "lot-expiry-1@kiler.test", date: "2026-12-31", summary: "Tarihi doluyor: Süt, 1 L", description: "Satır 1\nSatır 2", url: "https://kiler.test/envanter/1", categories: ["Kiler", "Son tarih"] },
      { uid: "season-winter-h@kiler.test", date: "2027-10-15", summary: "Kış", rrule: "FREQ=YEARLY" },
    ],
  });

  it("CRLF, başlık ve gün boyu etkinlik", () => {
    expect(ics.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
    expect(ics).toContain("X-WR-CALNAME:Kiler · Ev\\; 1\r\n");
    expect(ics).toContain("DTSTAMP:20261209T081530Z\r\n");
    expect(ics).toContain("DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101\r\n");
    expect(ics).toContain("SUMMARY:Tarihi doluyor: Süt\\, 1 L\r\n");
    expect(ics).toContain("DESCRIPTION:Satır 1\\nSatır 2\r\n");
    expect(ics).toContain("CATEGORIES:Kiler,Son tarih\r\n");
    expect(ics).toContain("RRULE:FREQ=YEARLY\r\n");
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(2);
    expect(ics.match(/END:VEVENT/g)).toHaveLength(2);
  });

  it("tarih yardımcıları", () => {
    expect(icsDate("2027-02-28")).toBe("20270228");
    expect(() => icsDate("28.02.2027")).toThrow();
    expect(icsTimestamp(now)).toBe("20261209T081530Z");
  });
});

describe("buildFeedEvents", () => {
  const H1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const H2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const base: FeedInput = {
    today: "2026-12-09",
    appUrl: "https://kiler.test/",
    households: [{ id: H1, name: "Ev", seasonWinterStart: "10-15", seasonSummerStart: "05-15", hasSmallChild: true, heatMultiplierText: "1,5" }],
    lots: [
      { id: "lot-a", householdId: H1, title: "Ton balığı", quantity: 3, unit: "adet", status: "active", dateType: "TETT", expiresOn: "2027-03-01", datePrecision: "month", openedOn: null, useWithinDaysAfterOpen: null, locationName: "Kiler dolabı" },
      { id: "lot-b", householdId: H1, title: "Süt", quantity: 1, unit: "L", status: "opened", dateType: "STT", expiresOn: "2027-01-10", datePrecision: "day", openedOn: "2026-12-08", useWithinDaysAfterOpen: 3, locationName: null },
      { id: "lot-old", householdId: H1, title: "Eski", quantity: 1, unit: "adet", status: "active", dateType: "STT", expiresOn: "2026-09-01", datePrecision: "day", openedOn: null, useWithinDaysAfterOpen: null, locationName: null },
      { id: "lot-gone", householdId: H1, title: "Tüketilmiş", quantity: 1, unit: "adet", status: "consumed", dateType: "STT", expiresOn: "2027-01-01", datePrecision: "day", openedOn: null, useWithinDaysAfterOpen: null, locationName: null },
    ],
    checks: [{ id: "chk-1", householdId: H1, kind: "recharge", nextDueOn: "2026-12-20", subject: "Powerbank" }],
    orderLines: [{ id: "ol-1", householdId: H1, title: "Kamp ocağı kartuşu", eta: "2026-12-12", site: "Bauhaus", orderNo: "123" }],
    people: [
      { id: "p-baby", householdId: H1, nickname: "Bebek", birthDate: "2026-06-01", usesDiapers: true },
      { id: "p-adult", householdId: H1, nickname: "Anne", birthDate: "1991-12-01", usesDiapers: false },
    ],
  };
  const events = buildFeedEvents(base);
  const uids = events.map((e) => e.uid);

  it("lot son tarihi + 14 gün önce hatırlatma; kalıcı UID", () => {
    expect(events.find((e) => e.uid === "lot-expiry-lot-a@kiler.test")).toMatchObject({ date: "2027-03-01", summary: "Tarihi doluyor: Ton balığı" });
    expect(events.find((e) => e.uid === "lot-reminder14-lot-a@kiler.test")).toMatchObject({ date: "2027-02-15", summary: "14 gün kaldı: Ton balığı" });
    expect(events.find((e) => e.uid === "lot-expiry-lot-a@kiler.test")?.description).toContain("Kiler dolabı");
    // Açılmış lot: açılış + 3 gün
    expect(events.find((e) => e.uid === "lot-expiry-lot-b@kiler.test")).toMatchObject({ date: "2026-12-11" });
    expect(uids).not.toContain("lot-expiry-lot-old@kiler.test");
    expect(uids).not.toContain("lot-expiry-lot-gone@kiler.test");
  });

  it("kontrol, sipariş, mevsim (yıllık), yaş dönümleri", () => {
    expect(events.find((e) => e.uid === "check-chk-1@kiler.test")).toMatchObject({ date: "2026-12-20", summary: "Şarj et: Powerbank" });
    expect(events.find((e) => e.uid === "order-line-ol-1@kiler.test")).toMatchObject({ date: "2026-12-12", summary: "Sipariş gelecek: Kamp ocağı kartuşu" });
    const winter = events.find((e) => e.uid === `season-winter-${H1}@kiler.test`);
    expect(winter).toMatchObject({ date: "2027-10-15", rrule: "FREQ=YEARLY" }); // bu yılınki geçti → ilk tekrar gelecek yıl
    expect(winter?.description).toContain("uyku tulumunu");
    expect(events.find((e) => e.uid === `season-summer-${H1}@kiler.test`)).toMatchObject({ date: "2027-05-15" });
    expect(events.find((e) => e.uid === "milestone-p-baby-m12@kiler.test")).toMatchObject({ date: "2027-06-01", summary: "Bebek 12 aylık oldu" });
    expect(uids).toContain("milestone-p-baby-m24@kiler.test"); // 24 ay ileriye kadar
    expect(uids).not.toContain("milestone-p-baby-y4@kiler.test");
    expect(uids.some((u) => u.startsWith("milestone-p-adult"))).toBe(false);
    // Son 30 gün gösterilir (6. ay: 1 Aralık); daha eskisi (3. ay) gösterilmez
    expect(uids).toContain("milestone-p-baby-m6@kiler.test");
    expect(uids).not.toContain("milestone-p-baby-m3@kiler.test");
  });

  it("birden çok hanede özetin başına hane adı", () => {
    const multi = buildFeedEvents({
      ...base,
      households: [...base.households, { ...base.households[0], id: H2, name: "Yazlık" }],
      lots: [{ ...base.lots[0], id: "lot-z", householdId: H2 }],
    });
    expect(multi.find((e) => e.uid === "lot-expiry-lot-z@kiler.test")?.summary).toBe("[Yazlık] Tarihi doluyor: Ton balığı");
  });

  it("tarihe göre sıralı", () => {
    const dates = events.map((e) => e.date);
    expect([...dates].sort()).toEqual(dates);
  });
});
