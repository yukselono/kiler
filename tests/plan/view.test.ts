import { describe, expect, it } from "vitest";
import { remainingText } from "@/lib/inventory/status";
import { countOf, planHeadline } from "@/lib/plan-view";

describe("plan başlığı", () => {
  it("sayıya doğru iyelik ekini koyar", () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9].map(countOf)).toEqual(["1'i", "2'si", "3'ü", "4'ü", "5'i", "6'sı", "7'si", "8'i", "9'u"]);
    expect([10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 120, 105].map(countOf)).toEqual([
      "10'u", "20'si", "30'u", "40'ı", "50'si", "60'ı", "70'i", "80'i", "90'ı", "100'ü", "120'si", "105'i",
    ]);
  });
  it("hiçbiri, bir kısmı, hepsi", () => {
    expect(planHeadline(9, 58)).toBe("58 kalemin 9'u tamam");
    expect(planHeadline(0, 58)).toBe("58 kalemin hiçbiri tamam değil");
    expect(planHeadline(58, 58)).toBe("58 kalemin hepsi tamam");
    expect(planHeadline(0, 0)).toBe("Bu planda kalem yok");
  });
});

it("kalan süre kısa yazılır, ay ve yıl aşağı yuvarlanır", () => {
  expect([-4, 0, 1, 90, 91, 700, 730, 1200].map(remainingText)).toEqual(["4 gün geçti", "bugün", "1 gün", "90 gün", "3 ay", "23 ay", "2 yıl", "3 yıl"]);
});
