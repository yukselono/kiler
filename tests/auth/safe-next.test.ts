import { describe, expect, it } from "vitest";
import { safeNextPath } from "@/lib/safe-next";

describe("safeNextPath", () => {
  it("aynı sitedeki yolları korur", () => {
    expect(safeNextPath("/davet/abc_DEF-123")).toBe("/davet/abc_DEF-123");
    expect(safeNextPath("/plan?goster=kritik#x")).toBe("/plan?goster=kritik#x");
    expect(safeNextPath("/tur/mutfak")).toBe("/tur/mutfak");
  });

  it("boş ya da göreli değerlerde varsayılana döner", () => {
    expect(safeNextPath(null)).toBe("/pano");
    expect(safeNextPath(undefined)).toBe("/pano");
    expect(safeNextPath("")).toBe("/pano");
    expect(safeNextPath("pano")).toBe("/pano");
    expect(safeNextPath("https://evil.example/x")).toBe("/pano");
    expect(safeNextPath("javascript:alert(1)")).toBe("/pano");
  });

  it("başka siteye çözülen yolları reddeder", () => {
    for (const bad of ["//evil.example", "/\\evil.example", "/\\/evil.example", "/\t/evil.example", "/\n/evil.example"]) {
      expect(safeNextPath(bad), JSON.stringify(bad)).toBe("/pano");
    }
  });

  it("varsayılan değiştirilebilir", () => {
    expect(safeNextPath("//evil.example", "/kurulum")).toBe("/kurulum");
  });
});
