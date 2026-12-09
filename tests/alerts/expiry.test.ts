import { describe, expect, it } from "vitest";
import { reconcile } from "@/lib/alerts/dedupe";
import { evaluate } from "@/lib/alerts/evaluate";
import { effectiveExpiry, lotDateText } from "@/lib/alerts/rules/common";
import { expiryThresholdFor } from "@/lib/alerts/rules/expiry";
import { instantDecision } from "@/lib/alerts/schedule";
import { addDays, diffDays, zonedTimeToUtc } from "@/lib/dates";
import { resolveNotify } from "@/lib/notify";
import { AlertStore, LOC, TZ, makeLot, makeState, only } from "./helpers";

const D = "2026-12-09"; // lot girildiği gün (Çarşamba)

describe("EXPIRY_SOON eşikleri", () => {
  it("kalan günün sığdığı en küçük eşik seçilir; atlanan eşikler geri doldurulmaz", () => {
    const t = [60, 30, 14, 7];
    expect(expiryThresholdFor(61, t)).toBeNull();
    expect(expiryThresholdFor(60, t)).toBe(60);
    expect(expiryThresholdFor(31, t)).toBe(60);
    expect(expiryThresholdFor(30, t)).toBe(30);
    expect(expiryThresholdFor(15, t)).toBe(30);
    expect(expiryThresholdFor(14, t)).toBe(14);
    expect(expiryThresholdFor(13, t)).toBe(14);
    expect(expiryThresholdFor(8, t)).toBe(14);
    expect(expiryThresholdFor(7, t)).toBe(7);
    expect(expiryThresholdFor(0, t)).toBe(7);
    expect(expiryThresholdFor(-1, t)).toBeNull();
    // sırasız ve tekrarlı eşikler de çalışır
    expect(expiryThresholdFor(13, [7, 14, 14, 60, 30])).toBe(14);
  });

  it("60 ve 30 gün: orta önem, özet; 14 ve 7 gün: yüksek, anlık", () => {
    const lot = (id: string, days: number) => makeLot(id, { expiresOn: addDays(D, days), locationId: LOC.stairs.id });
    const cs = only(evaluate(makeState({ lots: [lot("a", 45), lot("b", 30), lot("c", 13), lot("d", 5), lot("e", 90)] }), D), "EXPIRY_SOON");
    const by = Object.fromEntries(cs.map((c) => [c.subjectId, c]));
    expect(Object.keys(by).sort()).toEqual(["a", "b", "c", "d"]);
    expect(by.a).toMatchObject({ threshold: "60", severity: "medium", channel: "digest" });
    expect(by.b).toMatchObject({ threshold: "30", severity: "medium", channel: "digest" });
    expect(by.c).toMatchObject({ threshold: "14", severity: "high", channel: "instant" });
    expect(by.d).toMatchObject({ threshold: "7", severity: "high", channel: "instant" });
    expect(by.c.payload).toMatchObject({ daysLeft: 13, thresholdDays: 14, expirySource: "label" });
    expect(by.c.payload.lot.line).toBe("Ton balığı — 4 adet — TETT 22 Ara 2026 — Merdiven altı");
  });
});

