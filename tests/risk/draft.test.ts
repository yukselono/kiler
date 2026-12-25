/** Plan formunda öneriyi izleme (SPEC §5.23). */
import { describe, expect, it } from "vitest";
import { changePlace, chooseRisks, type PlanDraft, suggestRisks } from "@/lib/risk/draft";

const home = { floor: "mid" } as const;
const draft = (city: string, district = ""): PlanDraft => ({ plan: { days: 14, outages: ["power"], evacuation: false }, place: { country: "TR", city, district }, bag: true });

describe("plan taslağı", () => {
  it("ilk seçimde öneri olduğu gibi gelir, sonra değişen riskleri izler", () => {
    const a = suggestRisks(draft("Ankara"), home);
    expect(a.plan).toMatchObject({ days: 7, risks: { deprem: "auto", sel: "auto" } });
    expect(a.bag).toBe(false);
    const b = chooseRisks(a, { ...a.plan.risks, salgin: "auto" }, home);
    expect(b.plan.days).toBe(14);
    expect(chooseRisks(b, a.plan.risks!, home).plan.days).toBe(7);
  });

  it("hanenin elle değiştirdiği süre, kesinti ve çanta kalır", () => {
    const a = suggestRisks(draft("Ankara"), home);
    const mine: PlanDraft = { ...a, bag: true, plan: { ...a.plan, days: 30, outages: ["water"] } };
    const b = chooseRisks(mine, { ...a.plan.risks, siber: "high" }, home);
    expect([b.plan.days, b.plan.outages, b.bag]).toEqual([30, ["water"], true]);
  });

  it("yer değişince önerilenler yenilenir, hanenin kendi seçtiği kalır", () => {
    const a = suggestRisks(draft("Ankara"), home);
    const own = chooseRisks(a, { ...a.plan.risks, siber: "auto", deprem: "low" }, home);
    const b = changePlace(own, { country: "TR", city: "İstanbul", district: "Kadıköy" }, home);
    expect(b.plan.risks).toMatchObject({ siber: "auto", deprem: "low", tsunami: "auto" });
    expect(b.plan.risks!.soguk).toBeUndefined();
    // Risk seçilmemiş plan yer değişince de genel kalır
    expect(changePlace(draft("Ankara"), { country: "TR", city: "Hatay", district: "" }, home).plan.risks).toBeUndefined();
  });
});
