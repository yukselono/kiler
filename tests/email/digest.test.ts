/** Haftalık özetin tüketim listesi (SPEC §7.4): sıra, tekrar etmeme, marka ve süre yazımı. */
import { describe, expect, it } from "vitest";
import type { AlertRow } from "@/lib/db/schema";
import { digestPreview, digestSubject, digestUse, remainingTile, tidyTitle } from "@/lib/email/digest";
import type { UseEntry } from "@/lib/inventory/use-plan";
import type { InventoryRow } from "@/lib/services/inventory";

const lot = (id: string, title: string, daysLeft: number, expiresOn: string, extra: Record<string, unknown> = {}) =>
  ({
    title,
    daysLeft,
    effectiveExpiry: expiresOn,
    location: { name: "Kiler" },
    lot: { id, quantity: 4, unit: "kutu", expiresOn, datePrecision: "day", status: "active", ...extra },
  }) as unknown as InventoryRow;
const entry = (lotId: string, daysLeft: number, expiry: string, start: string, extra: Partial<UseEntry> = {}) =>
  ({ lotId, kind: "consume", expiry, daysLeft, start, due: false, tooMany: false, ...extra }) as UseEntry;
const alert = (rule: string, subjectId: string, payload = {}) => ({ rule, subjectId, payload }) as unknown as AlertRow;

describe("tidyTitle", () => {
  it("yinelenen markayı bir kez yazar, gerçek adı bozmaz", () => {
    expect(tidyTitle("Tane Tane Yulaf Barı")).toBe("Tane Yulaf Barı");
    expect(tidyTitle("Kuzey Çiftlik KUZEY ÇİFTLİK Bal")).toBe("KUZEY ÇİFTLİK Bal");
    expect(tidyTitle("İçme suyu")).toBe("İçme suyu");
    expect(tidyTitle("Bal")).toBe("Bal");
  });
});

describe("remainingTile", () => {
  it("sayı ve birimi ayırır", () => {
    expect(remainingTile(69, "now")).toMatchObject({ value: "69", unit: "gün" });
    expect(remainingTile(0, "now")).toMatchObject({ value: "Bugün", unit: "son gün" });
    expect(remainingTile(-5, "expired")).toMatchObject({ value: "5", unit: "gün geçti" });
    expect(remainingTile(200, "calm")).toMatchObject({ value: "6", unit: "ay" });
  });
});

describe("digestUse", () => {
  const lots = [
    lot("gecti", "Kayısı", -3, "2026-12-06"),
    lot("simdi", "Süt", 50, "2027-01-28"),
    lot("yakin", "Kraker", 20, "2026-12-29"),
    lot("ilac", "Merhem", 27, "2027-01-05"),
    lot("sonra", "Makarna", 700, "2028-11-08"),
    lot("once", "İncir", 227, "2027-07-24"),
    lot("goruldu", "Bar", 230, "2027-07-27"),
    lot("canta", "Bisküvi", 230, "2027-07-27", { status: "in_bag" }),
  ];
  const plan = [
    entry("yakin", 20, "2026-12-29", "2026-12-20"),
    entry("ilac", 27, "2027-01-05", "2026-12-06", { kind: "replace", due: true }),
    entry("simdi", 50, "2027-01-28", "2026-12-01", { due: true, tooMany: true }),
    entry("once", 227, "2027-07-24", "2027-04-25"),
    entry("goruldu", 230, "2027-07-27", "2026-12-01", { due: true }),
    entry("canta", 230, "2027-07-27", "2027-02-01"),
    entry("sonra", 700, "2028-11-08", "2028-09-11"),
  ];
  const alerts = [alert("EXPIRED_TETT", "gecti", { advice: "Kontrol edin." }), alert("USE_SOON", "simdi"), alert("EXPIRY_SOON", "ilac"), alert("EXPIRY_SOON", "silinmis")];
  const use = digestUse(lots, plan, alerts);

  it("her ürün tek grupta: geçenler, şimdi, sıradakiler, yenilenecekler", () => {
    expect(use.expired.rows.map((r) => r.lotId)).toEqual(["gecti"]);
    expect(use.now.rows.map((r) => r.lotId)).toEqual(["yakin", "simdi"]);
    expect(use.replace.rows.map((r) => r.lotId)).toEqual(["ilac"]);
    // Başlama gününe göre; "Gördüm" denmiş ve çantadaki ürün sıraya girmez
    expect(use.next.map((r) => r.lotId)).toEqual(["once", "sonra"]);
  });

  it("satır: miktar, konum, okunur tarih, başlama günü ve gerekirse uyarı", () => {
    expect(use.now.rows[1]).toMatchObject({ detail: "4 kutu · Kiler", date: "Son tarih 28 Oca 2027", note: "Normal hızla yetişmez; sık kullanın ya da bağışlayın" });
    expect(use.now.rows[0].note).toBeNull();
    expect(use.next[0].date).toBe("Son tarih 24 Tem 2027\n25 Nis 2027 gibi başlayın");
  });

  it("konu ve önizleme ilk ürünleri söyler", () => {
    expect(digestSubject(use, 0.78)).toBe("[Kiler] Haftalık özet: 3 ürünün zamanı geldi · hazırlık %78");
    expect(digestPreview(use, 0.78)).toBe("Önce bunlar: Kraker (20 gün), Süt (50 gün), İncir (7 ay) · Hazırlık %78");
    const calm = digestUse(lots, plan.filter((e) => e.lotId === "once"), []);
    expect(digestSubject(calm, null)).toBe("[Kiler] Haftalık özet: ilk sırada İncir");
    expect(digestSubject(digestUse([], [], []), null)).toBe("[Kiler] Haftalık özet");
  });

  it("uzun liste kesilir, kalan sayısı yazılır", () => {
    const many = Array.from({ length: 11 }, (_, i) => `l${i}`);
    const u = digestUse(many.map((id) => lot(id, id, 10, "2026-12-19")), many.map((id) => entry(id, 10, "2026-12-19", "2026-12-10")), []);
    expect(u.now.rows).toHaveLength(8);
    expect(u.now.more).toBe(3);
    expect(u.next).toEqual([]);
  });
});
