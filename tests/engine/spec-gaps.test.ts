/**
 * SPEC boşlukları: valf tipi eşleşmesi (§6.4), evcil hayvan maması (§5.1), paket kalorisi kaynağı (§5.3, §6.2).
 */
import { describe, expect, it } from "vitest";
import {
  computeStock,
  computeTargets,
  DEFAULT_PARAMS,
  type LotInput,
  petFoodKind,
  resolveStoveValve,
  valveMatches,
} from "@/lib/engine";
import { CATALOG, fixtureInput, target, TODAY } from "./fixtures";

function lot(partial: Partial<LotInput> & Pick<LotInput, "id" | "slug" | "quantity" | "unit">): LotInput {
  return { status: "active", dateType: "none", ...partial };
}

describe("valf tipi (SPEC §6.4)", () => {
  it("katalogda kamp ocağı ve kartuşlar MSF-1a", () => {
    const bySlug = new Map(CATALOG.map((i) => [i.slug, i]));
    expect(bySlug.get("kamp-ocagi")?.valveType).toBe("msf1a");
    expect(bySlug.get("kamp-ocagi-kartus")?.valveType).toBe("msf1a");
    expect(bySlug.get("kaynatma-gazi")?.valveType).toBe("msf1a");
  });

  it("ocak tipi: hane ayarı → katalog → bilinmiyor", () => {
    expect(resolveStoveValve("vidali", CATALOG)).toEqual({ type: "vidali", source: "household" });
    expect(resolveStoveValve(null, CATALOG)).toEqual({ type: "msf1a", source: "catalog" });
    expect(resolveStoveValve(null, [])).toEqual({ type: null, source: null });
    expect(valveMatches(null, "msf1a")).toBe(true);
    expect(valveMatches("msf1a", null)).toBe(true);
    expect(valveMatches("msf1a", "vidali")).toBe(false);
  });

  it("kartuş hedefinin gerekçesi değişmez; valf bilgisi notta", () => {
    const r = computeTargets(fixtureInput({ household: { stoveValveType: "vidali" } }));
    const t = target(r, "kamp-ocagi-kartus");
    expect(t.reason).toBe("(100 + 25 × 3) × 14 = 2.450 g → 11 kartuş (227 g).");
    expect(t.note).toContain("Vidalı (EN 417 / Lindal)");
    expect(t.note).not.toContain("katalog varsayılanı");
    const def = target(computeTargets(fixtureInput()), "kamp-ocagi-kartus");
    expect(def.note).toContain("katalog varsayılanı");
    expect(target(r, "kamp-ocagi").note).toContain("Vidalı");
  });

  it("stokta yalnızca ocağa uyan kartuşlar sayılır; uymayanlar 'mismatch'", () => {
    const r = computeTargets(fixtureInput({ household: { stoveValveType: "msf1a" } }));
    const t = target(r, "kamp-ocagi-kartus"); // 11 kartuş
    const lots = [
      lot({ id: "ok", slug: "kamp-ocagi-kartus", quantity: 4, unit: "adet" }), // ürün tipi yok → katalog (msf1a)
      lot({ id: "ok2", slug: "kamp-ocagi-kartus", quantity: 2, unit: "adet", valveType: "msf1a" }),
      lot({ id: "bad", slug: "kamp-ocagi-kartus", quantity: 3, unit: "adet", valveType: "delmeli" }),
    ];
    const [line] = computeStock({
      targets: [t],
      lots,
      today: TODAY,
      days: 14,
      evacuation: false,
      params: DEFAULT_PARAMS,
      catalog: CATALOG,
      stoveValveType: "msf1a",
    });
    expect(line.current).toBe(6);
    expect(line.gap).toBe(5);
    expect(line.mismatched).toBe(3);
    expect(line.stockNote).toBe("3 adet kartuş ocağın valf tipine (Bütan kartuş (MSF-1a)) uymuyor; sayılmadı.");
    expect(line.lots.find((l) => l.lotId === "bad")).toMatchObject({ state: "mismatch", counted: 0, amount: 3 });
  });

  it("ocak vidalıysa katalog tipindeki (MSF-1a) kartuşlar sayılmaz", () => {
    const r = computeTargets(fixtureInput({ household: { stoveValveType: "vidali" } }));
    const [line] = computeStock({
      targets: [target(r, "kamp-ocagi-kartus")],
      lots: [
        lot({ id: "a", slug: "kamp-ocagi-kartus", quantity: 4, unit: "adet" }),
        lot({ id: "b", slug: "kamp-ocagi-kartus", quantity: 2, unit: "adet", valveType: "vidali" }),
      ],
      today: TODAY,
      days: 14,
      evacuation: false,
      params: DEFAULT_PARAMS,
      catalog: CATALOG,
      stoveValveType: "vidali",
    });
    expect(line.current).toBe(2);
    expect(line.mismatched).toBe(4);
  });

  it("kartuş dışı kalemlerde valf denetimi yok", () => {
    const r = computeTargets(fixtureInput());
    const [line] = computeStock({
      targets: [target(r, "icme-suyu")],
      lots: [lot({ id: "w", slug: "icme-suyu", quantity: 10, unit: "L", valveType: "delmeli" })],
      today: TODAY,
      days: 14,
      evacuation: false,
      params: DEFAULT_PARAMS,
      catalog: CATALOG,
      stoveValveType: "msf1a",
    });
    expect(line.current).toBe(10);
    expect(line.mismatched).toBeUndefined();
  });
});