describe("AC-ALR-01: 14 gün kala anlık e-posta, 7 gün eşiğine kadar tekrar yok", () => {
  it("ertesi sabah '14' eşiği anlık; günler ilerledikçe yalnızca '7' eşiğinde yeni kayıt açılır", () => {
    const expiresOn = addDays(D, 14); // 2026-12-23
    const state = makeState({
      lots: [makeLot("tuna", { expiresOn, createdOn: D, locationId: LOC.stairs.id })],
    });

    // Ertesi sabah 08:00 TR (05:00 UTC) günlük iş
    const nextMorning = addDays(D, 1);
    const at0800 = zonedTimeToUtc(nextMorning, 8, 0, TZ);
    expect(at0800.toISOString()).toBe("2026-12-10T05:00:00.000Z");

    const first = only(evaluate(state, nextMorning), "EXPIRY_SOON");
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({
      subjectType: "lot",
      subjectId: "tuna",
      threshold: "14",
      severity: "high",
      channel: "instant",
    });
    expect(first[0].payload.daysLeft).toBe(13);
    // 08:00'de sessiz saat dışında → hemen gönderilir
    expect(instantDecision(first[0], resolveNotify(), at0800, TZ)).toEqual({ action: "send" });

    const store = new AlertStore();
    const log: { day: string; created: string[]; resolved: string[] }[] = [];
    for (let k = 1; k <= 15; k++) {
      const day = addDays(D, k);
      const result = store.run(state, day, zonedTimeToUtc(day, 8, 0, TZ));
      store.dispatch();
      log.push({
        day,
        created: [...result.create, ...result.reopen.map((m) => m.candidate)].map((c) => `${c.rule}:${c.threshold}`),
        resolved: result.resolve.map((a) => `${a.rule}:${a.threshold}`),
      });
    }

    const createdOn = (day: string) => log.find((l) => l.day === day)!;
    expect(createdOn(addDays(D, 1)).created).toEqual(["EXPIRY_SOON:14"]);
    for (let k = 2; k <= 6; k++) {
      // 12 … 8 gün kala: yeni kayıt yok, yeniden gönderim yok
      expect(createdOn(addDays(D, k)).created).toEqual([]);
      expect(createdOn(addDays(D, k)).resolved).toEqual([]);
    }
    // 7 gün kala: '7' eşiği açılır, '14' artık aday değil → çözülür (yerine geçti)
    expect(diffDays(addDays(D, 7), expiresOn)).toBe(7);
    expect(createdOn(addDays(D, 7))).toMatchObject({ created: ["EXPIRY_SOON:7"], resolved: ["EXPIRY_SOON:14"] });
    for (let k = 8; k <= 14; k++) expect(createdOn(addDays(D, k)).created).toEqual([]);
    // Tarih geçince EXPIRED_TETT (özet) açılır, '7' çözülür
    expect(createdOn(addDays(D, 15))).toMatchObject({ created: ["EXPIRED_TETT:0"], resolved: ["EXPIRY_SOON:7"] });

    // Her eşik tam bir kez gönderildi
    expect(store.find("EXPIRY_SOON", "tuna", "14")).toMatchObject({ sends: 1, state: "resolved" });
    expect(store.find("EXPIRY_SOON", "tuna", "7")).toMatchObject({ sends: 1, state: "resolved" });
  });

  it("'14' eşiğinde görülen (görüldü) uyarı da aynı eşikte yeniden açılmaz", () => {
    const state = makeState({ lots: [makeLot("x", { expiresOn: addDays(D, 10) })] });
    const store = new AlertStore();
    store.run(state, D, new Date("2026-12-09T05:00:00Z"));
    store.dispatch();
    store.alerts[0].state = "acknowledged";
    const r = store.run(state, addDays(D, 1), new Date("2026-12-10T05:00:00Z"));
    expect(r.create).toEqual([]);
    expect(r.touch.map((m) => m.alert.state)).toEqual(["acknowledged"]);
  });
});

describe("EXPIRED_*", () => {
  const past = addDays(D, -3);
  it("STT geçti → kritik, anlık, 'tüketmeyin, atın'", () => {
    const [c] = evaluate(makeState({ lots: [makeLot("s", { dateType: "STT", expiresOn: past })] }), D);
    expect(c).toMatchObject({ rule: "EXPIRED_STT", threshold: "0", severity: "critical", channel: "instant" });
    expect(c.message).toContain("Tüketmeyin, atın.");
    expect(c.title).toBe("Ton balığı: STT geçti");
  });

  it("TETT geçti → orta, özet, 'kalite düşmüş olabilir'", () => {
    const [c] = evaluate(makeState({ lots: [makeLot("t", { dateType: "TETT", expiresOn: past })] }), D);
    expect(c).toMatchObject({ rule: "EXPIRED_TETT", threshold: "0", severity: "medium", channel: "digest" });
    expect(c.message).toContain("Kalite düşmüş olabilir; kontrol edip tüketin ya da yenileyin.");
  });

  it("SKT ve kontrol tarihi geçti → EXPIRED_SKT, kritik, anlık", () => {
    const cs = evaluate(
      makeState({
        lots: [
          makeLot("pil", { name: "Pil AA", dateType: "SKT", expiresOn: past }),
          makeLot("co", { name: "CO dedektörü", dateType: "check", expiresOn: past }),
        ],
      }),
      D,
    );
    expect(cs.map((c) => [c.rule, c.subjectId, c.severity, c.channel])).toEqual([
      ["EXPIRED_SKT", "co", "critical", "instant"],
      ["EXPIRED_SKT", "pil", "critical", "instant"],
    ]);
  });

  it("bugün dolan lot henüz EXPIRED değil, EXPIRY_SOON '7'", () => {
    const [c] = evaluate(makeState({ lots: [makeLot("t", { dateType: "STT", expiresOn: D })] }), D);
    expect(c).toMatchObject({ rule: "EXPIRY_SOON", threshold: "7" });
    expect(c.title).toBe("Ton balığı: tarihi bugün doluyor");
  });
});

