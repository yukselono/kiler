import { describe, expect, it } from "vitest";
import {
  COMPLEX_PARAM_PATHS,
  formatParamInput,
  formatParamValue,
  PARAM_FIELD_BY_PATH,
  PARAM_FIELDS,
  paramEditsSchema,
  parseParamInput,
  validateParamsConsistency,
} from "@/components/settings/param-fields";
import { DEFAULT_PARAMS, getParam, mergeParams, overriddenParamPaths, type Params } from "@/lib/engine/params";
import {
  buildParamsOverride,
  defaultDeviceRows,
  diffParams,
  formatMonthDay,
  householdNameMatches,
  householdSettingsSchema,
  parseMonthDay,
  setParamAtPath,
  winterMinFromFreezeTest,
} from "@/lib/services/settings";

function leafPaths(node: unknown, prefix = ""): string[] {
  if (typeof node === "object" && node !== null && !Array.isArray(node)) {
    return Object.entries(node).flatMap(([k, v]) => leafPaths(v, prefix ? `${prefix}.${k}` : k));
  }
  return [prefix];
}

const field = (path: string) => {
  const f = PARAM_FIELD_BY_PATH.get(path);
  if (!f) throw new Error(`alan yok: ${path}`);
  return f;
};

describe("katsayı farkı (yalnızca varsayılandan farklı olanlar saklanır)", () => {
  it("varsayılanlar → boş fark", () => {
    expect(diffParams(structuredClone(DEFAULT_PARAMS))).toEqual({});
    expect(buildParamsOverride(null, { values: {}, reset: [] })).toEqual({});
  });

  it("tek yaprak değişince yalnızca o yaprak saklanır", () => {
    const p = structuredClone(DEFAULT_PARAMS);
    p.water.adultLPerDay = 4;
    p.alerts.checkIntervals.freeze_test = 180;
    expect(diffParams(p)).toEqual({ water: { adultLPerDay: 4 }, alerts: { checkIntervals: { freeze_test: 180 } } });
  });

  it("varsayılana dönen değer farktan düşer, diğerleri kalır", () => {
    const current = { water: { adultLPerDay: 4, childLPerDay: 2.5 }, food: { stressMultiplier: 1.2 } };
    const next = buildParamsOverride(current, { values: { "water.adultLPerDay": 3 }, reset: [] });
    expect(next).toEqual({ water: { childLPerDay: 2.5 }, food: { stressMultiplier: 1.2 } });
  });

  it("tek alan ve tümünü sıfırlama", () => {
    const current = { water: { childLPerDay: 2.5 }, stock: { expiredTett: "count" as const } };
    expect(buildParamsOverride(current, { values: {}, reset: ["water.childLPerDay"] })).toEqual({ stock: { expiredTett: "count" } });
    const all = buildParamsOverride(current, { values: {}, reset: leafPaths(DEFAULT_PARAMS) });
    expect(all).toEqual({});
  });

  it("diziler bütün olarak karşılaştırılır ve saklanır", () => {
    const next = buildParamsOverride(null, { values: { "alerts.expiryThresholds": [90, 30, 7] }, reset: [] });
    expect(next).toEqual({ alerts: { expiryThresholds: [90, 30, 7] } });
    expect(buildParamsOverride(next, { values: { "alerts.expiryThresholds": [60, 30, 14, 7] }, reset: [] })).toEqual({});
    // Karmaşık dizi (salt okunur) sıfırlanabilir
    const withDevices = { energy: { defaultDevices: [DEFAULT_PARAMS.energy.defaultDevices[0]] } };
    expect(buildParamsOverride(withDevices, { values: {}, reset: ["energy.defaultDevices"] })).toEqual({});
  });

  it("birleştirince eski hâle döner (gidiş-dönüş)", () => {
    const p = mergeParams({ food: { shares: { ready: 0.3, protein: 0.2 } }, stock: { expiringBeforePlanEnd: "partial" } });
    const diff = diffParams(p);
    expect(mergeParams(diff)).toEqual(p);
    expect(overriddenParamPaths(diff).sort()).toEqual(["food.shares.protein", "food.shares.ready", "stock.expiringBeforePlanEnd"]);
  });

  it("bilinmeyen yol ve tür uyuşmazlığı reddedilir", () => {
    const p: Params = structuredClone(DEFAULT_PARAMS);
    expect(() => setParamAtPath(p, "water.yok", 1)).toThrow();
    expect(() => setParamAtPath(p, "yok.adultLPerDay", 1)).toThrow();
    expect(() => setParamAtPath(p, "water", 1)).toThrow();
    expect(() => setParamAtPath(p, "water.adultLPerDay", "4")).toThrow();
    expect(() => setParamAtPath(p, "water.adultLPerDay", Number.NaN)).toThrow();
    expect(() => setParamAtPath(p, "alerts.expiryThresholds", 30)).toThrow();
    expect(() => setParamAtPath(p, "__proto__.x", 1)).toThrow();
    expect(p).toEqual(DEFAULT_PARAMS);
  });

  it("bozuk kayıtlı değerler temizlenir", () => {
    // mergeParams sayı yerine gelen metni yok sayar → fark varsayılana eşit olur
    const corrupt = { water: { adultLPerDay: "çok" } } as unknown as Parameters<typeof buildParamsOverride>[0];
    expect(buildParamsOverride(corrupt, { values: {}, reset: [] })).toEqual({});
  });
});

