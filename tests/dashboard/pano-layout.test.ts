/** Panonun geniş ekran ızgarası (SPEC §5.13): iki sütun aynı yerde biter. */
import { describe, expect, it } from "vitest";
import { panoLayout, type PanoContent } from "@/lib/dashboard/pano-layout";

const base: PanoContent = { hero: true, check: false, today: 0, upcoming: 0, gaps: 2, gapButton: false, entries: 51, consume: 0, next: 51 };
const layout = (over: Partial<PanoContent> = {}) => panoLayout({ ...base, ...over });

describe("panoLayout", () => {
  it("sakin günde kritik eksik öne çıkan kartın yanında durur; sıradakiler çizelge kadar uzar", () => {
    expect(layout()).toEqual({ areas: '"hero today" "hero gaps" "chart next"', rows: 5, next: 8 });
  });

  it("işler çoksa kritik eksik çizelgenin altına iner, sıradakiler ikisi kadar uzar", () => {
    expect(layout({ today: 6, gaps: 5, gapButton: true, consume: 3, next: 40 })).toEqual({ areas: '"hero today" "chart next" "gaps next"', rows: 5, next: 8 });
  });

  it("sıradaki ürün kalmadıysa kritik eksik sağ sütunda durur, çizelge uzar", () => {
    expect(layout({ today: 6, gaps: 5, gapButton: true, entries: 14, consume: 14, next: 0 })).toEqual({ areas: '"hero today" "chart gaps" "chart next"', rows: 10, next: 0 });
  });

  it("telefonda görünen satırların altına inmez, olandan fazlasını istemez", () => {
    for (const entries of [1, 3, 5, 9, 60])
      for (const consume of [0, 1, 4, 9])
        for (const today of [0, 1, 5]) {
          const next = Math.max(0, entries - consume);
          const l = layout({ entries, consume: Math.min(consume, entries), next, today });
          expect(l.rows).toBeGreaterThanOrEqual(Math.min(5, entries));
          expect(l.rows).toBeLessThanOrEqual(Math.min(12, entries));
          expect(l.next).toBeGreaterThanOrEqual(Math.min(3, next));
          expect(l.next).toBeLessThanOrEqual(next);
        }
  });

  it("eksik kartlar ızgarada boş hücre bırakmaz", () => {
    expect(layout({ entries: 0, next: 0 }).areas).toBe('"hero today" "hero gaps"');
    expect(layout({ hero: false, entries: 0, next: 0 }).areas).toBe('"today gaps"');
    expect(layout({ next: 0 }).areas).toBe('"hero today" "hero gaps" "chart chart"');
    expect(layout({ check: true }).areas).toBe('"hero today" "hero gaps" "check check" "chart next"');
  });
});
