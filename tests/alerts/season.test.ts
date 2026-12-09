import { describe, expect, it } from "vitest";
import { reconcile } from "@/lib/alerts/dedupe";
import { evaluate } from "@/lib/alerts/evaluate";
import { LOC, makeLot, makePerson, makeState, only } from "./helpers";

/* Kış hazırlığı fikstürü: balkon donuyor (−4 °C), teras bilinmiyor/ısıtılmıyor, merdiven altı ve çalışma odası ısıtılıyor */
const winterLots = [
  makeLot("konserve-balkon", { name: "Nohut konservesi", locationId: LOC.balcony.id, sensitivities: ["freeze_damage", "heavy"] }),
  makeLot("kavanoz-balkon", { name: "Domates salçası (cam)", locationId: LOC.balcony.id, sensitivities: ["glass_crack", "freeze_damage", "heavy"] }),
  makeLot("kartus-balkon", { name: "Gaz kartuşu", dateType: "SKT", locationId: LOC.balcony.id, sensitivities: ["heat_sensitive", "cold_performance", "hazard_child", "odor_source"], maxStorageC: 50 }),
  makeLot("mendil-teras", { name: "Islak mendil", locationId: LOC.terrace.id, sensitivities: ["freeze_damage"] }),
  makeLot("su-merdiven", { name: "İçme suyu 5 L", locationId: LOC.stairs.id, sensitivities: ["freeze_damage", "sunlight_sensitive", "odor_absorbing", "heavy"] }),
  makeLot("su-calisma", { name: "İçme suyu 1,5 L", locationId: LOC.study.id, sensitivities: ["freeze_damage"] }),
  makeLot("pirinc-balkon", { name: "Pirinç", locationId: LOC.balcony.id, sensitivities: ["humidity_sensitive"] }),
  makeLot("tuketilmis-balkon", { name: "Eski konserve", status: "consumed", locationId: LOC.balcony.id, sensitivities: ["freeze_damage"] }),
];

describe("AC-ALR-02: 15 Ekim kış hazırlığı", () => {
  it("winterMinC < 0 konumdaki freeze_damage lotlarını listeler, ısıtılan konumdakileri listelemez", () => {
    const cs = only(evaluate(makeState({ lots: winterLots }), "2026-10-15"), "SEASON_WINTER");
    expect(cs).toHaveLength(1);
    const [c] = cs;
    expect(c).toMatchObject({
      subjectType: "household",
      subjectId: "household",
      threshold: "2026",
      severity: "high",
      channel: "instant",
      title: "Kış hazırlığı zamanı",
    });
    expect(c.payload).toMatchObject({ season: "winter", year: 2026, startDate: "2026-10-15", windowEnd: "2026-11-14" });

    const listed = c.payload.items.map((i) => i.lot.lotId);
    // winterMinC < 0 konumdaki donmaya hassas lotlar
    expect(listed).toEqual(expect.arrayContaining(["konserve-balkon", "kavanoz-balkon"]));
    const freezeLots = c.payload.items.filter((i) => i.risks.some((r) => r.kind === "freeze_damage")).map((i) => i.lot.lotId);
    expect(freezeLots.sort()).toEqual(["kavanoz-balkon", "konserve-balkon"]);
    // ısıtılan konumdakiler (merdiven altı 14 °C, çalışma odası bilinmiyor ama ısıtılıyor) listelenmez
    expect(listed).not.toContain("su-merdiven");
    expect(listed).not.toContain("su-calisma");
    for (const i of c.payload.items) expect([LOC.stairs.id, LOC.study.id, LOC.kitchen.id]).not.toContain(i.lot.locationId);
    // tüketilmiş lot ve donmaya hassas olmayan lot listelenmez
    expect(listed).not.toContain("tuketilmis-balkon");
    expect(listed).not.toContain("pirinc-balkon");

    // cam kavanoz: "kavanoz çatlayabilir"; gaz kartuşu: soğukta performans; teras: donma testi
    const byId = Object.fromEntries(c.payload.items.map((i) => [i.lot.lotId, i]));
    expect(byId["kavanoz-balkon"].risks[0].message).toContain("Kavanoz çatlayabilir");
    expect(byId["kartus-balkon"].risks.map((r) => r.kind)).toEqual(["cold_performance"]);
    expect(byId["mendil-teras"].risks.map((r) => r.kind)).toEqual(["freeze_unknown"]);
    // yüksek önemli riskler önce
    expect(c.payload.items[0].risks[0].severity).toBe("high");
    expect(c.payload.items[0].lot.line).toContain("Kapalı balkon dolabı");

    expect(c.payload.unknownLocations).toEqual([
      expect.objectContaining({ locationId: LOC.terrace.id, locationName: "Açık balkon", sensitiveLotCount: 1 }),
    ]);
    expect(c.payload.checklist.map((x) => x.key)).toEqual(["move_inside", "freeze_test", "co_detector", "bedding", "gas_inside"]);
    expect(c.message).toBe(
      "Donmaya ya da soğuğa hassas 4 ürün riskli konumda. 1 konumda donma testi gerekli. Kontrol listesini gözden geçirin.",
    );
  });

  it("0–3 yaş çocuk varsa bebek TOG tulumu maddesi eklenir", () => {
    const state = makeState({ people: [makePerson("baby", "2026-06-01")] });
    const [c] = only(evaluate(state, "2026-10-15"), "SEASON_WINTER");
    expect(c.payload.checklist.map((x) => x.key)).toContain("baby_tog");
  });

  it("pencere: hazırlık günü dahil, +30 gün hariç; hane tarihi değiştirilebilir", () => {
    const has = (day: string, over = {}) => only(evaluate(makeState(over), day), "SEASON_WINTER").length > 0;
    expect(has("2026-10-14")).toBe(false);
    expect(has("2026-10-15")).toBe(true);
    expect(has("2026-11-13")).toBe(true);
    expect(has("2026-11-14")).toBe(false);

    const late = { household: { seasonWinterStart: "11-01", seasonSummerStart: "05-15", timezone: "Europe/Istanbul" } };
    expect(has("2026-10-15", late)).toBe(false);
    expect(has("2026-11-01", late)).toBe(true);

    // yılı aşan pencere: 20 Aralık hazırlığı Ocak'ta hâlâ açık, eşik hazırlık yılı
    const dec = { household: { seasonWinterStart: "12-20", seasonSummerStart: "05-15", timezone: "Europe/Istanbul" } };
    const [c] = only(evaluate(makeState(dec), "2027-01-05"), "SEASON_WINTER");
    expect(c.threshold).toBe("2026");
  });

  it("pencere bitince aday düşer ve reconcile kış uyarısını çözer; ertesi yıl yeni eşik", () => {
    const state = makeState({ lots: winterLots });
    const open = evaluate(state, "2026-10-15");
    const existing = [{ id: "w", rule: "SEASON_WINTER", subjectType: "household", subjectId: "household", threshold: "2026", state: "notified" as const }];
    expect(reconcile(existing, open, new Date("2026-10-15T05:00:00Z")).touch).toHaveLength(1);
    expect(reconcile(existing, evaluate(state, "2026-11-14"), new Date("2026-11-14T05:00:00Z")).resolve).toEqual(existing);
    const next = only(evaluate(state, "2027-10-15"), "SEASON_WINTER");
    expect(next.map((c) => c.threshold)).toEqual(["2027"]);
  });
});

