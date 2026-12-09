/**
 * Katsayılar: YAML kopyası, birleştirme, "elle" yolları ve iz adımlarındaki katsayı yollarının geçerliliği.
 */
import { readFileSync } from "node:fs";
import YAML from "yaml";
import { describe, expect, it } from "vitest";
import { computeTargets, DEFAULT_PARAMS, getParam, mergeParams, overriddenParamPaths, type ParamsOverride } from "@/lib/engine";
import type { PersonInput } from "@/lib/engine/types";
import { ADULT_A, ADULT_B, BABY, fixtureInput } from "./fixtures";

describe("data/seed/params.default.yaml", () => {
  it("DEFAULT_PARAMS ile birebir aynı (değişince: pnpm params:dump)", () => {
    const text = readFileSync(new URL("../../data/seed/params.default.yaml", import.meta.url), "utf8");
    expect(YAML.parse(text)).toEqual(DEFAULT_PARAMS);
  });
});

describe("mergeParams / overriddenParamPaths / getParam", () => {
  it("derin birleştirir, varsayılanları değiştirmez, diziler bütün olarak değişir", () => {
    const before = structuredClone(DEFAULT_PARAMS);
    const merged = mergeParams({
      water: { adultLPerDay: 4 },
      hygiene: { diaperBands: [{ maxMonths: null, perDay: 6 }] },
    });
    expect(merged.water.adultLPerDay).toBe(4);
    expect(merged.water.childLPerDay).toBe(DEFAULT_PARAMS.water.childLPerDay);
    expect(merged.hygiene.diaperBands).toEqual([{ maxMonths: null, perDay: 6 }]);
    expect(DEFAULT_PARAMS).toEqual(before);
    expect(mergeParams(null)).toEqual(DEFAULT_PARAMS);
    expect(mergeParams(null)).not.toBe(DEFAULT_PARAMS);
  });

  it("sayı beklenen yere sayı olmayan değer yazılamaz", () => {
    const merged = mergeParams({ water: { adultLPerDay: "4" } } as unknown as ParamsOverride);
    expect(merged.water.adultLPerDay).toBe(3);
  });

  it("yalnızca varsayılandan farklı yapraklar 'elle' sayılır", () => {
    expect(
      overriddenParamPaths({ water: { adultLPerDay: 4, childLPerDay: 2 }, food: { shares: { ready: 0.3 } } }),
    ).toEqual(["water.adultLPerDay", "food.shares.ready"]);
    expect(overriddenParamPaths(undefined)).toEqual([]);
  });

  it("yol okur", () => {
    expect(getParam(DEFAULT_PARAMS, "water.adultLPerDay")).toBe(3);
    expect(getParam(DEFAULT_PARAMS, "food.sharesVeryLong.dry")).toBe(0.33);
    expect(getParam(DEFAULT_PARAMS, "water.yok")).toBeUndefined();
  });
});

describe("İz adımlarındaki katsayı yolları geçerli (arayüz katsayı düzenleyicisine bağlanır)", () => {
  const formulaBaby: PersonInput = { ...BABY, birthDate: "2026-10-01", infantFeeding: "mixed", complementaryFoodApproved: true };
  const pregnant: PersonInput = { id: "h", nickname: "H", birthDate: "1995-05-01", sex: "female", pregnancyDue: "2027-04-01", dietFlags: ["vejetaryen"], hasRegularMeds: true };
  const scenarios = {
    "14 gün": fixtureInput(),
    "365 gün": fixtureInput({ plan: { days: 365 } }),
    "45 gün, gaz kesintisi": fixtureInput({ plan: { days: 45, outages: ["gas"] }, household: { cooking: "gas" } }),
    "acil çanta": fixtureInput({ plan: { days: 3, evacuation: true } }),
    "mama + hamile + vejetaryen": fixtureInput({ people: [ADULT_A, { ...ADULT_B, breastfeedingForPersonId: null }, formulaBaby, pregnant] }),
    "yaz, elle katsayı": fixtureInput({ today: "2027-07-01", params: { water: { adultLPerDay: 4 }, food: { shares: { ready: 0.4 } } } }),
  };

  for (const [name, input] of Object.entries(scenarios)) {
    it(name, () => {
      const result = computeTargets(input);
      const overridden = new Set(input.overriddenParams ?? []);
      for (const t of result.targets) {
        for (const s of t.trace) {
          if (s.param === undefined) continue;
          expect(getParam(input.params, s.param), `${t.slug}: ${s.param}`).not.toBeUndefined();
          expect(Boolean(s.overridden), `${t.slug}: ${s.param}`).toBe(overridden.has(s.param));
        }
      }
    });
  }
});
