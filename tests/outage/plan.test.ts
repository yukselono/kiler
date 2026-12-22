/**
 * Kesinti modu saf hesapları: yapılacaklar listesi, önce tüketilecekler, powerbank bütçesi, kişi başı pay,
 * çevrimdışı lot → motor girdisi.
 */
import { describe, expect, it } from "vitest";
import { autonomyNeeds, computeAutonomy } from "@/lib/engine/autonomy";
import { DEFAULT_PARAMS } from "@/lib/engine/params";
import type { OfflineLot } from "@/lib/offline/db";
import { outageChecklist, outageSteps, outageTitle } from "@/lib/outage/checklist";
import { eatFirst, kitItems, offlineLotsToInputs, powerbankBudget, rationGuide } from "@/lib/outage/plan";
import { toEngineOutages } from "@/lib/outage/types";
import { CATALOG, fixtureInput, HOUSEHOLD, TODAY } from "../engine/fixtures";

type HouseholdBits = Parameters<typeof outageChecklist>[1];
const H: HouseholdBits = { cooking: "electric", heating: "combi", hasBoosterPump: false };

describe("outageChecklist", () => {
  it("türler sabit sırada; deprem önce", () => {
    const s = outageChecklist(["iletisim", "deprem", "elektrik"], H);
    expect(s.map((x) => x.type)).toEqual(["deprem", "elektrik", "iletisim"]);
  });

  it("hane özelliklerine göre maddeler: hidrofor, kombi, elektrikli ocak", () => {
    const ids = (h: HouseholdBits) => outageChecklist(["elektrik"], h)[0].items.map((i) => i.id);
    expect(ids(H)).toEqual(expect.arrayContaining(["elektrik-isinma", "elektrik-ocak"]));
    expect(ids(H)).not.toContain("elektrik-hidrofor");
    const pumped = outageChecklist(["elektrik"], { ...H, hasBoosterPump: true })[0].items;
    expect(pumped[0]).toMatchObject({ id: "elektrik-hidrofor", urgent: true });
    expect(ids({ ...H, cooking: "gas", heating: "stove" })).not.toContain("elektrik-ocak");
    expect(ids({ ...H, cooking: "gas", heating: "stove" })).not.toContain("elektrik-isinma");
  });

  it("doğalgaz: gazlı ocakta kamp ocağı maddesi; karbonmonoksit uyarısı her zaman", () => {
    const gasHome = outageChecklist(["dogalgaz"], { ...H, cooking: "gas" })[0].items.map((i) => i.id);
    expect(gasHome).toEqual(expect.arrayContaining(["gaz-koku", "gaz-karbonmonoksit", "gaz-ocak", "gaz-isinma"]));
    expect(outageChecklist(["dogalgaz"], H)[0].items.map((i) => i.id)).not.toContain("gaz-ocak");
  });

  it("aile kartındaki yerler metne eklenir", () => {
    const card = { gasValve: "Mutfak, ocağın arkası", assemblyArea: "Merkez Parkı", outOfAreaName: "Ayşe teyze", fuseBox: "Antre" };
    const quake = outageChecklist(["deprem"], H, card)[0].items;
    expect(quake.find((i) => i.id === "deprem-gaz")).toMatchObject({ text: "Doğalgaz vanasını kapatın", detail: "Mutfak, ocağın arkası." });
    expect(quake.find((i) => i.id === "deprem-toplanma")?.detail).toContain("Merkez Parkı");
    expect(quake.find((i) => i.id === "deprem-haber")?.detail).toContain("Ayşe teyze");
    expect(outageChecklist(["elektrik"], H, card)[0].items.map((i) => i.id)).toContain("elektrik-sigorta");
    // Kart boşsa yönlendirme
    expect(outageChecklist(["deprem"], H)[0].items.find((i) => i.id === "deprem-toplanma")?.detail).toContain("e-Devlet");
  });

  it("adımlar: acil olanlar ayrı; aynı işi söyleyen maddeler birleşir ve işaret hepsini kapsar", () => {
    const types = ["elektrik", "su", "iletisim"] as const;
    const s = outageChecklist(types, { ...H, hasBoosterPump: true });
    const { now, later } = outageSteps(s, ["elektrik-hidrofor", "gaz-koku"]);
    expect(now.map((x) => x.id)).toEqual(["su-doldur", "elektrik-buzdolabi"]);
    // Yalnızca elektrik varken işaretlenmişti; su da eklenince iş yapılmış sayılır
    expect(now[0]).toMatchObject({ done: true, ids: ["su-doldur", "elektrik-hidrofor"] });
    expect(later.filter((x) => x.id.endsWith("radyo"))).toHaveLength(1);
    const shown = [...now, ...later].flatMap((x) => x.ids).sort();
    expect(shown).toEqual(s.flatMap((x) => x.items.map((i) => i.id)).sort());
  });

  it("her kesinti türü birleşiminde hiçbir madde kaybolmaz ve tekrar etmez", () => {
    const all = ["elektrik", "su", "dogalgaz", "iletisim", "deprem"] as const;
    for (let mask = 1; mask < 32; mask++) {
      const s = outageChecklist(all.filter((_, i) => mask & (1 << i)), { ...H, cooking: "gas", hasBoosterPump: true });
      const { now, later } = outageSteps(s, []);
      expect([...now, ...later].flatMap((x) => x.ids).sort()).toEqual(s.flatMap((x) => x.items.map((i) => i.id)).sort());
    }
  });

  it("başlık", () => {
    expect(outageTitle(["su", "elektrik"])).toBe("Elektrik ve su kesik");
    expect(outageTitle(["iletisim"])).toBe("İletişim kesik");
    expect(outageTitle(["deprem"])).toBe("Deprem / tahliye");
    expect(outageTitle(["deprem", "su", "iletisim"])).toBe("Deprem / tahliye, su ve iletişim kesik");
  });

  it("kesinti türü → motor kesintileri (deprem: hepsi)", () => {
    expect(toEngineOutages(["su", "elektrik"])).toEqual(["power", "water"]);
    expect(toEngineOutages(["deprem"])).toEqual(["power", "water", "gas", "comms"]);
    expect(toEngineOutages([])).toEqual([]);
  });
});

