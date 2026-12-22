import { describe, expect, it } from "vitest";
import { autonomyJars, supplyHeadline, supplyNote } from "@/lib/autonomy-view";
import type { AutonomyPart, AutonomyResource, AutonomyResult } from "@/lib/engine/autonomy";

const res = (key: AutonomyResource["key"], days: number | null, extra: Partial<AutonomyResource> = {}): AutonomyResource => ({
  key, label: key, stock: 0, unit: "", perDay: 1, days, applies: true, reason: "", skipped: 0, ...extra,
});
const part = (key: AutonomyPart["key"], label: string, days: number): AutonomyPart => ({ key, label, stock: 0, unit: "", perDay: 1, days });
const result = (water: number | null, food: number | null, more: AutonomyResource[] = []): Pick<AutonomyResult, "resources"> => ({
  resources: [res("water", water), res("food", food), ...more],
});

describe("özerklik görünümü", () => {
  it("eksik pil başlığı 0 güne düşürmez; notta ve kavanozda görünür", () => {
    const r = result(9.5, 9.9, [res("cooking", 5.1), res("power", 0, { parts: [part("phones", "Telefon", 2), part("battery_aa", "AA pil", 4), part("battery_aaa", "AAA pil", 0)] })]);
    expect(supplyHeadline(r)).toBe("Su ve gıda 9 gün yeter");
    expect(supplyNote(r, 14)).toBe("Plan 14 gün. Fenerler için AAA pil alın.");
    expect(autonomyJars(r, 14).map((j) => [j.key, j.days])).toEqual([["water", 9.5], ["food", 9.9], ["cooking", 5.1], ["light", 0]]);
  });

  it("su ile gıda farklıysa ikisi ayrı; yokluk önce söylenir; aşağı yuvarlanır", () => {
    expect(supplyHeadline(result(2.9, 9))).toBe("Su 2 gün, gıda 9 gün yeter");
    expect(supplyHeadline(result(9, 0))).toBe("Gıda yok, su 9 gün yeter");
    expect(supplyHeadline(result(0.4, 0.9))).toBe("Su ve gıda 1 günden az yeter");
    expect(supplyHeadline(result(0, 0))).toBe("Su ve gıda kaydı yok");
    expect(supplyHeadline(result(null, null))).toBe("Kaç gün yeteceği hesaplanamadı");
  });

  it("not: eksik yoksa su ve gıdadan önce biten söylenir", () => {
    expect(supplyNote(result(9, 9, [res("cooking", 5.1)]), 14)).toBe("Plan 14 gün. İlk biten: ocak gazı, 5,1 gün.");
    expect(supplyNote(result(9, 9, [res("cooking", 0)]), 14)).toBe("Plan 14 gün. Ocak için gaz kartuşu alın.");
    expect(supplyNote(result(9, 9, [res("power", 1.5, { parts: [part("phones", "Telefon", 1.5)] })]), 14)).toBe("Plan 14 gün. İlk biten: telefon şarjı, 1,5 gün.");
    expect(supplyNote(result(3, 3, [res("cooking", 5)]), 14)).toBe("Plan 14 gün.");
  });

  it("senaryoda gerekmeyen kaynağın kavanozu çizilmez; doluluk planı aşmaz", () => {
    const r = result(28, 7, [res("cooking", 0, { applies: false }), res("power", 0, { applies: false, parts: [part("battery_aa", "AA pil", 0)] })]);
    expect(autonomyJars(r, 14).map((j) => [j.key, j.level])).toEqual([["water", 1], ["food", 0.5]]);
  });
});
