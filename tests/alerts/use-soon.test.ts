/** Tüketim planı ve USE_SOON (SPEC §5.21). */
import { describe, expect, it } from "vitest";
import { evaluate } from "@/lib/alerts/evaluate";
import { mergeParams } from "@/lib/engine/params";
import { timelineScale } from "@/lib/dashboard/timeline";
import { buildUsePlan, type UseLot } from "@/lib/inventory/use-plan";
import { eaterCount, monthlyRate } from "@/lib/inventory/use-rate";
import { makeLot, makeState } from "./helpers";

const S = { packsPerMonth: 2, marginDays: 30, people: 2 };
const lot = (id: string, expiry: string | null, over: Partial<UseLot> = {}): UseLot => ({
  id,
  slug: "baklagil-konservesi",
  name: "Haşlanmış nohut",
  category: "Gıda",
  quantity: 4,
  unit: "kutu",
  dateType: "TETT",
  expiry,
  ...over,
});
const rules = (state: Parameters<typeof evaluate>[0], day: string) => evaluate(state, day).filter((c) => c.rule === "USE_SOON" || c.rule === "EXPIRY_SOON");

describe("buildUsePlan", () => {
  it("4 kutu nohut, Kasım 2027: 1 ay pay + 2 ay tüketim → eylül başı", () => {
    const at = (day: string) => buildUsePlan([lot("a", "2027-11-30")], day, S)[0];
    expect(at("2026-12-23")).toMatchObject({ kind: "consume", start: "2027-09-01", due: false, tooMany: false });
    expect(at("2027-08-31").due).toBe(false);
    expect(at("2027-09-01").due).toBe(true);
  });

  it("aynı ürünün lotları sırayla tüketilir: öndeki, sonrakine yer açacak kadar erken başlar", () => {
    const plan = buildUsePlan([lot("b", "2027-12-31"), lot("a", "2027-11-30")], "2027-01-01", S);
    expect(plan.map((e) => [e.lotId, e.start])).toEqual([
      ["a", "2027-08-03"],
      ["b", "2027-10-02"],
    ]);
    // Başka ürün etkilenmez
    expect(buildUsePlan([lot("a", "2027-11-30"), lot("c", "2027-12-31", { name: "Haşlanmış fasulye" })], "2027-01-01", S)[0].start).toBe("2027-09-01");
  });

  it("yetişmeyecek miktar işaretlenir; ilaç ve pil miktardan bağımsız 60 gün önce yenilenir; geçmiş ve tarihsiz atlanır", () => {
    const plan = buildUsePlan(
      [
        lot("cok", "2027-03-31", { name: "Makarna", quantity: 20 }),
        lot("pil", "2027-06-30", { name: "Pil", dateType: "SKT", quantity: 40 }),
        lot("eski", "2026-12-31"),
        lot("yok", null),
        lot("kontrol", "2027-05-01", { dateType: "check" }),
      ],
      "2027-01-01",
      S,
    );
    expect(plan).toMatchObject([
      { lotId: "cok", due: true, tooMany: true },
      { lotId: "pil", kind: "replace", start: "2027-05-01", due: false, tooMany: false },
    ]);
  });

  it("kaloriyle girilen stok pakete çevrilir, 4.800 kcal 4.800 paket sayılmaz", () => {
    const plan = (kcalPerPack: number | null) => buildUsePlan([lot("k", "2028-01-31", { quantity: 1600, unit: "kcal", kcalPerPack })], "2027-01-01", S)[0];
    expect(plan(400)).toMatchObject({ start: buildUsePlan([lot("p", "2028-01-31")], "2027-01-01", S)[0].start, tooMany: false });
    expect(plan(null).tooMany).toBe(false);
  });

  it("g ve kg aynı hesaplanır; su kişi sayısına göre", () => {
    const start = (over: Partial<UseLot>, s = S) => buildUsePlan([lot("x", "2028-01-31", over)], "2027-01-01", s)[0].start;
    expect(start({ quantity: 2000, unit: "g" })).toBe(start({ quantity: 2, unit: "kg" }));
    const water = { category: "Su", quantity: 90, unit: "L" };
    expect(start(water)).toBe("2027-12-02");
    expect(start(water, { ...S, people: 6 })).toBe("2027-12-22");
  });
});

