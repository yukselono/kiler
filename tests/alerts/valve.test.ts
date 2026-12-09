/** Valf tipi uyumsuz kartuşlar (SPEC §6.4): mevcut stok uyarısının mesajına açıklama eklenir. */
import { describe, expect, it } from "vitest";
import { evaluate } from "@/lib/alerts/evaluate";
import type { AlertStockLine } from "@/lib/alerts/types";
import { makeState } from "./helpers";

const TODAY = "2026-12-09";

const line = (over: Partial<AlertStockLine>): AlertStockLine => ({
  planId: "plan-1",
  planName: "Ev — 14 gün",
  slug: "kamp-ocagi-kartus",
  name: "Kamp ocağı kartuşu",
  priority: "kritik",
  quantity: 11,
  current: 6,
  unit: "adet",
  ratio: 6 / 11,
  ...over,
});

describe("valf tipi uyumsuz kartuşlar", () => {
  it("kritik eksik uyarısı uyumsuz kartuşları açıklar", () => {
    const note = "3 adet kartuş ocağın valf tipine (Bütan kartuş (MSF-1a)) uymuyor; sayılmadı.";
    const [c] = evaluate(makeState({ stockLines: [line({ stockNote: note })] }), TODAY);
    expect(c.rule).toBe("MISSING_CRITICAL");
    expect(c.message).toBe(`Hedef 11 adet, mevcut 6 adet, eksik 5 adet (Ev — 14 gün). ${note}`);
  });

  it("hedefin altında uyarısı da açıklar; not yoksa mesaj değişmez", () => {
    const [a, b] = evaluate(
      makeState({
        stockLines: [
          line({ slug: "a", priority: "onemli", current: 2, ratio: 2 / 11, stockNote: "Not." }),
          line({ slug: "b", priority: "onemli", current: 2, ratio: 2 / 11 }),
        ],
      }),
      TODAY,
    );
    expect(a.message?.endsWith(" Not.")).toBe(true);
    expect(b.message).toBe("Karşılanma %18: 2 / 11 adet (Ev — 14 gün).");
  });
});
