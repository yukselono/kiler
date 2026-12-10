import { readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { redactAnalyticsUrl } from "@/lib/analytics";

const O = "https://www.kiler.store";

describe("redactAnalyticsUrl", () => {
  it("sorgu dizesini ve # kısmını atar", () => {
    expect(redactAnalyticsUrl(`${O}/giris?next=%2Fpano#x`)).toBe(`${O}/giris`);
    expect(redactAnalyticsUrl(`${O}/envanter?ara=su`)).toBe(`${O}/envanter`);
  });

  it("belirteç ve kimlik taşıyan yol parçalarını şablonla değiştirir", () => {
    expect(redactAnalyticsUrl(`${O}/davet/gizli-belirtec-123`)).toBe(`${O}/davet/[token]`);
    expect(redactAnalyticsUrl(`${O}/q/abcDEF`)).toBe(`${O}/q/[token]`);
    expect(redactAnalyticsUrl(`${O}/envanter/0b6f6a7e-1111-4c4c-9999-000000000000`)).toBe(`${O}/envanter/[id]`);
    expect(redactAnalyticsUrl(`${O}/tur/Annemin%20evi`)).toBe(`${O}/tur/[konum]`);
  });

  it("statik sayfalara dokunmaz", () => {
    expect(redactAnalyticsUrl(`${O}/envanter/yeni`)).toBe(`${O}/envanter/yeni`);
    expect(redactAnalyticsUrl(`${O}/tur`)).toBe(`${O}/tur`);
    expect(redactAnalyticsUrl(`${O}/`)).toBe(`${O}/`);
    expect(redactAnalyticsUrl(`${O}/plan/butce`)).toBe(`${O}/plan/butce`);
  });

  it("çözümlenemeyen adreste olayı düşürür", () => {
    expect(redactAnalyticsUrl("bozuk adres")).toBeNull();
  });

  it("app/ altındaki her dinamik sayfa ayıklanır (yeni dinamik sayfa eklenirse bu test uyarır)", () => {
    const root = path.join(process.cwd(), "app");
    const dynamic: string[] = [];
    const walk = (dir: string, segments: string[]) => {
      for (const name of readdirSync(dir)) {
        const full = path.join(dir, name);
        if (!statSync(full).isDirectory()) continue;
        if (segments.length === 0 && (name === "api" || name === "serwist")) continue;
        // (grup) klasörleri adrese girmez
        const next = name.startsWith("(") ? segments : [...segments, name];
        if (name.startsWith("[")) dynamic.push(`/${next.join("/")}`);
        walk(full, next);
      }
    };
    walk(root, []);
    expect(dynamic.length).toBeGreaterThan(0);
    for (const route of dynamic) {
      const sample = route.replace(/\[[^\]]+\]/g, "gizli-deger");
      const redacted = redactAnalyticsUrl(`${O}${sample}`);
      expect(redacted, route).not.toContain("gizli-deger");
    }
  });
});