describe("Etkin son gün ve lot durumu", () => {
  it("açılan lotta min(etiket, açılış + X gün)", () => {
    const opened = makeLot("o", {
      status: "opened",
      dateType: "STT",
      expiresOn: "2027-06-30",
      openedOn: "2026-12-08",
      useWithinDaysAfterOpen: 3,
    });
    expect(effectiveExpiry(opened)).toEqual({ date: "2026-12-11", source: "opened" });
    // etiket daha erken ise etiket
    expect(effectiveExpiry({ ...opened, expiresOn: "2026-12-10" })).toEqual({ date: "2026-12-10", source: "label" });
    // açılmamış lotta açılış süresi dikkate alınmaz
    expect(effectiveExpiry({ ...opened, status: "active" })).toEqual({ date: "2027-06-30", source: "label" });

    const [soon] = evaluate(makeState({ lots: [opened] }), D);
    expect(soon).toMatchObject({ rule: "EXPIRY_SOON", threshold: "7", severity: "high" });
    expect(soon.message).toContain("Açıldıktan sonra son gün 11 Ara 2026");
    const [expired] = evaluate(makeState({ lots: [opened] }), "2026-12-12");
    expect(expired).toMatchObject({ rule: "EXPIRED_STT", severity: "critical" });
    expect(expired.title).toBe("Ton balığı: açıldıktan sonraki süre doldu");
  });

  it("yalnızca active | opened | in_bag lotlar değerlendirilir", () => {
    const lots = (["active", "opened", "in_bag", "consumed", "discarded", "donated"] as const).map((status) =>
      makeLot(status, { status, expiresOn: addDays(D, 5) }),
    );
    const ids = evaluate(makeState({ lots }), D).map((c) => c.subjectId);
    expect(ids.sort()).toEqual(["active", "in_bag", "opened"]);
  });

  it("tarih metni tür etiketini ve hassasiyeti izler", () => {
    const text = (over: Parameters<typeof makeLot>[1]) => lotDateText(makeLot("x", over));
    expect(text({ dateType: "TETT", expiresOn: "2026-12-23" })).toBe("TETT 23 Ara 2026");
    expect(text({ dateType: "SKT", expiresOn: "2027-08-31", datePrecision: "month" })).toBe("SKT Ağu 2027");
    expect(text({ dateType: "check", expiresOn: "2027-12-31", datePrecision: "year" })).toBe("Kontrol 2027");
    expect(text({ dateType: "none", expiresOn: "2027-01-05" })).toBe("5 Oca 2027");
    expect(text({ dateType: "STT", expiresOn: null })).toBe("Tarih yok");
    expect(text({ dateType: "STT", expiresOn: "2027-02-30" })).toBe("Tarih yok"); // geçersiz tarih yok sayılır
  });

  it("ay hassasiyetli tarih ayın son günüyle hesaplanır ve 'Oca 2027' gösterilir", () => {
    const [c] = only(
      evaluate(
        makeState({ lots: [makeLot("m", { dateType: "SKT", expiresOn: "2027-01-31", datePrecision: "month" })] }),
        "2027-01-10",
      ),
      "EXPIRY_SOON",
    );
    expect(c).toMatchObject({ threshold: "30" });
    expect(c.payload.lot.dateText).toBe("SKT Oca 2027");
  });
});

describe("AC-ALR-05: lot tüketilince EXPIRY_SOON otomatik çözülür", () => {
  it("aday kaybolur ve reconcile mevcut kaydı çözer", () => {
    const lot = makeLot("tuna", { expiresOn: addDays(D, 10), locationId: LOC.stairs.id });
    const store = new AlertStore();
    store.run(makeState({ lots: [lot] }), D, new Date("2026-12-09T05:00:00Z"));
    store.dispatch();
    expect(store.find("EXPIRY_SOON", "tuna", "14")?.state).toBe("notified");

    const consumed = makeState({ lots: [{ ...lot, status: "consumed" }] });
    const candidates = evaluate(consumed, addDays(D, 1));
    expect(candidates.filter((c) => c.subjectId === "tuna")).toEqual([]);

    const result = reconcile(store.alerts, candidates, new Date("2026-12-10T05:00:00Z"));
    expect(result.create).toEqual([]);
    expect(result.resolve.map((a) => a.id)).toEqual([store.find("EXPIRY_SOON", "tuna", "14")!.id]);
  });
});

describe("NO_DATE", () => {
  it("tarih gerektiren lot 7 gün tarihsiz kalınca düşük önem, özet, 'tur modunda tamamla'", () => {
    const lots = [
      makeLot("old", { createdOn: addDays(D, -7), locationId: LOC.kitchen.id }),
      makeLot("new", { createdOn: addDays(D, -6) }),
      makeLot("nodate-ok", { createdOn: addDays(D, -30), needsDate: false, dateType: "none" }),
      makeLot("dated", { createdOn: addDays(D, -30), expiresOn: "2028-01-01" }),
    ];
    const cs = only(evaluate(makeState({ lots }), D), "NO_DATE");
    expect(cs.map((c) => c.subjectId)).toEqual(["old"]);
    expect(cs[0]).toMatchObject({ threshold: "nodate", severity: "low", channel: "digest" });
    expect(cs[0].message).toBe("Konum: Mutfak dolabı. Tur modunda tamamlayın.");
    expect(cs[0].payload.daysWithoutDate).toBe(7);
  });
});
