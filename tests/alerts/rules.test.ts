import { describe, expect, it } from "vitest";
import { evaluate } from "@/lib/alerts/evaluate";
import { instantDecision, notBeforeToDate } from "@/lib/alerts/schedule";
import type { AlertCheck, AlertOrderLine, AlertStockLine } from "@/lib/alerts/types";
import { resolveNotify } from "@/lib/notify";
import { LOC, TZ, makeLot, makePerson, makeState, only } from "./helpers";

const TODAY = "2026-12-09";

describe("MISSING_CRITICAL ve BELOW_TARGET", () => {
  const line = (slug: string, priority: AlertStockLine["priority"], current: number, quantity = 100): AlertStockLine => ({
    planId: "plan-1",
    planName: "Ev — 14 gün",
    slug,
    name: slug,
    priority,
    quantity,
    current,
    unit: "L",
    ratio: Math.min(1, current / quantity),
  });

  it("kritik kalem hedefin altında → yüksek, anlık, eşik '100', nesne plan:kalem", () => {
    const cs = evaluate(makeState({ stockLines: [line("icme-suyu", "kritik", 52.5, 105), line("co-dedektoru", "kritik", 2, 2)] }), TODAY);
    expect(cs).toHaveLength(1);
    expect(cs[0]).toMatchObject({
      rule: "MISSING_CRITICAL",
      subjectType: "target",
      subjectId: "plan-1:icme-suyu",
      threshold: "100",
      severity: "high",
      channel: "instant",
      title: "Kritik eksik: icme-suyu",
    });
    expect(cs[0].message).toBe("Hedef 105 L, mevcut 52,5 L, eksik 52,5 L (Ev — 14 gün).");
    expect(only(cs, "MISSING_CRITICAL")[0].payload).toMatchObject({ gap: 52.5, percent: 50, thresholdPercent: 100 });
  });

  it("yeni hanede kritik eksik kuruluştan sonraki 3. gün 08:00'e kadar bekletilir; özet uyarıları beklemez", () => {
    const state = (createdOn: string | null) =>
      makeState({
        household: { seasonWinterStart: "10-15", seasonSummerStart: "05-15", timezone: TZ, createdOn },
        stockLines: [line("icme-suyu", "kritik", 0), line("a", "onemli", 0)],
      });
    const nb = (createdOn: string | null, today = TODAY) => evaluate(state(createdOn), today).map((c) => [c.rule, c.notBefore ?? null]);
    expect(nb("2026-12-09")).toEqual([
      ["MISSING_CRITICAL", { date: "2026-12-12", hour: 8 }],
      ["BELOW_TARGET", null],
    ]);
    expect(nb("2026-12-07")[0]).toEqual(["MISSING_CRITICAL", { date: "2026-12-10", hour: 8 }]);
    // 3 gün geçti, kuruluş günü bilinmiyor ya da bugünden sonra (saat farkı): bekletme yok
    expect(nb("2026-12-06")[0]).toEqual(["MISSING_CRITICAL", null]);
    expect(nb(null)[0]).toEqual(["MISSING_CRITICAL", null]);
    expect(nb("2026-12-10")[0]).toEqual(["MISSING_CRITICAL", null]);
  });

  it("önemli / iyi olur kalem %80'in altında → düşük, özet; doktora sor kalemi uyarı üretmez", () => {
    const cs = evaluate(
      makeState({
        stockLines: [
          line("a", "onemli", 50),
          line("b", "onemli", 85),
          line("c", "iyi", 79.9),
          line("d", "iyi", 80),
          line("e", "doktora", 0),
          line("f", "onemli", 0, 0),
        ],
      }),
      TODAY,
    );
    expect(cs.map((c) => [c.rule, c.subjectId, c.threshold, c.severity, c.channel])).toEqual([
      ["BELOW_TARGET", "plan-1:a", "80", "low", "digest"],
      ["BELOW_TARGET", "plan-1:c", "80", "low", "digest"],
    ]);
    expect(cs[1].message).toBe("Karşılanma %79: 79,9 / 100 L (Ev — 14 gün).");
  });

  it("çantada eksik ama evde olanlar tek uyarıda toplanır; evde de olmayan ayrı kalır", () => {
    const bag = (slug: string, priority: AlertStockLine["priority"], atHome: boolean): AlertStockLine => ({ ...line(slug, priority, 0), planId: "bag", planName: "Acil çanta — 72 saat", evacuation: true, atHome });
    const cs = evaluate(makeState({ stockLines: [bag("fener", "kritik", true), bag("çorap", "onemli", true), bag("radyo", "kritik", false), bag("ilaç", "doktora", true)] }), TODAY);
    expect(cs.map((c) => [c.rule, c.subjectId, c.severity, c.channel, c.title])).toEqual([
      ["MISSING_CRITICAL", "bag:radyo", "high", "instant", "Çantada kritik eksik: radyo"],
      ["BAG_PACK", "bag:bag", "medium", "digest", "Acil çantaya koyun: 2 kalem evde var"],
    ]);
    expect(cs[1].message).toBe("çorap, fener (Acil çanta — 72 saat).");
    expect(evaluate(makeState({ stockLines: [bag("fener", "kritik", true)] }), TODAY)[0].title).toBe("Acil çantaya koyun: fener");
    // Çantaya konunca uyarı da biter
    expect(evaluate(makeState({ stockLines: [{ ...bag("fener", "kritik", false), current: 100, ratio: 1 }] }), TODAY)).toEqual([]);
  });

  it("oran verilmemişse (NaN) current / quantity'den hesaplanır", () => {
    const cs = evaluate(makeState({ stockLines: [{ ...line("x", "kritik", 10), ratio: Number.NaN }] }), TODAY);
    expect(only(cs, "MISSING_CRITICAL")[0].payload.ratio).toBe(0.1);
  });
});

