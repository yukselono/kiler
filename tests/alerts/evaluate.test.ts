import { describe, expect, it } from "vitest";
import { evaluate } from "@/lib/alerts/evaluate";
import { ALERT_RULES, SEVERITY_RANK, type AlertState } from "@/lib/alerts/types";
import { LOC, makeLot, makePerson, makeState, shuffled } from "./helpers";

/** Her kuralı en az bir kez tetikleyen bir hane (2026-10-15: kış hazırlığı günü). */
function richState(): AlertState {
  return makeState({
    people: [makePerson("baby", "2026-04-15", { usesDiapers: true }), makePerson("anne", "1966-10-01")],
    lots: [
      makeLot("tuna", { expiresOn: "2026-10-25", locationId: LOC.stairs.id }),
      makeLot("milk", { name: "UHT süt", dateType: "STT", expiresOn: "2026-10-10", locationId: LOC.kitchen.id }),
      makeLot("oats", { name: "Yulaf", dateType: "TETT", expiresOn: "2026-10-01" }),
      makeLot("battery", { name: "Pil AA", dateType: "SKT", expiresOn: "2026-09-30" }),
      makeLot("bulk", { name: "Makarna", quantity: 40, expiresOn: "2027-06-30" }),
      makeLot("undated", { name: "Bulgur", createdOn: "2026-09-01" }),
      makeLot("tin", { name: "Nohut konservesi", locationId: LOC.balcony.id, sensitivities: ["freeze_damage", "heavy"], expiresOn: "2028-01-01" }),
      makeLot("lighter", { name: "Çakmak", locationId: LOC.stairs.id, sensitivities: ["hazard_child"], expiresOn: "2030-01-01" }),
      makeLot("water", { name: "İçme suyu", locationId: LOC.balcony.id, sensitivities: ["sunlight_sensitive"], expiresOn: "2028-01-01" }),
    ],
    stockLines: [
      { planId: "bag", planName: "Çanta", slug: "fener", name: "Fener", priority: "kritik", quantity: 1, current: 0, unit: "adet", ratio: 0, evacuation: true, atHome: true },
      { planId: "p", planName: "Ev — 14 gün", slug: "icme-suyu", name: "İçme suyu", priority: "kritik", quantity: 105, current: 20, unit: "L", ratio: 20 / 105 },
      { planId: "p", planName: "Ev — 14 gün", slug: "radyo", name: "Radyo", priority: "onemli", quantity: 1, current: 0, unit: "adet", ratio: 0 },
    ],
    checks: [{ id: "chk", kind: "sensor_test", label: "CO dedektörü testi", nextDueOn: "2026-10-01", lastDoneOn: "2026-09-01" }],
    orderLines: [
      { id: "ol", orderId: "o", title: "Kafa lambası", eta: "2026-10-15", receivedOn: null, orderStatus: "shipped", site: "Bauhaus", orderNo: "B-1" },
    ],
    // Hava uyarıları: don + fırtına (bugün), aşırı sıcak (yarın; gerçekçi değil ama tüm kurallar için)
    quakes: [{ id: "afad:1", source: "afad", occurredAt: "2026-10-14T21:00:00.000Z", magnitude: 5.1, distanceKm: 40, depthKm: 8, place: "Merkez (Bolu)" }],
    weather: {
      place: "Ankara",
      days: [
        { date: "2026-10-15", tMin: -2, tMax: 8, windMax: 72, precip: 4 },
        { date: "2026-10-16", tMin: 12, tMax: 34, windMax: 10, precip: 0 },
      ],
    },
  });
}

describe("evaluate", () => {
  const today = "2026-10-15";

  it("tüm kurallar çalışır", () => {
    const rules = new Set(evaluate(richState(), today).map((c) => c.rule));
    expect([...rules].sort()).toEqual(ALERT_RULES.filter((r) => r !== "SEASON_SUMMER").sort());
  });

  it("deterministik: aynı girdi aynı çıktı; girdi dizilerinin sırası sonucu değiştirmez", () => {
    const a = evaluate(richState(), today);
    const b = evaluate(richState(), today);
    expect(b).toStrictEqual(a);

    const s = richState();
    const mixed: AlertState = {
      ...s,
      people: shuffled(s.people, 3),
      lots: shuffled(s.lots, 5),
      locations: shuffled(s.locations, 11),
      stockLines: shuffled(s.stockLines, 13),
    };
    expect(evaluate(mixed, today)).toStrictEqual(a);
  });

  it("önem, sonra SPEC §7.1 kural sırası, sonra nesne kimliğine göre sıralı; anahtarlar benzersiz", () => {
    const cs = evaluate(richState(), today);
    for (let i = 1; i < cs.length; i++) {
      const prev = cs[i - 1];
      const cur = cs[i];
      const order =
        SEVERITY_RANK[prev.severity] - SEVERITY_RANK[cur.severity] ||
        ALERT_RULES.indexOf(prev.rule) - ALERT_RULES.indexOf(cur.rule);
      expect(order).toBeLessThanOrEqual(0);
    }
    expect(cs[0].severity).toBe("critical");
    const keys = cs.map((c) => `${c.rule}|${c.subjectType}|${c.subjectId}|${c.threshold}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("adaylar JSON'a kayıpsız çevrilir (Date / undefined yok)", () => {
    for (const c of evaluate(richState(), today)) {
      expect(JSON.parse(JSON.stringify(c))).toStrictEqual(c);
    }
  });

  it("geçersiz gün hata verir; boş hane uyarı üretmez", () => {
    expect(() => evaluate(richState(), "15.10.2026")).toThrow(/geçersiz gün/);
    expect(evaluate(makeState({ locations: [] }), "2026-12-09")).toEqual([]);
  });

  it("eksik mevsim ayarı varsayılana döner", () => {
    const s = makeState({ household: { seasonWinterStart: "", seasonSummerStart: "bozuk", timezone: "Europe/Istanbul" } });
    expect(evaluate(s, today).map((c) => c.rule)).toEqual(["SEASON_WINTER"]);
  });
});
