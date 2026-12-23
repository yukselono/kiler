/** Tüketim planı ve USE_SOON (SPEC §5.21). */
import { describe, expect, it } from "vitest";
import { evaluate } from "@/lib/alerts/evaluate";
import { mergeParams } from "@/lib/engine/params";
import { timelineScale } from "@/lib/dashboard/timeline";
import { buildUsePlan, type UseLot } from "@/lib/inventory/use-plan";
import { householdUse } from "@/lib/inventory/household-use";
import { monthlyPace, paceKey } from "@/lib/inventory/use-rate";
import { makeLot, makeState } from "./helpers";

const PARAMS = mergeParams();
const adults = (n: number) => householdUse(Array.from({ length: n }, () => ({ birthDate: "1990-05-01" })), "2027-01-01", PARAMS);
const S = { packsPerMonth: 2, marginDays: 30, use: adults(2), formulaBoxG: 400 };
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
    expect(start(water, { ...S, use: adults(6) })).toBe("2027-12-22");
  });
});

describe("monthlyPace", () => {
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
    expect(monthlyPace(slug, name).rate).toBe(rate);
  });

  it("kişi sayısına oranlanır: 4 kutu nohut 1 kişide 4 ay, 2 kişide 2 ay, 4 kişide 1 ay; hayvan ve bebek maması değişmez", () => {
    const start = (people: number, over: Partial<UseLot> = {}) => buildUsePlan([lot("x", "2027-11-30", over)], "2027-01-01", { ...S, use: adults(people) })[0].start;
    expect([1, 2, 4].map((n) => start(n))).toEqual(["2027-07-03", "2027-09-01", "2027-10-01"]);
    const cat = { slug: "kedi-mamasi-kuru", name: "Kuru kedi maması" };
    expect(start(4, cat)).toBe(start(1, cat));
    const baby = { slug: "bebek-mamasi", name: "Bebek maması", category: "Bebek" };
    expect(start(4, baby)).toBe(start(1, baby));
  });

  it("aynı miktar ve tarihte tuz, makarnadan önce başlar; genel hız ikisini de ölçekler", () => {
    const start = (name: string, packsPerMonth = 2) => buildUsePlan([lot("x", "2029-01-31", { name })], "2027-01-01", { ...S, packsPerMonth })[0].start;
    expect(start("Tuz") < start("Makarna")).toBe(true);
    expect(start("Makarna", 4) > start("Makarna")).toBe(true);
    expect(start("Tuz", 4) > start("Tuz")).toBe(true);
  });
});

describe("householdUse: çocuk ve bebek", () => {
  const today = "2027-01-15";
  const evIn = (...people: Parameters<typeof householdUse>[0][number][]) => householdUse(people, today, PARAMS);
  const now = (...people: Parameters<typeof evIn>) => {
    const { eaters, ...rest } = evIn(...people).at(today);
    return { ...rest, eaters: eaters.meal };
  };
  const born = (birthDate: string, over = {}) => ({ birthDate, ...over });

  it("çocuk yaşına göre yetişkinden az yer; 12–24 ay 0,4; 12 aydan küçük kilerden yemez", () => {
    const share = (birthDate: string) => now(born("1990-01-01"), born(birthDate)).eaters - 1;
    const [baby, toddler, three, eight, adult] = ["2026-06-15", "2025-10-15", "2024-01-15", "2019-01-15", "2000-01-15"].map(share);
    expect(baby).toBe(0);
    expect(toddler).toBeCloseTo(0.4);
    expect(three).toBeGreaterThan(0.4);
    expect(three).toBeLessThan(eight);
    expect(eight).toBeLessThan(1);
    expect(adult).toBe(1);
  });

  it("yaş sınırları doğum gününde değişir", () => {
    expect(now(born("1990-01-01"), born("2026-01-16")).eaters).toBe(1);
    expect(now(born("1990-01-01"), born("2026-01-15")).eaters).toBeCloseTo(1.4);
    expect(now(born("2009-01-15")).eaters).toBe(1);
  });

  it("su: çocuk 2/3 yetişkin; anne sütü alan küçük bebek içmez; mama suyu sayılır", () => {
    const adult = born("1990-01-01");
    expect(now(adult, born("2019-01-15")).drinkers).toBeCloseTo(1 + 2 / 3);
    expect(now(adult, born("2026-11-15", { infantFeeding: "breast" })).drinkers).toBe(1);
    expect(now(adult, born("2026-11-15", { infantFeeding: "formula", formulaMlPerDay: 1000 })).drinkers).toBeCloseTo(1 + 1.2 / 3);
  });

  it("mama ve kavanoz bebeğin ihtiyacıyla biter; iki bebek iki kat; 2 yaşında durur", () => {
    const baby = born("2026-06-15", { infantFeeding: "formula", formulaMlPerDay: 800 });
    expect(now(baby)).toMatchObject({ formulaGPerDay: 120, jarsPerDay: 2 });
    expect(now(baby, baby).formulaGPerDay).toBe(240);
    expect(now(born("2025-01-15", { infantFeeding: "formula" }))).toMatchObject({ formulaGPerDay: 0, jarsPerDay: 0 });
    // 9 kutu × 400 g = 3.600 g ÷ 120 g = 30 gün + 30 gün pay
    const formula = { slug: "bebek-mamasi", name: "Bebek maması", category: "Bebek" };
    const start = (over: Partial<UseLot>) => buildUsePlan([lot("m", "2027-12-31", { ...formula, ...over })], today, { ...S, use: evIn(baby) })[0].start;
    expect(start({ quantity: 9, unit: "kutu" })).toBe("2027-11-01");
    expect(start({ quantity: 3600, unit: "g" })).toBe("2027-11-01");
    expect(start({ slug: "ek-gida-kavanoz", name: "Ek gıda", quantity: 60, unit: "adet" })).toBe("2027-11-01");
  });

  it("kişi girilmemişse iki yetişkin varsayılır", () => {
    expect(now()).toMatchObject({ eaters: 2, drinkers: 2, formulaGPerDay: 0, jarsPerDay: 0 });
  });
});