describe("alan tanımları", () => {
  const complex = new Set<string>(COMPLEX_PARAM_PATHS);

  it("her katsayı yaprağının bir alanı var (karmaşık tablolar hariç) ve her alan gerçek bir yaprak", () => {
    const leaves = leafPaths(DEFAULT_PARAMS).filter((p) => !complex.has(p));
    expect(PARAM_FIELDS.map((f) => f.path).sort()).toEqual(leaves.sort());
    expect(new Set(PARAM_FIELDS.map((f) => f.path)).size).toBe(PARAM_FIELDS.length);
    for (const c of complex) expect(Array.isArray(getParam(DEFAULT_PARAMS, c))).toBe(true);
  });

  it("varsayılan değerler alan sınırları içinde ve türü uygun", () => {
    for (const f of PARAM_FIELDS) {
      const v = getParam(DEFAULT_PARAMS, f.path);
      if (f.kind === "enum") {
        expect(f.options?.map((o) => o.value), f.path).toContain(v);
        continue;
      }
      const values = f.kind === "numberList" ? (v as number[]) : [v as number];
      for (const x of values) {
        expect(typeof x, f.path).toBe("number");
        expect(x, f.path).toBeGreaterThanOrEqual(f.min ?? -Infinity);
        expect(x, f.path).toBeLessThanOrEqual(f.max ?? Infinity);
        if (f.kind === "integer" || f.kind === "numberList") expect(Number.isInteger(x), f.path).toBe(true);
      }
      // Gösterilen metin geri ayrıştırılınca aynı değeri verir
      const parsed = parseParamInput(f, formatParamInput(f, v));
      expect(parsed, f.path).toEqual({ ok: true, value: v });
    }
    expect(validateParamsConsistency(DEFAULT_PARAMS)).toBeNull();
  });

  it("Türkçe ondalık virgül, yüzde ve tam sayı ayrıştırma", () => {
    expect(parseParamInput(field("water.adultLPerDay"), "3,5")).toEqual({ ok: true, value: 3.5 });
    expect(parseParamInput(field("water.adultLPerDay"), "abc")).toMatchObject({ ok: false });
    expect(parseParamInput(field("water.adultLPerDay"), "-1")).toMatchObject({ ok: false });
    expect(parseParamInput(field("water.hygieneStoredRatio"), "40")).toEqual({ ok: true, value: 0.4 });
    expect(parseParamInput(field("water.hygieneStoredRatio"), "7")).toEqual({ ok: true, value: 0.07 });
    expect(parseParamInput(field("water.hygieneStoredRatio"), "150")).toMatchObject({ ok: false });
    expect(parseParamInput(field("water.storedDaysCap"), "14,5")).toEqual({ ok: false, error: "Tam sayı girin." });
    expect(parseParamInput(field("alerts.expiryThresholds"), "7, 30;60 30")).toEqual({ ok: true, value: [60, 30, 7] });
    expect(parseParamInput(field("alerts.instantExpiryThresholds"), "")).toEqual({ ok: true, value: [] });
    expect(parseParamInput(field("alerts.expiryThresholds"), "7, 1,5")).toMatchObject({ ok: true, value: [7, 5, 1] });
    expect(parseParamInput(field("alerts.expiryThresholds"), "7, x")).toMatchObject({ ok: false });
    expect(parseParamInput(field("stock.expiredTett"), "count")).toEqual({ ok: true, value: "count" });
    expect(parseParamInput(field("stock.expiredTett"), "hepsi")).toMatchObject({ ok: false });
    expect(formatParamInput(field("food.shares.breakfast"), 0.07)).toBe("7");
    expect(formatParamValue(field("water.infantLPerDay"), 0.5)).toBe("0,5 L/gün");
    expect(formatParamValue(field("water.hygieneStoredRatio"), 0.5)).toBe("%50");
    expect(formatParamValue(field("stock.expiringBeforePlanEnd"), "partial")).toBe("Kısmen sayılır");
  });

  it("sunucu doğrulaması: bilinmeyen yol, aralık dışı değer, liste normalleştirme", () => {
    expect(paramEditsSchema.safeParse({ values: { "water.yok": 1 }, reset: [] }).success).toBe(false);
    expect(paramEditsSchema.safeParse({ values: { "water.adultLPerDay": 500 }, reset: [] }).success).toBe(false);
    expect(paramEditsSchema.safeParse({ values: { "water.storedDaysCap": 1.5 }, reset: [] }).success).toBe(false);
    expect(paramEditsSchema.safeParse({ values: { "stock.expiredTett": "hepsi" }, reset: [] }).success).toBe(false);
    expect(paramEditsSchema.safeParse({ values: {}, reset: ["water.yok"] }).success).toBe(false);
    const ok = paramEditsSchema.parse({
      values: { "alerts.expiryThresholds": [7, 60, 7, 30], "water.adultLPerDay": 2.5 },
      reset: ["energy.defaultDevices"],
    });
    expect(ok.values).toEqual({ "alerts.expiryThresholds": [60, 30, 7], "water.adultLPerDay": 2.5 });
  });

  it("alanlar arası tutarlılık", () => {
    const p = structuredClone(DEFAULT_PARAMS);
    p.food.shares.ready = 0.4;
    expect(validateParamsConsistency(p)).toMatch(/%100/);

    const q = structuredClone(DEFAULT_PARAMS);
    q.alerts.instantExpiryThresholds = [14, 3];
    expect(validateParamsConsistency(q)).toMatch(/3/);

    const r = structuredClone(DEFAULT_PARAMS);
    r.food.rotatingPantryMinDays = 120;
    expect(validateParamsConsistency(r)).toMatch(/Döner kiler/);

    const s = structuredClone(DEFAULT_PARAMS);
    s.food.shares.ready = 0.3;
    s.food.shares.protein = 0.2; // toplam yine %100
    expect(validateParamsConsistency(s)).toBeNull();
  });
});

