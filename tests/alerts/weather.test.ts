import { describe, expect, it } from "vitest";
import { evaluate } from "@/lib/alerts/evaluate";
import type { AlertWeatherDay } from "@/lib/alerts/types";
import { LOC, makeLot, makeState, only } from "./helpers";

const today = "2026-12-09";
const day = (date: string, over: Partial<AlertWeatherDay> = {}): AlertWeatherDay => ({ date, tMin: 4, tMax: 12, windMax: 20, precip: 0, ...over });
const weather = (...days: AlertWeatherDay[]) => ({ place: "Ankara", days });

const lots = [
  makeLot("water-balcony", { slug: "icme-suyu", name: "İçme suyu", category: "Su", unit: "L", locationId: LOC.balcony.id }),
  makeLot("water-kitchen", { slug: "icme-suyu", name: "İçme suyu", category: "Su", unit: "L", locationId: LOC.kitchen.id }),
  makeLot("jar", { name: "Turşu", locationId: LOC.terrace.id, sensitivities: ["glass_crack"] }),
  makeLot("meds", { slug: "duzenli-ilac-yedegi", name: "Düzenli ilaç", category: "Sağlık", locationId: LOC.balcony.id }),
  makeLot("pb", { slug: "powerbank", name: "Powerbank", category: "Enerji", locationId: LOC.study.id, sensitivities: ["heat_sensitive"] }),
  makeLot("car", { slug: "pil-aa", name: "Pil AA", category: "Enerji", locationName: "Araç bagajı", sensitivities: ["heat_sensitive"] }),
];

describe("hava uyarıları", () => {
  it("tahmin yoksa ya da pencere dışındaysa uyarı yok", () => {
    expect(evaluate(makeState({ lots }), today).filter((c) => c.rule.endsWith("_FORECAST"))).toEqual([]);
    const later = makeState({ lots, weather: weather(day("2026-12-12", { tMin: -10 }), day("2026-12-08", { tMin: -10 })) });
    expect(only(evaluate(later, today), "FROST_FORECAST")).toEqual([]);
  });

  it("don: dış / ısıtılmayan konumdaki su ve cam kaplar; tarih ve en düşük sıcaklık mesajda", () => {
    const s = makeState({ lots, weather: weather(day("2026-12-09"), day("2026-12-10", { tMin: -3 }), day("2026-12-11", { tMin: -1 })) });
    const [c] = only(evaluate(s, today), "FROST_FORECAST");
    expect(c).toMatchObject({ subjectType: "household", subjectId: "household", threshold: "0C", severity: "high", channel: "instant" });
    expect(c.title).toBe("Don bekleniyor (10 Ara 2026)");
    expect(c.message).toContain("10 Ara 2026 tarihinden itibaren 2 gün en düşük -3 °C bekleniyor.");
    expect(c.payload.items.map((i) => i.lot.lotId).sort()).toEqual(["jar", "water-balcony"]);
    expect(c.payload.days.map((d) => d.date)).toEqual(["2026-12-10", "2026-12-11"]);
    expect(c.payload.extreme).toBe(-3);
    expect(c.payload.place).toBe("Ankara");
    expect(c.payload.advice.join(" ")).not.toContain("boru");
  });

  it("don: riskli ürün yoksa orta önem ve yalnızca özet; −5 °C ve altı boru uyarısıyla anlık", () => {
    const mild = makeState({ lots: [lots[1]], weather: weather(day(today, { tMin: -1 })) });
    expect(only(evaluate(mild, today), "FROST_FORECAST")[0]).toMatchObject({ severity: "medium", channel: "digest" });
    const hard = makeState({ lots: [lots[1]], weather: weather(day(today, { tMin: -7 })) });
    const [c] = only(evaluate(hard, today), "FROST_FORECAST");
    expect(c).toMatchObject({ severity: "high", channel: "instant" });
    expect(c.payload.advice.join(" ")).toContain("su borularını");
    expect(c.message).toContain("9 Ara 2026 günü en düşük -7 °C");
  });

  it("sıcak: güneş alan / dış konumdaki ilaç, ısıya hassas ürün ve su", () => {
    const s = makeState({ lots, weather: weather(day(today, { tMax: 31 }), day("2026-12-10", { tMax: 36 })) });
    const [c] = only(evaluate(s, today), "HEAT_FORECAST");
    expect(c).toMatchObject({ threshold: "33C", severity: "high", channel: "instant" });
    expect(c.title).toBe("Aşırı sıcak bekleniyor (10 Ara 2026)");
    const reasons = Object.fromEntries(c.payload.items.map((i) => [i.lot.lotId, i.reason]));
    expect(Object.keys(reasons).sort()).toEqual(["car", "meds", "water-balcony"]);
    expect(reasons.meds).toContain("25 °C");
    expect(c.message).toContain("en yüksek 36 °C");
  });

  it("fırtına: rüzgâr ya da yağış eşiği; powerbank listelenir, her zaman anlık", () => {
    const windy = makeState({ lots, weather: weather(day("2026-12-10", { windMax: 64.6 })) });
    const [w] = only(evaluate(windy, today), "STORM_FORECAST");
    expect(w).toMatchObject({ threshold: "storm", severity: "high", channel: "instant" });
    expect(w.title).toBe("Kuvvetli rüzgâr bekleniyor (10 Ara 2026)");
    expect(w.message).toContain("rüzgâr 65 km/sa");
    expect(w.payload.items.map((i) => [i.lot.lotId, i.reason])).toEqual([["pb", "Tam şarj edin."]]);

    const rainy = makeState({ lots: [], weather: weather(day(today, { precip: 55 })) });
    const [r] = only(evaluate(rainy, today), "STORM_FORECAST");
    expect(r.title).toBe("Kuvvetli yağış bekleniyor (9 Ara 2026)");
    expect(r.payload.advice.join(" ")).toContain("Bodrum");
    expect(r.payload.maxPrecip).toBe(55);

    const calm = makeState({ lots, weather: weather(day(today, { windMax: 59, precip: 49 })) });
    expect(only(evaluate(calm, today), "STORM_FORECAST")).toEqual([]);
  });

  it("bilinmeyen değerler (null) koşulu tetiklemez", () => {
    const s = makeState({ lots, weather: weather(day(today, { tMin: null, tMax: null, windMax: null, precip: null })) });
    expect(evaluate(s, today).filter((c) => c.rule.endsWith("_FORECAST"))).toEqual([]);
  });
});
