/** Ad doğrulama: kullanıcı adı (Better Auth kancaları), hane ve konum adları (zod şemaları). */
import { describe, expect, it } from "vitest";
import { locationSchema, onboardingSchema } from "@/lib/schemas";
import { checkUserName, containsUrl, normalizeName, safeName, USER_NAME_MAX } from "@/lib/security/names";
import { householdSettingsSchema } from "@/lib/services/settings";

describe("normalizeName", () => {
  it("kırpar, boşlukları teke indirir, denetim ve yön karakterlerini atar", () => {
    expect(normalizeName("  Ayşe   \t Yılmaz \n")).toBe("Ayşe Yılmaz");
    expect(normalizeName("Ali\u0000\u0007 Veli\u007f")).toBe("Ali Veli");
    expect(normalizeName("\u202eevil\u202c Ad\u200b")).toBe("evil Ad");
  });
});

describe("checkUserName", () => {
  it("normal adları kabul eder (Türkçe karakterler, kesme işareti, tire)", () => {
    expect(checkUserName("  Şükrü   Öztürk-Çelik  ")).toEqual({ ok: true, name: "Şükrü Öztürk-Çelik" });
    expect(checkUserName("D'Angelo")).toEqual({ ok: true, name: "D'Angelo" });
    expect(checkUserName("")).toEqual({ ok: true, name: "" });
  });

  it("bağlantı ve HTML açısı içeren adları reddeder", () => {
    for (const bad of ["http://kotu.example", "HTTPS://x.y", "www.kotu.com", "ftp://x", "<b>Ali</b>", "a > b", "Kazandınız http"]) {
      expect(checkUserName(bad).ok, bad).toBe(false);
      expect(containsUrl(normalizeName(bad)), bad).toBe(true);
    }
  });

  it(`en fazla ${USER_NAME_MAX} karakter (normalleştirmeden sonra)`, () => {
    expect(checkUserName("a".repeat(USER_NAME_MAX)).ok).toBe(true);
    expect(checkUserName(`  ${"a".repeat(USER_NAME_MAX)}  `).ok).toBe(true);
    expect(checkUserName("a".repeat(USER_NAME_MAX + 1))).toEqual({ ok: false, error: `Ad en fazla ${USER_NAME_MAX} karakter olabilir.` });
  });
});

describe("hane ve konum adları", () => {
  const home = { floor: "mid", hasBoosterPump: false, heating: "combi", cooking: "gas", balcony: "none", hasCar: false } as const;
  const onboarding = (name: string) => ({
    name,
    people: [{ key: "a", nickname: "Ben", birthDate: "1990-01-01" }],
    home,
    plan: { days: 14 },
  });

  it("safeName: normalleştirir, uzunluk ve bağlantı denetler", () => {
    const s = safeName(10, { requiredMessage: "Gerekli." });
    expect(s.parse("  Ev   adı ")).toBe("Ev adı");
    expect(s.safeParse("   ").success).toBe(false);
    expect(s.safeParse("a".repeat(11)).success).toBe(false);
    expect(s.safeParse("www.x.com").success).toBe(false);
    expect(safeName(10).parse("")).toBe("");
  });

  it("karşılama sihirbazında hane adı", () => {
    expect(onboardingSchema.parse(onboarding("  Yılmaz   ailesi ")).name).toBe("Yılmaz ailesi");
    expect(onboardingSchema.safeParse(onboarding("http://kotu.example")).success).toBe(false);
    expect(onboardingSchema.safeParse(onboarding("a".repeat(61))).success).toBe(false);
    expect(onboardingSchema.safeParse(onboarding(" ")).success).toBe(false);
  });

  it("ayarlarda hane adı", () => {
    const base = {
      householdId: "11111111-1111-4111-8111-111111111111",
      name: "Evimiz",
      home,
      winterStart: { month: 10, day: 15 },
      summerStart: { month: 5, day: 15 },
    };
    expect(householdSettingsSchema.safeParse(base).success).toBe(true);
    expect(householdSettingsSchema.safeParse({ ...base, name: "<script>" }).success).toBe(false);
    expect(householdSettingsSchema.safeParse({ ...base, name: "www.ornek.com evi" }).success).toBe(false);
    expect(householdSettingsSchema.safeParse({ ...base, name: "a".repeat(61) }).success).toBe(false);
  });

  it("konum adı", () => {
    expect(locationSchema.parse({ name: " Mutfak   dolabı " }).name).toBe("Mutfak dolabı");
    expect(locationSchema.safeParse({ name: "https://x.y" }).success).toBe(false);
    expect(locationSchema.safeParse({ name: "a".repeat(61) }).success).toBe(false);
    expect(locationSchema.safeParse({ name: "" }).success).toBe(false);
  });
});
