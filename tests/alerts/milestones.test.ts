import { describe, expect, it } from "vitest";
import { evaluate } from "@/lib/alerts/evaluate";
import { diapersPerDay } from "@/lib/alerts/rules/milestones";
import { DEFAULT_PARAMS } from "@/lib/engine/params";
import { makePerson, makeState, only } from "./helpers";

const milestones = (people: ReturnType<typeof makePerson>[], today: string) =>
  only(evaluate(makeState({ people }), today), "AGE_MILESTONE");

describe("AGE_MILESTONE (SPEC §5.10)", () => {
  it("AC-ENG-03 (uyarı yarısı): 2026-06-01 doğumlu bebek 2027-06-01'de 'm12' üretir", () => {
    const baby = makePerson("baby", "2026-06-01", { usesDiapers: true, infantFeeding: "formula" });
    const cs = milestones([baby], "2027-06-01");
    expect(cs).toHaveLength(1);
    const [c] = cs;
    expect(c).toMatchObject({
      subjectType: "person",
      subjectId: "baby",
      threshold: "m12",
      severity: "medium",
      channel: "instant",
      title: "Bebek 12 aylık oldu",
    });
    expect(c.payload).toMatchObject({
      milestone: "m12",
      unit: "month",
      value: 12,
      milestoneDate: "2027-06-01",
      ageMonths: 12,
      targetDiffs: [],
    });
    // 12 ay: mama numarası / devam sütü, UHT süt, bez 7 → 6 (motorun 6/gün'e düşüşü), 3 aylık beden kontrolü — tek adayda
    expect(c.payload.items.map((i) => i.key)).toEqual(["formula_stage", "uht_milk", "diaper_count", "size_check"]);
    expect(c.message).toContain("Günlük bez varsayımı: 7 → 6 adet.");
    expect(c.message).toContain("Etiketi kontrol edin");
  });

  it("6 ay: su ihtiyacı başlar, bez 8 → 7, beden kontrolü; iki listeden gelen ay tek adayda birleşir", () => {
    const cs = milestones([makePerson("baby", "2026-06-01", { usesDiapers: true })], "2026-12-01");
    expect(cs.map((c) => c.threshold)).toEqual(["m6"]);
    expect(cs[0].payload.items.map((i) => i.key)).toEqual(["water_start", "diaper_count", "size_check"]);
    expect(cs[0].message).toContain("8 → 7 adet");
  });

  it("4 ay: ek gıda için 'doktorunuzla konuşun'", () => {
    const [c] = milestones([makePerson("baby", "2026-06-01")], "2026-10-01");
    expect(c.threshold).toBe("m4");
    expect(c.payload.items.map((i) => i.key)).toEqual(["complementary_food"]);
    expect(c.message).toContain("Doktorunuzla konuşun");
  });

  it("her 3 ayda bir beden kontrolü (bez kullanmıyorsa yalnızca uyku tulumu)", () => {
    const [c] = milestones([makePerson("baby", "2026-06-01")], "2027-03-01");
    expect(c.threshold).toBe("m9");
    expect(c.payload.items).toEqual([{ key: "size_check", message: "Uyku tulumunun bedenini kontrol edin." }]);
    expect(milestones([makePerson("baby", "2026-06-01")], "2029-06-01").map((c) => c.threshold)).toEqual(["m36"]);
    expect(milestones([makePerson("baby", "2026-06-01")], "2029-09-01")).toEqual([]); // 39 ay: yok
  });

  it("24 ay: bebek modülünden çıkış", () => {
    const [c] = milestones([makePerson("baby", "2026-06-01", { usesDiapers: true })], "2028-06-10");
    expect(c.threshold).toBe("m24");
    expect(c.payload.items.map((i) => i.key)).toEqual(["leave_baby_module", "diaper_count", "size_check"]);
    expect(c.message).toContain("6 → 5 adet");
  });

  it("pencere: eşik günü dahil, + milestoneWindowDays hariç; önceki eşikler geri doldurulmaz", () => {
    const baby = makePerson("baby", "2026-06-01");
    expect(milestones([baby], "2027-05-31").map((c) => c.threshold)).toEqual([]);
    expect(milestones([baby], "2027-06-30").map((c) => c.threshold)).toEqual(["m12"]);
    expect(milestones([baby], "2027-07-01").map((c) => c.threshold)).toEqual([]);
    // 5 aylıkken eklenen bebek: geçmiş m3 / m4 üretilmez
    expect(milestones([baby], "2026-11-05")).toEqual([]);
  });

  it("yıl eşikleri (kalori bandı): 4, 9, 14, 19, 60", () => {
    const child = makePerson("cocuk", "2022-03-10");
    expect(milestones([child], "2026-03-10").map((c) => c.threshold)).toEqual(["y4"]);
    const adult = makePerson("anne", "1966-01-01");
    const [c] = milestones([adult], "2026-01-15");
    expect(c).toMatchObject({ threshold: "y60", title: "anne 60 yaşına girdi" });
    expect(c.payload.items.map((i) => i.key)).toEqual(["kcal_band"]);
    expect(milestones([makePerson("x", "1995-01-01")], "2026-01-15")).toEqual([]); // 31 yaş listede yok
  });

  it("doğum tarihi gelecekteyse ya da geçersizse eşik yok", () => {
    expect(milestones([makePerson("p", "2027-01-01")], "2026-12-09")).toEqual([]);
    expect(milestones([makePerson("p", "2026-13-01")], "2026-12-09")).toEqual([]);
  });

  it("bez varsayımı motor bantlarından okunur", () => {
    const bands = DEFAULT_PARAMS.hygiene.diaperBands;
    expect([0, 1, 5, 6, 11, 12, 23, 24, 40].map((m) => diapersPerDay(m, bands))).toEqual([10, 8, 8, 7, 7, 6, 6, 5, 5]);
  });
});