describe("SEASON_SUMMER: 15 Mayıs yaz hazırlığı", () => {
  it("ısıya hassas lotlar (summerMaxC > maxStorageC) ve güneş alan konumdaki güneşe hassas lotlar", () => {
    const lots = [
      makeLot("fistik-balkon", { name: "Fıstık ezmesi", locationId: LOC.balcony.id, sensitivities: ["heat_sensitive"], maxStorageC: 30 }),
      makeLot("konserve-mutfak", { name: "Hazır yemek", locationId: LOC.kitchen.id, sensitivities: ["heat_sensitive"], maxStorageC: 29 }),
      makeLot("su-balkon", { name: "İçme suyu", locationId: LOC.balcony.id, sensitivities: ["sunlight_sensitive", "freeze_damage"] }),
      makeLot("su-merdiven", { name: "İçme suyu", locationId: LOC.stairs.id, sensitivities: ["sunlight_sensitive"] }),
    ];
    const [c] = only(evaluate(makeState({ lots }), "2027-05-15"), "SEASON_SUMMER");
    expect(c).toMatchObject({ threshold: "2027", severity: "high", channel: "instant", title: "Yaz hazırlığı zamanı" });
    expect(c.payload.items.map((i) => [i.lot.lotId, i.risks.map((r) => r.kind)])).toEqual([
      ["fistik-balkon", ["heat_sensitive"]],
      ["su-balkon", ["sunlight_sensitive"]],
    ]);
    expect(c.payload.unknownLocations).toEqual([]);
    expect(c.payload.checklist.map((x) => x.key)).toEqual(["move_cool", "rancidity", "water_sun", "water_heat"]);
    expect(c.payload.checklist[3].text).toContain("×1,5");
    // yazın kış uyarısı yok
    expect(only(evaluate(makeState({ lots }), "2027-05-15"), "SEASON_WINTER")).toEqual([]);
  });
});

