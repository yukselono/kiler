import { readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { errorDetail, errorReference } from "@/lib/error-info";
import { absoluteUrl, APP_ROUTES, DISALLOWED_PATHS, PUBLIC_PATHS, sitemapEntries } from "@/lib/public-site";

describe("robots ve site haritası", () => {
  it("app/(app) altındaki her uygulama sayfası taranmaz listesinde", () => {
    const dir = path.join(process.cwd(), "app", "(app)");
    const segments = readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && !d.name.startsWith("_") && !d.name.startsWith("("))
      .map((d) => `/${d.name}`);
    expect(segments.length).toBeGreaterThan(0);
    for (const s of segments) expect(APP_ROUTES, `${s} robots listesinde yok`).toContain(s);
  });

  it("kişiye özel bağlantılar ve API taranmaz; herkese açık sayfalar engellenmez", () => {
    for (const p of ["/api", "/davet", "/q", "/dev", "/kurulum"]) expect(DISALLOWED_PATHS).toContain(p);
    for (const pub of PUBLIC_PATHS) {
      const blocked = DISALLOWED_PATHS.some((d) => pub !== "/" && pub.startsWith(d));
      expect(blocked, `${pub} engellenmemeli`).toBe(false);
    }
  });

  it("mutlak adresler sondaki eğik çizgiden bağımsız", () => {
    expect(absoluteUrl("https://kiler.example", "/")).toBe("https://kiler.example/");
    expect(absoluteUrl("https://kiler.example/", "/giris")).toBe("https://kiler.example/giris");
    expect(absoluteUrl("https://kiler.example//", "gizlilik")).toBe("https://kiler.example/gizlilik");
  });

  it("site haritası yalnızca herkese açık sayfaları içerir", () => {
    const entries = sitemapEntries("https://kiler.example");
    expect(entries.map((e) => e.url)).toEqual(["https://kiler.example/", "https://kiler.example/giris", "https://kiler.example/gizlilik"]);
    expect(entries[0].priority).toBe(1);
  });
});

describe("hata ekranı yardımcıları", () => {
  it("başvuru kodu yalnızca geçerli digest'ten", () => {
    expect(errorReference(Object.assign(new Error("gizli"), { digest: "1234567890" }))).toBe("1234567890");
    expect(errorReference({ digest: 42 })).toBe("42");
    expect(errorReference(new Error("x"))).toBeUndefined();
    expect(errorReference({ digest: "<script>" })).toBeUndefined();
    expect(errorReference(null)).toBeUndefined();
    expect(errorReference("hata")).toBeUndefined();
    expect(errorReference({ digest: "a".repeat(80) })).toHaveLength(32);
  });

  it("hata iletisi üretimde asla döndürülmez", () => {
    const err = new Error("veritabanı parolası yanlış");
    expect(errorDetail(err, "production")).toBeUndefined();
    expect(errorDetail("dize", "production")).toBeUndefined();
    expect(errorDetail(err, "development")).toBe("veritabanı parolası yanlış");
    expect(errorDetail({ foo: 1 }, "development")).toBeUndefined();
  });
});