describe("evcil hayvan maması (SPEC §5.1)", () => {
  it("tür eşleme", () => {
    expect(petFoodKind("Kedi")).toBe("cat");
    expect(petFoodKind("KÖPEK")).toBe("dog");
    expect(petFoodKind("kopek")).toBe("dog");
    expect(petFoodKind("Kuş")).toBe("other");
    expect(petFoodKind("Diğer")).toBe("other");
  });

  it("türe göre ayrı hedef: günlük g × gün, 0,1 kg'a yukarı", () => {
    const r = computeTargets(
      fixtureInput({
        pets: [
          { id: "1", name: "Pamuk", species: "Kedi", foodGPerDay: 60, waterLPerDay: 0.25 },
          { id: "2", name: "Tekir", species: "Kedi", foodGPerDay: 50, waterLPerDay: 0.2 },
          { id: "3", name: "Karabaş", species: "Köpek", foodGPerDay: 300, waterLPerDay: 1 },
          { id: "4", species: "Kuş", foodGPerDay: 15, waterLPerDay: 0.05 },
          { id: "5", name: "Balık", species: "Diğer", foodGPerDay: 0, waterLPerDay: 0 },
        ],
      }),
    );
    // (60 + 50) × 14 = 1.540 g → 1,6 kg
    expect(target(r, "kedi-mamasi-kuru")).toMatchObject({ quantity: 1.6, unit: "kg" });
    expect(target(r, "kedi-mamasi-kuru").reason).toContain("Pamuk (kedi) 60 g + Tekir (kedi) 50 g = 110 g/gün × 14 gün = 1.540 g → 1,6 kg");
    // 300 × 14 = 4.200 g = 4,2 kg
    expect(target(r, "kopek-mamasi-kuru")).toMatchObject({ quantity: 4.2, unit: "kg" });
    expect(target(r, "kopek-mamasi-kuru").reason).toContain("4.200 g = 4,2 kg");
    // 15 × 14 = 210 g → 0,3 kg
    expect(target(r, "evcil-hayvan-mamasi")).toMatchObject({ quantity: 0.3, unit: "kg" });
    expect(r.notes.some((n) => n.includes("katalogda ayrı kalem yok"))).toBe(false);
  });

  it("evcil hayvan yoksa mama hedefi yok", () => {
    const r = computeTargets(fixtureInput());
    const petSlugs = new Set(["kedi-mamasi-kuru", "kopek-mamasi-kuru", "evcil-hayvan-mamasi"]);
    expect(r.targets.some((t) => petSlugs.has(t.slug))).toBe(false);
  });

  it("mama kalemi katalogda yoksa eski not kalır", () => {
    const catalog = CATALOG.filter((i) => !i.ruleKey?.startsWith("pets."));
    const r = computeTargets(fixtureInput({ catalog, pets: [{ id: "c", name: "Pamuk", species: "kedi", foodGPerDay: 60, waterLPerDay: 0.25 }] }));
    expect(r.notes.some((n) => n.includes("Pamuk: 60 g × 14 gün = 840 g"))).toBe(true);
  });

  it("çanta planında 3 gün", () => {
    const r = computeTargets(
      fixtureInput({ plan: { days: 3, evacuation: true }, pets: [{ id: "c", name: "Pamuk", species: "kedi", foodGPerDay: 60, waterLPerDay: 0.25 }] }),
    );
    expect(target(r, "kedi-mamasi-kuru").quantity).toBe(0.2); // 180 g → 0,2 kg
  });

  it("mama stoğu eksikte görünür (kg ↔ g)", () => {
    const r = computeTargets(fixtureInput({ pets: [{ id: "c", name: "Pamuk", species: "kedi", foodGPerDay: 60, waterLPerDay: 0.25 }] }));
    const [line] = computeStock({
      targets: [target(r, "kedi-mamasi-kuru")],
      lots: [lot({ id: "m", slug: "kedi-mamasi-kuru", quantity: 500, unit: "g", dateType: "TETT", expiresOn: "2027-06-01" })],
      today: TODAY,
      days: 14,
      evacuation: false,
      params: DEFAULT_PARAMS,
      catalog: CATALOG,
    });
    expect(line.current).toBe(0.5);
    expect(line.gap).toBe(0.4);
  });
});

