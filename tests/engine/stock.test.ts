/**
 * Geçerli stok, eksik ve hazırlık skoru (SPEC §5.4, §5.13, §18; AC-INV-02).
 */
import { describe, expect, it } from "vitest";
import {
  computeScore,
  computeStock,
  computeTargets,
  convertLotToTargetUnit,
  DEFAULT_PARAMS,
  effectiveExpiry,
  mergeParams,
  type ComputeStockInput,
  type LotInput,
  type Params,
  type Priority,
  type StockLine,
  type Target,
} from "@/lib/engine";
import { CATALOG, fixtureInput, target, TODAY } from "./fixtures";

const RESULT = computeTargets(fixtureInput()); // 14 gün, plan sonu 2026-12-15
const catalogItem = (slug: string) => CATALOG.find((i) => i.slug === slug)!;

function lot(partial: Partial<LotInput> & Pick<LotInput, "id" | "slug" | "quantity" | "unit">): LotInput {
  return { status: "active", dateType: "none", ...partial };
}

function stock(targets: Target[], lots: LotInput[], extra: Partial<ComputeStockInput> = {}): StockLine[] {
  return computeStock({
    targets,
    lots,
    today: TODAY,
    days: 14,
    evacuation: false,
    params: DEFAULT_PARAMS,
    catalog: CATALOG,
    ...extra,
  });
}

function line(slug: string, lots: LotInput[], extra: Partial<ComputeStockInput> = {}): StockLine {
  return stock([target(RESULT, slug)], lots, extra)[0];
}

describe("AC-INV-02: plan bitmeden tarihi dolacak lot geçerli stokta sayılmaz", () => {
  // Hazır yemek hedefi 24.255 kcal; katalog paketi 400 g = 400 kcal
  const lots = [
    lot({ id: "l-soon", slug: "hazir-yemek-konservesi", quantity: 10, unit: "adet", dateType: "TETT", expiresOn: "2026-12-10" }),
    lot({ id: "l-later", slug: "hazir-yemek-konservesi", quantity: 20, unit: "adet", dateType: "TETT", expiresOn: "2027-08-31" }),
  ];

  it("plan sonundan önce dolan lot 'yakında dolacak', sonra dolan lot tam sayılır", () => {
    const l = line("hazir-yemek-konservesi", lots);
    expect(l.current).toBe(8000); // yalnızca 20 × 400 kcal
    expect(l.expiringSoon).toBe(4000); // 10 × 400 kcal, sayılmadı
    expect(l.gap).toBe(24255 - 8000);
    expect(l.ratio).toBeCloseTo(8000 / 24255, 9);
    expect(l.lots).toEqual([
      { lotId: "l-soon", state: "expiring", counted: 0, amount: 4000, effectiveExpiry: "2026-12-10" },
      { lotId: "l-later", state: "valid", counted: 8000, amount: 8000, effectiveExpiry: "2027-08-31" },
    ]);
  });

  it("tam plan sonunda dolan lot geçerli; plan sonundan bir gün önce dolan 'yakında dolacak'", () => {
    const l = line("icme-suyu", [
      lot({ id: "a", slug: "icme-suyu", quantity: 10, unit: "L", dateType: "TETT", expiresOn: "2026-12-15" }),
      lot({ id: "b", slug: "icme-suyu", quantity: 5, unit: "L", dateType: "TETT", expiresOn: "2026-12-14" }),
    ]);
    expect(l.current).toBe(10);
    expect(l.expiringSoon).toBe(5);
  });

  it("ayar 'kısmen': kalan gün oranında, 'tam': tamamı sayılır", () => {
    const soon = [lot({ id: "s", slug: "icme-suyu", quantity: 14, unit: "L", dateType: "TETT", expiresOn: "2026-12-08" })];
    const partial = line("icme-suyu", soon, { params: mergeParams({ stock: { expiringBeforePlanEnd: "partial" } }) });
    expect(partial.current).toBe(7); // 14 × 7/14
    expect(partial.expiringSoon).toBe(7);
    const full = line("icme-suyu", soon, { params: mergeParams({ stock: { expiringBeforePlanEnd: "full" } }) });
    expect(full.current).toBe(14);
    expect(full.expiringSoon).toBe(0);
    expect(full.lots[0].state).toBe("expiring");
  });
});

