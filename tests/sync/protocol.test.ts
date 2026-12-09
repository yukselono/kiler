import { describe, expect, it } from "vitest";
import {
  emptyChanges,
  isAllowedImageUrl,
  mutationLotId,
  SYNC_MAX_MUTATIONS,
  syncMutationSchema,
  syncRequestSchema,
} from "@/lib/sync/protocol";

const LOT = "0b6f4c4e-3f6a-4a39-9a43-6a8f2d5e1c01";
const ITEM = "5d1c2b3a-1111-4c2d-8e9f-0a1b2c3d4e5f";
const MID = "7e57d004-2b97-4e7a-b45e-0a1b2c3d4e5f";
const AT = "2026-12-09T10:00:00.000Z";

describe("syncMutationSchema", () => {
  it("lot güncellemesini mutlak değerlerle kabul eder", () => {
    const m = syncMutationSchema.parse({
      id: MID,
      entity: "lot",
      op: "update",
      lotId: LOT,
      patch: { quantity: 3, expiresOn: "2027-08-31", datePrecision: "month", note: "  rafın arkası  " },
      baseVersion: 2,
      at: AT,
    });
    expect(m.entity === "lot" && m.op === "update" && m.patch).toEqual({
      quantity: 3,
      expiresOn: "2027-08-31",
      datePrecision: "month",
      note: "rafın arkası",
    });
    expect(mutationLotId(m)).toBe(LOT);
  });

  it("boş yama (yalnızca doğrulama) ve saat dilimli zaman geçerlidir", () => {
    const ok = syncMutationSchema.safeParse({ id: MID, entity: "lot", op: "update", lotId: LOT, patch: {}, baseVersion: null, at: "2026-12-09T13:00:00+03:00" });
    expect(ok.success).toBe(true);
  });

  it("lot oluşturmada kalem, miktar, birim ve tarih türü zorunludur", () => {
    const base = { id: MID, entity: "lot", op: "create", lotId: LOT, at: AT };
    expect(syncMutationSchema.safeParse({ ...base, patch: { catalogItemId: ITEM, quantity: 2, unit: "adet", dateType: "TETT" } }).success).toBe(true);
    expect(syncMutationSchema.safeParse({ ...base, patch: { catalogItemId: ITEM, quantity: 2, unit: "adet" } }).success).toBe(false);
  });

  it("geçersiz değerleri reddeder", () => {
    const base = { id: MID, entity: "lot", op: "update", lotId: LOT, baseVersion: 1, at: AT };
    expect(syncMutationSchema.safeParse({ ...base, patch: { quantity: -1 } }).success).toBe(false);
    expect(syncMutationSchema.safeParse({ ...base, patch: { expiresOn: "2027-02-30" } }).success).toBe(false);
    expect(syncMutationSchema.safeParse({ ...base, patch: { status: "stolen" } }).success).toBe(false);
    expect(syncMutationSchema.safeParse({ ...base, lotId: "abc", patch: {} }).success).toBe(false);
    expect(syncMutationSchema.safeParse({ ...base, entity: "location", patch: {} }).success).toBe(false);
    expect(syncMutationSchema.safeParse({ ...base, at: "dün", patch: {} }).success).toBe(false);
  });

  it("ürün oluşturma: barkod 8–14 hane, görsel yalnızca Open Food Facts", () => {
    const base = { id: MID, entity: "product", op: "create", productId: LOT, at: AT };
    const patch = {
      catalogItemId: ITEM,
      brand: "Dardanel",
      name: "Ton balığı",
      barcode: "8690000000001",
      packSize: 160,
      packUnit: "g",
      imageUrl: "https://images.openfoodfacts.org/images/products/869/front.jpg",
      source: "openfoodfacts",
    };
    expect(syncMutationSchema.safeParse({ ...base, patch }).success).toBe(true);
    expect(syncMutationSchema.safeParse({ ...base, patch: { ...patch, barcode: "123" } }).success).toBe(false);
    expect(syncMutationSchema.safeParse({ ...base, patch: { ...patch, imageUrl: "https://evil.example/x.jpg" } }).success).toBe(false);
    expect(syncMutationSchema.safeParse({ ...base, patch: { ...patch, name: " " } }).success).toBe(false);
    // Paket kalorisi ve valf tipi isteğe bağlı (eski istemciler göndermez)
    expect(syncMutationSchema.safeParse({ ...base, patch: { ...patch, kcalPerPack: 634, valveType: "msf1a" } }).success).toBe(true);
    expect(syncMutationSchema.safeParse({ ...base, patch: { ...patch, kcalPerPack: -1 } }).success).toBe(false);
    expect(syncMutationSchema.safeParse({ ...base, patch: { ...patch, valveType: "bilinmeyen" } }).success).toBe(false);
  });
});

describe("syncRequestSchema", () => {
  it("since null → tam görüntü; mutasyonlar yalnızca nesne olarak denetlenir", () => {
    const r = syncRequestSchema.parse({ since: null, mutations: [{ anything: 1 }] });
    expect(r.since).toBeNull();
    expect(r.mutations).toHaveLength(1);
  });

  it(`en fazla ${SYNC_MAX_MUTATIONS} mutasyon`, () => {
    const many = Array.from({ length: SYNC_MAX_MUTATIONS + 1 }, () => ({}));
    expect(syncRequestSchema.safeParse({ since: null, mutations: many }).success).toBe(false);
  });

  it("geçersiz hane kimliği ve imleç reddedilir", () => {
    expect(syncRequestSchema.safeParse({ since: "x", mutations: [] }).success).toBe(false);
    expect(syncRequestSchema.safeParse({ since: null, householdId: "x", mutations: [] }).success).toBe(false);
  });
});

describe("isAllowedImageUrl", () => {
  it("yalnızca https ve openfoodfacts.org alan adları", () => {
    expect(isAllowedImageUrl("https://images.openfoodfacts.org/a.jpg")).toBe(true);
    expect(isAllowedImageUrl("https://static.openfoodfacts.org/a.jpg")).toBe(true);
    expect(isAllowedImageUrl("http://images.openfoodfacts.org/a.jpg")).toBe(false);
    expect(isAllowedImageUrl("https://openfoodfacts.org.evil.com/a.jpg")).toBe(false);
    expect(isAllowedImageUrl("javascript:alert(1)")).toBe(false);
    expect(isAllowedImageUrl(null)).toBe(false);
  });
});

it("emptyChanges", () => {
  expect(emptyChanges()).toEqual({ full: false, lots: [], locations: [], catalog: [], products: [] });
});
