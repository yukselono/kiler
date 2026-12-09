import { describe, expect, it } from "vitest";
import {
  isColdLocation,
  isFreezingLocation,
  isUnknownColdLocation,
  storageRisks,
  type StorageLocation,
} from "@/lib/season/sensitivities";

const loc = (over: Partial<StorageLocation> = {}): StorageLocation => ({
  heated: true,
  winterMinC: 16,
  summerMaxC: 28,
  sunlight: false,
  humidity: "normal",
  isHigh: false,
  ...over,
});
const kinds = (rs: { kind: string }[]) => rs.map((r) => r.kind);

describe("storageRisks (SPEC §8.2)", () => {
  it("freeze_damage: kışın winterMinC < 0 → yüksek, mevsimsel", () => {
    const [r] = storageRisks({ sensitivities: ["freeze_damage"] }, loc({ heated: false, winterMinC: -4 }), "winter");
    expect(r).toMatchObject({ kind: "freeze_damage", severity: "high", seasonal: true, season: "winter" });
    expect(r.message).toContain("4 °C");
    expect(r.message).toContain("donabilir");
    expect(r.message).not.toContain("Kavanoz");
  });

  it("glass_crack: 'kavanoz çatlayabilir' eklenir (tek başına da donma riski sayılır)", () => {
    const freezing = loc({ heated: false, winterMinC: -1 });
    const [jar] = storageRisks({ sensitivities: ["glass_crack", "freeze_damage"] }, freezing, "winter");
    expect(jar.message).toContain("Kavanoz çatlayabilir.");
    expect(kinds(storageRisks({ sensitivities: ["glass_crack"] }, freezing, "winter"))).toEqual(["freeze_damage"]);
  });

  it("winterMinC bilinmiyor ve ısıtılmıyor → orta, 'donma testi yapın'; ısıtılıyorsa risk yok", () => {
    const [r] = storageRisks({ sensitivities: ["freeze_damage"] }, loc({ heated: false, winterMinC: null }), "winter");
    expect(r).toMatchObject({ kind: "freeze_unknown", severity: "medium", seasonal: true });
    expect(r.message).toContain("donma testi yapın");
    expect(storageRisks({ sensitivities: ["freeze_damage"] }, loc({ heated: true, winterMinC: null }), "winter")).toEqual([]);
    expect(storageRisks({ sensitivities: ["freeze_damage"] }, loc({ heated: true, winterMinC: 2 }), "winter")).toEqual([]);
  });

  it("donma riskleri yalnızca kış penceresinde", () => {
    const freezing = loc({ heated: false, winterMinC: -4 });
    expect(storageRisks({ sensitivities: ["freeze_damage"] }, freezing, "summer")).toEqual([]);
    expect(storageRisks({ sensitivities: ["freeze_damage"] }, freezing, null)).toEqual([]);
  });

  it("cold_performance: kışın ısıtılmayan konumda → orta, 'kullanmadan önce içeri alın'", () => {
    const [r] = storageRisks({ sensitivities: ["cold_performance"] }, loc({ heated: false, winterMinC: 3 }), "winter");
    expect(r).toMatchObject({ kind: "cold_performance", severity: "medium", seasonal: true });
    expect(r.message).toContain("kullanmadan önce içeri alın");
    expect(storageRisks({ sensitivities: ["cold_performance"] }, loc(), "winter")).toEqual([]);
    expect(storageRisks({ sensitivities: ["cold_performance"] }, loc({ heated: false }), "summer")).toEqual([]);
  });

  it("heat_sensitive: yazın summerMaxC > maxStorageC → yüksek", () => {
    const hot = loc({ summerMaxC: 40 });
    const [r] = storageRisks({ sensitivities: ["heat_sensitive"], maxStorageC: 30 }, hot, "summer");
    expect(r).toMatchObject({ kind: "heat_sensitive", severity: "high", seasonal: true, season: "summer" });
    expect(r.message).toContain("40 °C");
    expect(r.message).toContain("30 °C");
    expect(storageRisks({ sensitivities: ["heat_sensitive"], maxStorageC: 40 }, hot, "summer")).toEqual([]);
    expect(storageRisks({ sensitivities: ["heat_sensitive"], maxStorageC: null }, hot, "summer")).toEqual([]);
    expect(storageRisks({ sensitivities: ["heat_sensitive"], maxStorageC: 30 }, loc({ summerMaxC: null }), "summer")).toEqual([]);
    expect(storageRisks({ sensitivities: ["heat_sensitive"], maxStorageC: 30 }, hot, "winter")).toEqual([]);
  });

  it("mevsimsel olmayanlar: güneş (orta), koku (orta), nem (düşük), ağır (düşük)", () => {
    const sun = storageRisks({ sensitivities: ["sunlight_sensitive"] }, loc({ sunlight: true }), null);
    expect(sun).toEqual([
      expect.objectContaining({ kind: "sunlight_sensitive", severity: "medium", seasonal: false, season: null }),
    ]);

    const odor = storageRisks({ sensitivities: ["odor_absorbing"] }, loc(), "winter", {
      odorSources: ["Kokusuz çamaşır suyu", "Gaz kartuşu"],
    });
    expect(odor[0]).toMatchObject({ kind: "odor_absorbing", severity: "medium", seasonal: false });
    expect(odor[0].message).toContain("Kokusuz çamaşır suyu, Gaz kartuşu");
    expect(storageRisks({ sensitivities: ["odor_absorbing"] }, loc(), null, { odorSources: [] })).toEqual([]);

    const humid = storageRisks({ sensitivities: ["humidity_sensitive"] }, loc({ humidity: "humid" }), null);
    expect(humid[0]).toMatchObject({ kind: "humidity_sensitive", severity: "low" });
    expect(humid[0].message).toContain("hava almayan kap");

    const heavy = storageRisks({ sensitivities: ["heavy"] }, loc({ isHigh: true }), null);
    expect(heavy[0]).toMatchObject({ kind: "heavy", severity: "low" });
    expect(heavy[0].message).toContain("depremde düşebilir");
  });

  it("birden çok risk sabit sırada döner", () => {
    const water = { sensitivities: ["freeze_damage", "sunlight_sensitive", "odor_absorbing", "heavy"] };
    const balconyHigh = loc({ heated: false, winterMinC: -3, sunlight: true, isHigh: true });
    expect(kinds(storageRisks(water, balconyHigh, "winter", { odorSources: ["Çamaşır suyu"] }))).toEqual([
      "freeze_damage",
      "sunlight_sensitive",
      "odor_absorbing",
      "heavy",
    ]);
  });

  it("konum yardımcıları", () => {
    expect(isFreezingLocation({ winterMinC: -0.5 })).toBe(true);
    expect(isFreezingLocation({ winterMinC: 0 })).toBe(false);
    expect(isFreezingLocation({ winterMinC: null })).toBe(false);
    expect(isUnknownColdLocation({ winterMinC: null, heated: false })).toBe(true);
    expect(isUnknownColdLocation({ winterMinC: null, heated: true })).toBe(false);
    expect(isColdLocation({ winterMinC: 10, heated: false })).toBe(true);
    expect(isColdLocation({ winterMinC: -2, heated: true })).toBe(true);
    expect(isColdLocation({ winterMinC: 15, heated: true })).toBe(false);
  });
});