describe("Tarihi geçmiş, açılmış ve tarihsiz lotlar", () => {
  it("STT/SKT geçmiş lot sayılmaz; TETT geçmiş lot varsayılanla sayılmaz ama ayrı gösterilir", () => {
    const l = line("hazir-yemek-konservesi", [
      lot({ id: "stt", slug: "hazir-yemek-konservesi", quantity: 1, unit: "adet", dateType: "STT", expiresOn: "2026-11-30" }),
      lot({ id: "tett", slug: "hazir-yemek-konservesi", quantity: 2, unit: "adet", dateType: "TETT", expiresOn: "2026-11-01" }),
    ]);
    expect(l.current).toBe(0);
    expect(l.expired).toBe(400);
    expect(l.expiredTett).toBe(800);
    expect(l.lots.map((x) => x.state)).toEqual(["expired", "expired"]);
  });

  it("'say ama uyar' ayarında TETT geçmiş lot sayılır ve yine işaretlenir", () => {
    const params = mergeParams({ stock: { expiredTett: "count" } });
    const l = line(
      "hazir-yemek-konservesi",
      [lot({ id: "tett", slug: "hazir-yemek-konservesi", quantity: 2, unit: "adet", dateType: "TETT", expiresOn: "2026-11-01" })],
      { params },
    );
    expect(l.current).toBe(800);
    expect(l.expiredTett).toBe(800);
  });

  it("bugün dolan lot henüz geçmemiştir (plan bitmeden dolacak)", () => {
    const l = line("icme-suyu", [lot({ id: "t", slug: "icme-suyu", quantity: 5, unit: "L", dateType: "TETT", expiresOn: TODAY })]);
    expect(l.lots[0].state).toBe("expiring");
    expect(l.expired).toBe(0);
  });

  it("açılmış lot: açılış + X gün tarihi kendi tarihinden erkense o geçerlidir", () => {
    const opened = lot({
      id: "o",
      slug: "kahvaltilik-sut",
      quantity: 1,
      unit: "adet",
      status: "opened",
      dateType: "TETT",
      expiresOn: "2027-03-31",
      openedOn: "2026-11-28",
      useWithinDaysAfterOpen: 3,
    });
    expect(effectiveExpiry(opened)).toEqual({ date: "2026-12-01", fromOpening: true });
    expect(line("kahvaltilik-sut", [opened]).lots[0]).toMatchObject({ state: "expiring", counted: 0 });
    // Açıldıktan sonraki süresi geçmiş: TETT ayarından bağımsız olarak sayılmaz
    const stale = { ...opened, openedOn: "2026-11-20" };
    const params = mergeParams({ stock: { expiredTett: "count" } });
    const l = line("kahvaltilik-sut", [stale], { params });
    expect(l).toMatchObject({ current: 0, expired: 600, expiredTett: 0 });
  });

  it("tarihsiz lot ve 'kontrol' / 'yok' türü tam sayılır", () => {
    const l = line("bebek-bezi", [
      lot({ id: "a", slug: "bebek-bezi", quantity: 40, unit: "adet" }),
      lot({ id: "b", slug: "bebek-bezi", quantity: 2, unit: "paket", dateType: "check", expiresOn: "2026-01-01" }),
    ]);
    expect(l.current).toBe(120); // 40 + 2 × 40
    expect(l.gap).toBe(0);
    expect(l.ratio).toBe(1);
  });

  it("FIFO: lotlar etkin tarihe göre sıralanır, tarihsizler sonda", () => {
    const l = line("icme-suyu", [
      lot({ id: "none", slug: "icme-suyu", quantity: 5, unit: "L" }),
      lot({ id: "late", slug: "icme-suyu", quantity: 5, unit: "L", dateType: "TETT", expiresOn: "2028-01-31" }),
      lot({ id: "early", slug: "icme-suyu", quantity: 5, unit: "L", dateType: "TETT", expiresOn: "2027-02-28" }),
    ]);
    expect(l.lots.map((x) => x.lotId)).toEqual(["early", "late", "none"]);
  });
});