describe("büyüme, hamilelik, emzirme, ürün farkı", () => {
  const today = "2027-01-15";
  const adult = (over = {}) => ({ birthDate: "1990-01-01", ...over });
  const evIn = (people: Parameters<typeof householdUse>[0], pets: Parameters<typeof householdUse>[3] = []) => householdUse(people, today, PARAMS, pets);
  const startOf = (use: ReturnType<typeof evIn>, over: Partial<UseLot> = {}, expiry = "2029-11-30") => buildUsePlan([lot("x", expiry, over)], today, { ...S, use })[0];

  it("uzak tarihli üründe çocuğun büyüyeceği sayılır: başlangıç, bugünkü yaştaki paya göre daha geç", () => {
    const baby = evIn([adult(), adult(), { birthDate: "2026-06-15" }]);
    expect(baby.at(today).eaters.meal).toBe(2);
    expect(baby.at("2027-06-15").eaters.meal).toBeCloseTo(2.4);
    expect(startOf(baby).start > startOf(evIn([adult(), adult()])).start).toBe(true);
  });

  it("hamilelik ve emzirme payı ekler, dönem bitince kalkar", () => {
    const pregnant = evIn([adult({ pregnancyDue: "2027-04-15" })]);
    expect(pregnant.at(today).eaters.meal).toBeGreaterThan(1.1);
    expect(pregnant.at("2027-05-01").eaters.meal).toBeLessThan(pregnant.at(today).eaters.meal);
    const nursing = evIn([adult({ breastfeedingForPersonId: "b" }), { id: "b", birthDate: "2026-12-15", infantFeeding: "breast" }]);
    expect(nursing.at(today).eaters.meal).toBeCloseTo(1 + 330 / 2200);
    expect(nursing.at(today).drinkers).toBeCloseTo(1 + 1 / 3);
    expect(nursing.at("2028-01-01").eaters.meal).toBeCloseTo(1.4);
    expect(nursing.at("2029-01-01").drinkers).toBeCloseTo(1 + 2 / 3);
  });

  it("doğacak bebek doğum gününden sonra sayılır; kişi olarak girilince iki kez sayılmaz", () => {
    const due = "2027-04-15";
    const mother = adult({ id: "a", pregnancyDue: due });
    const expecting = evIn([mother]);
    expect(expecting.at("2027-04-14").eaters.meal).toBeGreaterThan(1.1);
    expect(expecting.at("2027-05-01").eaters.meal).toBeCloseTo(1 + 330 / 2200);
    expect(expecting.at("2027-05-01").drinkers).toBeCloseTo(1 + 1 / 3);
    expect(expecting.at("2027-04-14").jarsPerDay).toBe(0);
    expect(expecting.at("2027-10-20").jarsPerDay).toBe(2);
    expect(expecting.at("2028-05-01").eaters.meal).toBeCloseTo(1.4);
    // Erken doğup girilen bebek: beklenen bebek ayrıca sayılmaz
    const both = evIn([mother, { id: "b", birthDate: "2027-01-10", infantFeeding: "breast" }]);
    expect(both.at("2028-05-01").eaters.meal).toBeCloseTo(1.4);
    // Tarih yeni geçti, bebek henüz girilmedi: sayılır; uzun süre geçtiyse sayılmaz
    expect(evIn([adult({ id: "a", pregnancyDue: "2027-01-01" })]).at("2028-05-01").eaters.meal).toBeCloseTo(1.4);
    expect(evIn([adult({ id: "a", pregnancyDue: "2026-10-01" })]).at("2028-05-01").eaters.meal).toBe(1);
  });

  it("çocuk sütü yetişkinden çok, çayı hiç tüketmez; küçük bebek tuz yemez", () => {
    const { eaters } = evIn([adult(), { birthDate: "2020-01-01" }, { birthDate: "2025-10-01" }]).at(today);
    expect(eaters.milk).toBe(4);
    expect(eaters.tea).toBe(1);
    expect(eaters.salt).toBeLessThan(eaters.meal);
    expect(monthlyPace("kahvaltilik-sut", "UHT süt 1 L").diet).toBe("milk");
    expect(monthlyPace("x", "Türk kahvesi").diet).toBe("tea");
  });

  it("bebek büyüyünce mama durur: 2 yaşından sonrasına kalan stok yetişmez", () => {
    const use = evIn([adult(), { birthDate: "2025-04-15", infantFeeding: "formula", formulaMlPerDay: 800 }]);
    const formula = { slug: "bebek-mamasi", name: "Bebek maması", category: "Bebek", unit: "kutu" };
    expect(startOf(use, { ...formula, quantity: 9 })).toMatchObject({ tooMany: false });
    expect(startOf(use, { ...formula, quantity: 9 }).start < "2027-04-15").toBe(true);
    expect(startOf(use, { ...formula, quantity: 60 }).tooMany).toBe(true);
  });

  it("kuru mama kayıtlı hayvanların gramına göre; kayıt yoksa tablo hızı", () => {
    const cat = { slug: "kedi-mamasi-kuru", name: "Kedi maması (kuru)", category: "Evcil", quantity: 3, unit: "kg" };
    const start = (pets: { species: string; foodGPerDay: number }[]) => startOf(evIn([adult()], pets), cat, "2027-12-31").start;
    expect(start([{ species: "Kedi", foodGPerDay: 50 }])).toBe("2027-10-02");
    expect(start([{ species: "Kedi", foodGPerDay: 50 }, { species: "kedi", foodGPerDay: 50 }])).toBe("2027-11-01");
    expect(start([{ species: "Köpek", foodGPerDay: 300 }])).toBe(start([]));
  });

  it("hanenin girdiği hız tahminin yerine geçer; başka ürünü ve genel hızı etkilemez", () => {
    const rates = { [paceKey("baklagil-konservesi", "Haşlanmış nohut", "kutu")]: 4 };
    const plan = (name: string, packsPerMonth = 2) => buildUsePlan([lot("x", "2027-11-30", { name })], today, { ...S, rates, packsPerMonth })[0].start;
    expect(plan("Haşlanmış nohut")).toBe("2027-10-01");
    expect(plan("Haşlanmış nohut", 1)).toBe("2027-10-01");
    expect(plan("Haşlanmış fasulye")).toBe("2027-09-01");
  });

  it("yetişmeyen lot, arkasındakini de yetişmez yapmaz", () => {
    const plan = buildUsePlan([lot("a", "2027-02-28", { quantity: 50 }), lot("b", "2028-06-30")], today, S);
    expect(plan.map((e) => e.tooMany)).toEqual([true, false]);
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

  it("uyarı da çocukları yaşına göre sayar: iki yetişkin ve iki çocukla başlangıç, dört yetişkinden erken", () => {
    const person = (id: string, birthDate: string) => ({ id, nickname: id, birthDate, usesDiapers: false, infantFeeding: null });
    const start = (births: string[]) =>
      (evaluate({ ...state, people: births.map((b, i) => person(String(i), b)) }, "2027-09-25").find((c) => c.rule === "USE_SOON")?.payload as { startOn: string } | undefined)?.startOn;
    const family = start(["1990-01-01", "1990-01-01", "2019-01-01", "2023-01-01"])!;
    expect(family > "2027-09-01").toBe(true);
    expect(family < "2027-10-01").toBe(true);
    expect(start(["1990-01-01", "1990-01-01", "1990-01-01", "1990-01-01"])).toBeUndefined();
  });

  it("hız katsayısı değişince başlangıç da değişir; pil için üretilmez", () => {
    expect(rules({ ...state, params: mergeParams({ alerts: { usePacksPerMonth: 1 } }) }, "2027-07-05")).toHaveLength(1);
    expect(rules(makeState({ lots: [makeLot("p", { dateType: "SKT", quantity: 80, expiresOn: "2027-11-30" })] }), "2027-09-05")).toEqual([]);
  });
});

describe("timelineScale", () => {
  it("eksen en az 6, en çok 36 ay; uzak tarih kenara yapışır; yakın tarih okunacak kadar yer kaplar", () => {
    expect(timelineScale("2026-12-23", ["2027-01-10"]).months).toBe(6);
    const far = timelineScale("2026-12-23", ["2027-11-30", "2036-12-31"]);
    expect(far.months).toBe(36);
    expect(far.at("2036-12-31")).toBe(100);
    expect(far.at("2026-12-23")).toBe(0);
    expect(far.ticks.map((t) => t.label)).toEqual(["3 ay", "6 ay", "1 yıl", "2 yıl"]);
    expect(far.at("2027-01-13")).toBeGreaterThan(12);
  });
});