let n = 0;
function lot(extra: Partial<OfflineLot>): OfflineLot {
  n += 1;
  return {
    id: `l${String(n).padStart(2, "0")}`,
    catalogItemId: "c-food",
    productId: null,
    locationId: null,
    quantity: 1,
    unit: "adet",
    dateType: "TETT",
    expiresOn: null,
    datePrecision: "day",
    status: "active",
    openedOn: null,
    useWithinDaysAfterOpen: null,
    acquiredOn: null,
    note: null,
    needsCheck: false,
    lastVerifiedAt: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    version: 1,
    ...extra,
  };
}

describe("eatFirst: önce açılmışlar, sonra STT, sonra TETT", () => {
  const today = "2026-12-09";
  const tett = lot({ dateType: "TETT", expiresOn: "2026-12-20" });
  const tettSooner = lot({ dateType: "TETT", expiresOn: "2026-12-12" });
  const stt = lot({ dateType: "STT", expiresOn: "2027-01-05" });
  const opened = lot({ status: "opened", dateType: "TETT", expiresOn: "2027-06-01", openedOn: "2026-12-07", useWithinDaysAfterOpen: 5 });
  const expiredStt = lot({ dateType: "STT", expiresOn: "2026-12-01" });
  const expiredTett = lot({ dateType: "TETT", expiresOn: "2026-11-01" });
  const openedTooLong = lot({ status: "opened", dateType: "TETT", expiresOn: "2027-06-01", openedOn: "2026-11-01", useWithinDaysAfterOpen: 3 });
  const bag = lot({ status: "in_bag", dateType: "STT", expiresOn: "2026-12-10" });
  const empty = lot({ dateType: "STT", expiresOn: "2026-12-10", quantity: 0 });
  const undated = lot({ dateType: "none" });
  const nonFood = lot({ catalogItemId: "c-battery", dateType: "SKT", expiresOn: "2026-12-10" });
  const all = [tett, tettSooner, stt, opened, expiredStt, expiredTett, openedTooLong, bag, empty, undated, nonFood];
  const r = eatFirst(all, today, (l) => l.catalogItemId === "c-food");

  it("sıra", () => {
    expect(r.entries.map((e) => e.lot.id)).toEqual([opened.id, stt.id, expiredTett.id, tettSooner.id, tett.id]);
    expect(r.entries[0]).toMatchObject({ reason: "opened", expiry: "2026-12-12", daysLeft: 3 });
  });

  it("TETT'i geçmiş: listede, uyarıyla; STT'si ya da açılış süresi geçmiş: 'yemeyin'", () => {
    expect(r.entries.find((e) => e.lot.id === expiredTett.id)?.pastBestBefore).toBe(true);
    expect(r.discard.map((e) => e.lot.id)).toEqual([openedTooLong.id, expiredStt.id]);
  });

  it("çantadaki, biten, tarihsiz ve gıda olmayan lotlar dahil değil", () => {
    const ids = [...r.entries, ...r.discard].map((e) => e.lot.id);
    for (const l of [bag, empty, undated, nonFood]) expect(ids).not.toContain(l.id);
  });
});