describe("Lot durumu ve plan türü", () => {
  const lots = [
    lot({ id: "home", slug: "icme-suyu", quantity: 10, unit: "L" }),
    lot({ id: "bag", slug: "icme-suyu", quantity: 6, unit: "L", status: "in_bag" }),
    lot({ id: "open", slug: "icme-suyu", quantity: 3, unit: "L", status: "opened" }),
    lot({ id: "gone", slug: "icme-suyu", quantity: 50, unit: "L", status: "consumed" }),
    lot({ id: "away", slug: "icme-suyu", quantity: 50, unit: "L", status: "donated" }),
  ];

  it("ev planı: aktif, açılmış ve çantadaki lotlar sayılır (çanta ev stoğundan düşülmez)", () => {
    const l = line("icme-suyu", lots);
    expect(l.current).toBe(19);
    expect(l.lots.find((x) => x.lotId === "gone")?.state).toBe("excluded");
  });

  it("acil çanta planı: yalnızca çantadaki lotlar", () => {
    const evac = computeTargets(fixtureInput({ plan: { days: 3, evacuation: true } }));
    const l = stock([target(evac, "icme-suyu")], lots, { days: 3, evacuation: true })[0];
    expect(l.current).toBe(6);
    expect(l.gap).toBe(target(evac, "icme-suyu").quantity - 6);
  });

  it("hedefi olmayan kalemin lotları satır üretmez; hedefi olup lotu olmayan satır 0", () => {
    const lines = stock(
      [target(RESULT, "icme-suyu"), target(RESULT, "kedi-kumu")],
      [lot({ id: "x", slug: "su-filtresi", quantity: 1, unit: "adet" })],
    );
    expect(lines.map((l) => l.slug)).toEqual(["icme-suyu", "kedi-kumu"]);
    expect(lines[1]).toMatchObject({ current: 0, gap: 10.5, ratio: 0, lots: [] });
  });
});

describe("Birim dönüşümü (lot → hedef birimi)", () => {
  const V = DEFAULT_PARAMS.energy.nominalVoltage;

  it("L ↔ ml, kg ↔ g", () => {
    expect(convertLotToTargetUnit(lot({ id: "1", slug: "icme-suyu", quantity: 1500, unit: "ml" }), "L", catalogItem("icme-suyu"), V)).toBe(1.5);
    expect(convertLotToTargetUnit(lot({ id: "2", slug: "kedi-kumu", quantity: 2500, unit: "g" }), "kg", catalogItem("kedi-kumu"), V)).toBe(2.5);
    expect(convertLotToTargetUnit(lot({ id: "3", slug: "el-dezenfektani", quantity: 0.5, unit: "lt" }), "ml", catalogItem("el-dezenfektani"), V)).toBe(500);
  });

  it("mAh → Wh (Wh = mAh × 3,7 / 1000)", () => {
    expect(convertLotToTargetUnit(lot({ id: "p", slug: "powerbank", quantity: 20000, unit: "mAh" }), "Wh", catalogItem("powerbank"), V)).toBe(74);
  });

  it("sayım birimi × paket boyutu (ürün paketi önce, yoksa katalog paketi)", () => {
    const water = catalogItem("icme-suyu"); // katalog: 5 L
    expect(convertLotToTargetUnit(lot({ id: "a", slug: "icme-suyu", quantity: 6, unit: "adet" }), "L", water, V)).toBe(30);
    expect(
      convertLotToTargetUnit(
        lot({ id: "b", slug: "icme-suyu", quantity: 2, unit: "şişe", product: { packSize: 19, packUnit: "L" } }),
        "L",
        water,
        V,
      ),
    ).toBe(38);
    expect(
      convertLotToTargetUnit(
        lot({ id: "c", slug: "powerbank", quantity: 2, unit: "adet", product: { packSize: 10000, packUnit: "mAh" } }),
        "Wh",
        catalogItem("powerbank"),
        V,
      ),
    ).toBe(74);
    expect(convertLotToTargetUnit(lot({ id: "d", slug: "tuvalet-kagidi", quantity: 2, unit: "paket" }), "rulo", catalogItem("tuvalet-kagidi"), V)).toBe(32);
  });

  it("kalori hedefi: adet × paket kalorisi, gram × kalori yoğunluğu", () => {
    const ready = catalogItem("hazir-yemek-konservesi"); // 400 g = 400 kcal
    expect(convertLotToTargetUnit(lot({ id: "a", slug: ready.slug, quantity: 3, unit: "adet" }), "kcal", ready, V)).toBe(1200);
    expect(
      convertLotToTargetUnit(lot({ id: "b", slug: ready.slug, quantity: 3, unit: "adet", product: { kcalPerPack: 550 } }), "kcal", ready, V),
    ).toBe(1650);
    expect(convertLotToTargetUnit(lot({ id: "c", slug: ready.slug, quantity: 1, unit: "kg" }), "kcal", ready, V)).toBe(1000);
    // Ürünün kalorisi yok ama boyutu var: katalog yoğunluğuyla (800 g → 800 kcal)
    expect(
      convertLotToTargetUnit(lot({ id: "d", slug: ready.slug, quantity: 1, unit: "kutu", product: { packSize: 800, packUnit: "g" } }), "kcal", ready, V),
    ).toBe(800);
  });

  it("ölçü lotu → sayım hedefi (gaz kartuşu: 454 g = 2 × 227 g)", () => {
    expect(
      convertLotToTargetUnit(lot({ id: "g", slug: "kamp-ocagi-kartus", quantity: 454, unit: "g" }), "adet", catalogItem("kamp-ocagi-kartus"), V),
    ).toBe(2);
  });

  it("paketinde kaç tane olduğu bilinmeyen sayım birimi 1'e 1 sayılır (2 paket gaz kartuşu)", () => {
    expect(convertLotToTargetUnit(lot({ id: "p2", slug: "kamp-ocagi-kartus", quantity: 2, unit: "paket" }), "adet", catalogItem("kamp-ocagi-kartus"), V)).toBe(2);
  });

  it("çevrilemeyen birim: 'unconvertible', sayılmaz", () => {
    const l = line("powerbank", [lot({ id: "x", slug: "powerbank", quantity: 3, unit: "kg" })]);
    expect(l.lots[0]).toMatchObject({ state: "unconvertible", counted: 0 });
    expect(l.current).toBe(0);
  });
});