describe("hane ayarları yardımcıları", () => {
  const base = {
    householdId: "7c9e6679-7425-40de-944b-e07fc1f90ae7",
    name: "  Evimiz ",
    city: "",
    home: {
      floor: "mid",
      hasBoosterPump: false,
      heating: "combi",
      cooking: "gas",
      balcony: "none",
      hasCar: false,
    },
    winterStart: { month: 10, day: 15 },
    summerStart: { month: 5, day: 15 },
  };

  it("mevsim tarihleri 'AA-GG' biçiminde", () => {
    expect(parseMonthDay("10-15", "01-01")).toEqual({ month: 10, day: 15 });
    expect(parseMonthDay(null, "05-15")).toEqual({ month: 5, day: 15 });
    expect(formatMonthDay({ month: 5, day: 1 })).toBe("05-01");
    const ok = householdSettingsSchema.parse(base);
    expect(ok.name).toBe("Evimiz");
    expect(ok.city).toBeNull();
  });

  it("yaz hazırlığı kıştan önce olmalı; ayda olmayan gün reddedilir", () => {
    expect(householdSettingsSchema.safeParse({ ...base, summerStart: { month: 11, day: 1 } }).success).toBe(false);
    expect(householdSettingsSchema.safeParse({ ...base, winterStart: { month: 2, day: 30 } }).success).toBe(false);
    expect(householdSettingsSchema.safeParse({ ...base, summerStart: { month: 2, day: 29 } }).success).toBe(true);
    expect(householdSettingsSchema.safeParse({ ...base, name: " " }).success).toBe(false);
  });

  it("donma testi sonucu → kışın en düşük sıcaklık", () => {
    expect(winterMinFromFreezeTest(null, true)).toBe(-1);
    expect(winterMinFromFreezeTest(4, true)).toBe(-1);
    expect(winterMinFromFreezeTest(-6, true)).toBe(-6);
    expect(winterMinFromFreezeTest(null, false)).toBe(1);
    expect(winterMinFromFreezeTest(-3, false)).toBe(1);
    expect(winterMinFromFreezeTest(5, false)).toBe(5);
  });

  it("varsayılan cihazlar gerçek cihaz satırlarına açılır", () => {
    const rows = defaultDeviceRows(DEFAULT_PARAMS, 2);
    expect(rows.map((r) => r.name)).toEqual(["Kafa lambası 1", "Kafa lambası 2", "Alan lambası 1", "Alan lambası 2", "Radyo"]);
    expect(rows[0]).toMatchObject({ batteryType: "AAA", batteryCount: 3, runtimeHours: 20, dailyUseHours: 3 });
    // Öneri motoruyla aynı: yetişkin yoksa kafa lambası da yok
    expect(defaultDeviceRows(DEFAULT_PARAMS, 0).filter((r) => r.name.startsWith("Kafa"))).toHaveLength(0);
    expect(defaultDeviceRows(DEFAULT_PARAMS, 1)[0].name).toBe("Kafa lambası");
  });

  it("hane silme onayı: Türkçe büyük/küçük harf ve boşluk önemsiz", () => {
    expect(householdNameMatches("  yılmaz AİLESİ ", "Yılmaz ailesi")).toBe(true);
    expect(householdNameMatches("Işık  evi", "ışık evi")).toBe(true);
    expect(householdNameMatches("Yilmaz ailesi", "Yılmaz ailesi")).toBe(false);
    expect(householdNameMatches("", "")).toBe(false);
  });
});