describe("CHECK_DUE", () => {
  const check = (id: string, nextDueOn: string | null, over: Partial<AlertCheck> = {}): AlertCheck => ({
    id,
    kind: "recharge",
    label: "Powerbank şarjı",
    nextDueOn,
    lastDoneOn: "2026-09-09",
    ...over,
  });

  it("zamanı gelen kontrol → orta, özet, eşik = son tarih; lot etkin değilse atlanır", () => {
    const lots = [
      makeLot("pb", { name: "Powerbank", status: "active", locationId: LOC.study.id }),
      makeLot("eski", { name: "Eski powerbank", status: "discarded" }),
    ];
    const checks = [
      check("c1", "2026-12-07", { lotId: "pb" }),
      check("c2", "2026-12-10"),
      check("c3", "2026-12-01", { lotId: "eski" }),
      check("c4", "2026-12-01", { lotId: "silinmis" }),
      check("c5", null),
      check("c6", TODAY, { kind: "sensor_test", label: "CO dedektörü testi", lastDoneOn: null }),
    ];
    const cs = only(evaluate(makeState({ lots, checks }), TODAY), "CHECK_DUE");
    expect(cs.map((c) => [c.subjectId, c.threshold, c.severity, c.channel])).toEqual([
      ["c1", "2026-12-07", "medium", "digest"],
      ["c6", TODAY, "medium", "digest"],
    ]);
    expect(cs[0].title).toBe("Bakım zamanı: Powerbank şarjı");
    expect(cs[0].message).toBe("Son gün 7 Ara 2026, 2 gün gecikti · son yapılan 9 Eyl 2026 · Çalışma odası.");
    expect(cs[0].payload).toMatchObject({ daysOverdue: 2, locationName: "Çalışma odası", lot: { lotId: "pb" } });
    expect(cs[1].message).toBe("Son gün bugün (9 Ara 2026).");
  });
});

describe("CHILD_REACH", () => {
  const hazardous = [
    makeLot("cakmak-merdiven", { name: "Çakmak", locationId: LOC.stairs.id, sensitivities: ["hazard_child"] }),
    makeLot("ilac-mutfak", { name: "Ateş düşürücü", locationId: LOC.kitchen.id, sensitivities: ["hazard_child"] }),
    makeLot("su-merdiven", { name: "İçme suyu", locationId: LOC.stairs.id, sensitivities: ["heavy"] }),
    makeLot("camasir-tuketildi", { name: "Çamaşır suyu", status: "consumed", locationId: LOC.stairs.id, sensitivities: ["hazard_child"] }),
  ];

  it("6+ aylık çocuk varsa yere yakın, kilitsiz konumdaki tehlikeli ürün → yüksek, anlık, 'once'", () => {
    const state = makeState({ lots: hazardous, people: [makePerson("baby", "2026-06-01"), makePerson("anne", "1990-05-01")] });
    const cs = only(evaluate(state, TODAY), "CHILD_REACH");
    expect(cs).toHaveLength(1);
    expect(cs[0]).toMatchObject({
      subjectType: "lot",
      subjectId: "cakmak-merdiven",
      threshold: "once",
      severity: "high",
      channel: "instant",
      title: "Çakmak: çocuğun erişebileceği yerde",
    });
    expect(cs[0].payload.children).toEqual([{ personId: "baby", nickname: "Bebek", ageMonths: 6 }]);
  });

  it("çocuk kilidi varsa, çocuk 6 aydan küçükse ya da 10 yaşından büyükse uyarı yok", () => {
    const locked = makeState({
      lots: hazardous,
      people: [makePerson("baby", "2026-06-01")],
      locations: Object.values(LOC).map((l) => (l.id === LOC.stairs.id ? { ...l, childLock: true } : l)),
    });
    expect(only(evaluate(locked, TODAY), "CHILD_REACH")).toEqual([]);
    expect(only(evaluate(makeState({ lots: hazardous, people: [makePerson("baby", "2026-07-01")] }), TODAY), "CHILD_REACH")).toEqual([]);
    expect(only(evaluate(makeState({ lots: hazardous, people: [makePerson("cocuk", "2016-12-09")] }), TODAY), "CHILD_REACH")).toEqual([]);
    expect(only(evaluate(makeState({ lots: hazardous, people: [makePerson("cocuk", "2016-12-10")] }), TODAY), "CHILD_REACH")).toHaveLength(1);
  });
});