describe("powerbankBudget", () => {
  it("toplam Wh × verim ÷ telefon şarjı = tam şarj", () => {
    expect(powerbankBudget(74, { phoneChargeWh: 20, efficiency: 0.65, phones: 2 })).toEqual({
      labelWh: 74,
      usableWh: 48.1,
      phoneChargeWh: 20,
      fullCharges: 2,
      phones: 2,
      chargesPerPhone: 1,
      days: 1,
    });
    // Örnek hanenin önerilen powerbankı: 308 Wh → 200,2 Wh → 10 şarj, telefon başına 5
    expect(powerbankBudget(308, { phoneChargeWh: 20, efficiency: 0.65, phones: 2 })).toMatchObject({ fullCharges: 10, chargesPerPhone: 5 });
  });

  it("powerbank yoksa ya da telefon şarjı tanımsızsa sıfır", () => {
    expect(powerbankBudget(0, { phoneChargeWh: 20, efficiency: 0.65, phones: 2 }).fullCharges).toBe(0);
    expect(powerbankBudget(100, { phoneChargeWh: 0, efficiency: 0.65, phones: 2 }).fullCharges).toBe(0);
    expect(powerbankBudget(100, { phoneChargeWh: 20, efficiency: 0.65, phones: 0 }).chargesPerPhone).toBe(0);
  });
});

describe("rationGuide: örnek hane", () => {
  it("kişi başı su ve kalori; toplam motorla aynı", () => {
    const input = fixtureInput();
    const { people } = rationGuide(input, 1);
    expect(people.map((p) => [p.group, p.waterL, p.kcal])).toEqual([
      ["yetişkin", 3, 2530], // 2.300 × 1,1
      ["yetişkin", 4, 2420], // 3 + 1 emzirme; (1.800 + 400 emzirme) × 1,1
      ["bebek", 0.5, 0],
    ]);
    const needs = autonomyNeeds(input);
    expect(people.reduce((s, p) => s + p.waterL, 0)).toBe(needs.drinkingLPerDay);
    expect(people.reduce((s, p) => s + p.kcal, 0)).toBe(needs.kcalPerDay);
    expect(people[1].note).toContain("Emziriyor");
    expect(people[2].note).toContain("Anne sütü");
  });

  it("yazın su payı sıcak hava çarpanıyla", () => {
    const { people } = rationGuide(fixtureInput(), 1.5);
    expect(people[0].waterL).toBe(4.5);
  });
});

describe("offlineLotsToInputs + kitItems: çevrimdışı özerklik sunucuyla aynı", () => {
  it("cihazdaki lotlardan aynı sonuç", () => {
    const ids = new Map(CATALOG.map((c, i) => [c.slug, `cat-${i}`]));
    const items = kitItems(CATALOG.map((c) => ({ id: ids.get(c.slug)!, input: c })));
    // Yalnızca özerkliğe giren kalemler kite girer
    expect(Object.values(items).map((c) => c.slug)).toEqual(expect.arrayContaining(["icme-suyu", "kuru-gida", "powerbank", "pil-aa", "kamp-ocagi-kartus"]));
    expect(Object.values(items).map((c) => c.slug)).not.toContain("su-bidonu");

    const offline: OfflineLot[] = [
      lot({ catalogItemId: ids.get("icme-suyu")!, quantity: 21, unit: "L", dateType: "TETT", expiresOn: "2027-06-30" }),
      lot({ catalogItemId: ids.get("hazir-yemek-konservesi")!, productId: "p-1", quantity: 10, unit: "adet", dateType: "TETT", expiresOn: "2028-01-01" }),
      lot({ catalogItemId: "bilinmeyen", quantity: 99, unit: "adet" }),
    ];
    const inputs = offlineLotsToInputs(offline, { items, productKcal: { "p-1": 500 } }, new Map([["p-1", { packSize: 400, packUnit: "g" }]]));
    expect(inputs).toHaveLength(2);
    expect(inputs[1].product).toEqual({ packSize: 400, packUnit: "g", kcalPerPack: 500 });

    const needs = autonomyNeeds(fixtureInput());
    const r = computeAutonomy({
      needs,
      scenario: { outages: ["water"], evacuation: false, campStove: true },
      lots: inputs,
      catalog: Object.values(items),
      today: TODAY,
      params: DEFAULT_PARAMS,
    });
    const res = Object.fromEntries(r.resources.map((x) => [x.key, x]));
    expect(res.water).toMatchObject({ stock: 21, days: 2 });
    expect(res.food.stock).toBe(5000); // ürünün paket kalorisi kullanılır
    expect(HOUSEHOLD.cooking).toBe("electric");
  });
});