describe("Hazırlık skoru (SPEC §5.13)", () => {
  function fakeLine(priority: Priority, ratio: number): StockLine {
    const t: Target = { slug: `x-${priority}-${ratio}`, quantity: 10, unit: "adet", priority, reason: "", trace: [] };
    return { slug: t.slug, target: t, current: ratio * 10, expiringSoon: 0, expired: 0, expiredTett: 0, gap: 10 - ratio * 10, ratio, lots: [] };
  }

  it("Σ(ağırlık × oran) / Σ ağırlık; Doktora sor hariç; ayrıca yalnız Kritik", () => {
    const lines = [fakeLine("kritik", 1), fakeLine("kritik", 0.5), fakeLine("onemli", 0.5), fakeLine("iyi", 0), fakeLine("doktora", 0)];
    const s = computeScore(lines, DEFAULT_PARAMS);
    expect(s.score).toBeCloseTo((3 * 1 + 3 * 0.5 + 2 * 0.5 + 1 * 0) / (3 + 3 + 2 + 1), 9);
    expect(s.criticalScore).toBeCloseTo(0.75, 9);
  });

  it("hiç kalem yoksa (ya da yalnız 'Doktora sor') 1", () => {
    expect(computeScore([], DEFAULT_PARAMS)).toEqual({ score: 1, criticalScore: 1 });
    expect(computeScore([fakeLine("doktora", 0)], DEFAULT_PARAMS)).toEqual({ score: 1, criticalScore: 1 });
  });

  it("ağırlıklar katsayılardan gelir", () => {
    const params: Params = mergeParams({ score: { weights: { kritik: 1, onemli: 1, iyi: 1, doktora: 1 } } });
    const s = computeScore([fakeLine("kritik", 1), fakeLine("doktora", 0)], params);
    expect(s.score).toBe(0.5);
  });

  it("uçtan uca: örnek hane, stok yok → 0; her şey tam → 1", () => {
    const empty = computeScore(stock(RESULT.targets, []), DEFAULT_PARAMS);
    expect(empty).toEqual({ score: 0, criticalScore: 0 });
    const full = RESULT.targets.map((t, i) => lot({ id: `l${i}`, slug: t.slug, quantity: t.quantity, unit: t.unit }));
    expect(computeScore(stock(RESULT.targets, full), DEFAULT_PARAMS)).toEqual({ score: 1, criticalScore: 1 });
  });
});