describe("ORDER_DUE", () => {
  const line = (id: string, over: Partial<AlertOrderLine> = {}): AlertOrderLine => ({
    id,
    orderId: "o1",
    title: "Damla su 5 L × 6",
    eta: TODAY,
    receivedOn: null,
    orderStatus: "shipped",
    site: "Migros",
    orderNo: "MG-123",
    ...over,
  });

  it("bugün teslim günü → düşük, anlık, eşik = teslim günü, 18:00'den önce gönderilmez", () => {
    const lines = [
      line("ok"),
      line("received", { receivedOn: TODAY }),
      line("delivered", { orderStatus: "delivered" }),
      line("cancelled", { orderStatus: "cancelled" }),
      line("tomorrow", { eta: "2026-12-10" }),
      line("yesterday", { eta: "2026-12-08" }),
      line("noeta", { eta: null }),
    ];
    const cs = only(evaluate(makeState({ orderLines: lines }), TODAY), "ORDER_DUE");
    expect(cs).toHaveLength(1);
    const [c] = cs;
    expect(c).toMatchObject({
      subjectType: "order",
      subjectId: "o1",
      threshold: TODAY,
      severity: "low",
      channel: "instant",
      notBefore: { date: TODAY, hour: 18 },
      title: "Sipariş bugün geliyor: Damla su 5 L × 6",
    });
    expect(c.message).toBe("Migros, sipariş no MG-123. Sipariş geldi mi? Teslim aldıysanız tarihleri girip stoğa ekleyin.");

    const at18 = notBeforeToDate(c.notBefore!, TZ);
    expect(at18.toISOString()).toBe("2026-12-09T15:00:00.000Z");

    const settings = resolveNotify();
    // 08:00 TR günlük iş: 18:00'e kadar bekle
    expect(instantDecision(c, settings, new Date("2026-12-09T05:00:00Z"), TZ)).toEqual({
      action: "wait",
      until: new Date("2026-12-09T15:00:00Z"),
      reason: "not_before",
    });
    expect(instantDecision(c, settings, new Date("2026-12-09T14:59:59Z"), TZ).action).toBe("wait");
    expect(instantDecision(c, settings, new Date("2026-12-09T15:00:00Z"), TZ)).toEqual({ action: "send" });
    expect(instantDecision(c, settings, new Date("2026-12-09T18:59:00Z"), TZ)).toEqual({ action: "send" }); // 21:59
  });

  it("aynı siparişin satırları tek uyarıda toplanır; farklı sipariş ayrı uyarı", () => {
    const lines = [
      line("a1", { title: "Su 5 L" }),
      line("a2", { title: "Konserve" }),
      line("a3", { title: "Pil AA", receivedOn: TODAY }),
      line("b1", { orderId: "o2", site: "Trendyol", orderNo: null, title: "Powerbank" }),
    ];
    const cs = only(evaluate(makeState({ orderLines: lines }), TODAY), "ORDER_DUE");
    expect(cs).toHaveLength(2);
    const [o1, o2] = cs;
    expect(o1).toMatchObject({
      subjectType: "order",
      subjectId: "o1",
      title: "Sipariş bugün geliyor: Migros #MG-123 (2 kalem)",
      payload: { lineIds: ["a1", "a2"], titles: ["Su 5 L", "Konserve"] },
    });
    expect(o1.message).toBe(
      "Migros, sipariş no MG-123. Kalemler: Su 5 L, Konserve. Sipariş geldi mi? Teslim aldıysanız tarihleri girip stoğa ekleyin.",
    );
    expect(o2).toMatchObject({ subjectId: "o2", title: "Sipariş bugün geliyor: Powerbank" });
  });
});