describe("monthlyRate", () => {
  it.each([
    ["Haşlanmış nohut", "baklagil-konservesi", 2],
    ["Haşlanmış kuru fasulye", "kuru-baklagil", 2],
    ["Süzme mercimek çorbası", "kuru-baklagil", 4],
    ["Kırmızı mercimek", "kuru-baklagil", 1],
    ["Nohutlu bulgur pilavı", "hazir-yemek-konservesi", 2],
    ["Pilavlık bulgur", "kuru-gida", 1],
    ["Makarna", "kuru-gida", 4],
    ["Baldo pirinç", "kuru-gida", 1.5],
    ["İyotlu sofra tuzu", "tuz", 0.3],
    ["Tuzlu kraker", "pismesiz-karbonhidrat", 4],
    ["Çiçek balı", "seker-bal", 0.5],
    ["Ton balığı 3×80 g", "protein-konservesi", 4],
    ["Fıstık ezmesi", "enerji-yogun", 1],
    ["UHT süt 1 L", "kahvaltilik-sut", 8],
    ["Bebek maması (formül)", "bebek-mamasi", 4],
    ["Pişirme gerektiren kuru gıda (pirinç, bulgur, makarna)", "kuru-gida", 2],
    ["Bilinmeyen marka", "ozel-kalem", 2],
  ])("%s", (name, slug, rate) => {
    expect(monthlyRate(slug, name)).toBe(rate);
  });

  it("kişi sayısına oranlanır: 4 kutu nohut 1 kişide 4 ay, 2 kişide 2 ay, 4 kişide 1 ay; hayvan ve bebek maması değişmez", () => {
    const start = (people: number, over: Partial<UseLot> = {}) => buildUsePlan([lot("x", "2027-11-30", over)], "2027-01-01", { ...S, people })[0].start;
    expect([1, 2, 4].map((n) => start(n))).toEqual(["2027-07-03", "2027-09-01", "2027-10-01"]);
    const cat = { slug: "kedi-mamasi-kuru", name: "Kuru kedi maması" };
    expect(start(4, cat)).toBe(start(1, cat));
    const baby = { slug: "bebek-mamasi", name: "Bebek maması", category: "Bebek" };
    expect(start(4, baby)).toBe(start(1, baby));
  });

  it("eaterCount: 12 aydan küçük bebek sayılmaz, doğum gününde sayılır; kişi yoksa iki", () => {
    const people = [{ birthDate: "1990-05-01" }, { birthDate: "2020-05-01" }, { birthDate: "2026-06-15" }];
    expect(eaterCount(people, "2027-06-14")).toBe(2);
    expect(eaterCount(people, "2027-06-15")).toBe(3);
    expect(eaterCount([], "2027-01-01")).toBe(2);
  });

  it("aynı miktar ve tarihte tuz, makarnadan önce başlar; genel hız ikisini de ölçekler", () => {
    const start = (name: string, packsPerMonth = 2) => buildUsePlan([lot("x", "2029-01-31", { name })], "2027-01-01", { ...S, packsPerMonth })[0].start;
    expect(start("Tuz") < start("Makarna")).toBe(true);
    expect(start("Makarna", 4) > start("Makarna")).toBe(true);
    expect(start("Tuz", 4) > start("Tuz")).toBe(true);
  });
});

describe("USE_SOON", () => {
  const state = makeState({ lots: [makeLot("n", { name: "Haşlanmış nohut", expiresOn: "2027-11-30", datePrecision: "month" })] });

  it("başlangıç günü özete girer; 60 gün kala sözü EXPIRY_SOON alır, ikisi birden durmaz", () => {
    expect(rules(state, "2027-08-31")).toEqual([]);
    const [c, ...rest] = rules(state, "2027-09-01");
    expect(rest).toEqual([]);
    expect(c).toMatchObject({ rule: "USE_SOON", threshold: "2027-11-30", channel: "digest", severity: "medium", title: "Haşlanmış nohut: tüketmeye başlayın" });
    expect(c.message).toContain("4 adet · TETT Kas 2027");
    expect(rules(state, "2027-10-01").map((x) => x.rule)).toEqual(["EXPIRY_SOON"]);
  });

  it("hız katsayısı değişince başlangıç da değişir; pil için üretilmez", () => {
    expect(rules({ ...state, params: mergeParams({ alerts: { usePacksPerMonth: 1 } }) }, "2027-07-05")).toHaveLength(1);
    expect(rules(makeState({ lots: [makeLot("p", { dateType: "SKT", quantity: 80, expiresOn: "2027-11-30" })] }), "2027-09-05")).toEqual([]);
  });
});

describe("timelineScale", () => {
  it("eksen en az 6, en çok 36 ay; uzak tarih kenara yapışır; işaretler kenarlara binmez", () => {
    expect(timelineScale("2026-12-23", ["2027-01-10"]).months).toBe(6);
    const far = timelineScale("2026-12-23", ["2027-11-30", "2036-12-31"]);
    expect(far.months).toBe(36);
    expect(far.at("2036-12-31")).toBe(100);
    expect(far.at("2026-12-23")).toBe(0);
    expect(far.ticks.map((t) => t.label)).toEqual(["2028", "Tem", "2029", "Tem"]);
  });
});