describe("paket kalorisi kaynağı ve tercih edilen ürünle yuvarlama (SPEC §5.3, §6.2)", () => {
  it("tercih edilen ürünün etiket kalorisi: gerekçede 'etiketten'", () => {
    const r = computeTargets(
      fixtureInput({ preferredPacks: { "hazir-yemek-konservesi": { size: 400, unit: "g", name: "Etli fasulye", kcalPerPack: 450 } } }),
    );
    const t = target(r, "hazir-yemek-konservesi");
    expect(t.pack).toMatchObject({ size: 450, unit: "kcal", productName: "Etli fasulye" });
    expect(t.reason).toContain(`Paket kalorisi etiketten: Etli fasulye, 450 kcal/paket → ≈ ${t.pack!.count} paket.`);
  });

  it("etiket kalorisi yoksa: 'kategori tahmini'", () => {
    const r = computeTargets(fixtureInput());
    const t = target(r, "hazir-yemek-konservesi");
    expect(t.reason).toContain("Paket kalorisi kategori tahmini: 400 kcal/paket");
    const p = computeTargets(
      fixtureInput({ preferredPacks: { "hazir-yemek-konservesi": { size: 800, unit: "g", name: "Büyük kutu", kcalPerPack: null } } }),
    );
    expect(target(p, "hazir-yemek-konservesi").reason).toContain("Büyük kutu paket boyutu × kategorinin kalori yoğunluğu");
  });

  it("ölçü birimli hedefte tercih edilen ürünün paketi gerekçede", () => {
    const r = computeTargets(fixtureInput({ preferredPacks: { "icme-suyu": { size: 19, unit: "L", name: "Damacana", kcalPerPack: null } } }));
    const t = target(r, "icme-suyu");
    expect(t.pack).toMatchObject({ size: 19, unit: "L", productName: "Damacana" });
    expect(t.reason).toContain(`Paket yuvarlama tercih edilen üründen: Damacana (19 L) → ${t.pack!.count} paket.`);
  });
});