describe("LOCATION_RISK", () => {
  const tin = (id: string, locationId: string) =>
    makeLot(id, { name: "Nohut konservesi", locationId, sensitivities: ["freeze_damage"] });

  it("donma: balkon (−4 °C) → yüksek, anlık; ısıtılan konum → uyarı yok", () => {
    const state = makeState({ lots: [tin("balkon", LOC.balcony.id), tin("merdiven", LOC.stairs.id), tin("calisma", LOC.study.id)] });
    const cs = only(evaluate(state, "2026-12-01"), "LOCATION_RISK");
    expect(cs).toHaveLength(1);
    expect(cs[0]).toMatchObject({
      subjectType: "lot",
      subjectId: "balkon",
      threshold: "winter-2026:freeze_damage",
      severity: "high",
      channel: "instant",
      title: "Nohut konservesi: donma riski",
    });
    expect(cs[0].payload).toMatchObject({ locationId: LOC.balcony.id, season: "winter", seasonYear: 2026 });
    expect(cs[0].message).toMatch(/^Kapalı balkon dolabı: /);
  });

  it("kış penceresi Ocak–Mart'ta aynı eşikle sürer, geçiş döneminde mevsimsel risk yok, ertesi kış yeni eşik", () => {
    const state = makeState({ lots: [tin("balkon", LOC.balcony.id)] });
    const thresholds = (day: string) => only(evaluate(state, day), "LOCATION_RISK").map((c) => c.threshold);
    expect(thresholds("2026-10-14")).toEqual([]);
    expect(thresholds("2026-10-15")).toEqual(["winter-2026:freeze_damage"]);
    expect(thresholds("2027-02-01")).toEqual(["winter-2026:freeze_damage"]);
    expect(thresholds("2027-03-31")).toEqual(["winter-2026:freeze_damage"]);
    expect(thresholds("2027-04-15")).toEqual([]);
    expect(thresholds("2027-10-20")).toEqual(["winter-2027:freeze_damage"]);
  });

  it("sıcaklığı bilinmeyen ısıtılmayan konum → orta, özet; ölçüm < 0 girilince yeni (anlık) anahtar", () => {
    const lot = makeLot("mendil", { name: "Islak mendil", locationId: LOC.terrace.id, sensitivities: ["freeze_damage"] });
    const before = only(evaluate(makeState({ lots: [lot] }), "2026-12-01"), "LOCATION_RISK");
    expect(before).toEqual([
      expect.objectContaining({ threshold: "winter-2026:freeze_unknown", severity: "medium", channel: "digest" }),
    ]);

    const measured = makeState({
      lots: [lot],
      locations: Object.values(LOC).map((l) => (l.id === LOC.terrace.id ? { ...l, winterMinC: -2 } : l)),
    });
    const after = only(evaluate(measured, "2026-12-02"), "LOCATION_RISK");
    expect(after.map((c) => [c.threshold, c.severity, c.channel])).toEqual([["winter-2026:freeze_damage", "high", "instant"]]);

    const existing = [{ id: "a1", rule: "LOCATION_RISK", subjectType: "lot", subjectId: "mendil", threshold: "winter-2026:freeze_unknown", state: "notified" as const }];
    const r = reconcile(existing, after, new Date("2026-12-02T05:00:00Z"));
    expect(r.create.map((c) => c.threshold)).toEqual(["winter-2026:freeze_damage"]);
    expect(r.resolve.map((a) => a.id)).toEqual(["a1"]);
  });

  it("yaz: ısıya hassas ürün sıcak konumda → yüksek, anlık", () => {
    const lot = makeLot("fistik", { name: "Fıstık ezmesi", locationId: LOC.balcony.id, sensitivities: ["heat_sensitive"], maxStorageC: 30 });
    const cs = only(evaluate(makeState({ lots: [lot] }), "2027-07-01"), "LOCATION_RISK");
    expect(cs.map((c) => [c.threshold, c.severity, c.channel])).toEqual([["summer-2027:heat_sensitive", "high", "instant"]]);
    expect(only(evaluate(makeState({ lots: [lot] }), "2027-10-01"), "LOCATION_RISK")).toEqual([]);
  });

  it("mevsimsel olmayan riskler her mevsim, özet kanalında, eşik = tür", () => {
    const lots = [
      makeLot("su", { name: "İçme suyu", locationId: LOC.balcony.id, sensitivities: ["sunlight_sensitive", "odor_absorbing"] }),
      makeLot("camasir", { name: "Kokusuz çamaşır suyu", locationId: LOC.balcony.id, sensitivities: ["hazard_child", "odor_source"] }),
      makeLot("kavanoz", { name: "Bal (cam)", locationId: LOC.kitchenHigh.id, sensitivities: ["heavy"] }),
      makeLot("pirinc", { name: "Pirinç", locationId: LOC.cellar.id, sensitivities: ["humidity_sensitive"] }),
      makeLot("kendi", { name: "Karışık", locationId: LOC.kitchen.id, sensitivities: ["odor_absorbing", "odor_source"] }),
    ];
    const cs = only(evaluate(makeState({ lots }), "2027-04-20"), "LOCATION_RISK");
    expect(cs.map((c) => [c.subjectId, c.threshold, c.severity, c.channel])).toEqual([
      ["su", "odor_absorbing", "medium", "digest"],
      ["su", "sunlight_sensitive", "medium", "digest"],
      ["kavanoz", "heavy", "low", "digest"],
      ["pirinc", "humidity_sensitive", "low", "digest"],
    ]);
    const odor = cs.find((c) => c.threshold === "odor_absorbing")!;
    expect(odor.message).toContain("Kokusuz çamaşır suyu");
    expect(odor.payload).toMatchObject({ season: null, seasonYear: null });
  });
});
