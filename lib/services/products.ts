/**
 * Ürün kayıtları (marka, paket, paket kalorisi, valf tipi). Ürünler hanenindir; genel ürünler (householdId null)
 * buradan değiştirilemez. Kalem, hanenin görebildiği bir katalog kalemi olmalıdır.
 */
import { and, eq, isNull, ne, or } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/lib/db/client";
import { catalogItem, lot, type Product, product } from "@/lib/db/schema";
import { VALVE_TYPES } from "@/lib/engine/valve";
import { normalizeForMatch } from "@/lib/import/mapping";
import { receiptTextOf } from "@/lib/paste/match";
import { RECEIPT_CATEGORIES, type ReceiptCategory } from "@/lib/receipt/lines";
import { isHttpUrl } from "@/lib/security/url";
import { PrefError, visibleCatalogItem } from "./catalog-prefs";
import { updateLot } from "./lots";
import { dateTypeForNewItem, ensureItems } from "./receipt";

const emptyToNull = (s: unknown) => (typeof s === "string" && s.trim() === "" ? null : s);

export const productFields = {
  brand: z.preprocess(emptyToNull, z.string().trim().max(80, "Marka en çok 80 karakter olabilir.").nullish()),
  name: z.string().trim().min(1, "Ürün adı gerekli.").max(120, "Ürün adı en çok 120 karakter olabilir."),
  barcode: z.preprocess(emptyToNull, z.string().trim().regex(/^\d{8,14}$/, "Barkod 8–14 haneli olmalı.").nullish()),
  packSize: z.number().positive("Paket boyutu sıfırdan büyük olmalı.").max(1_000_000).nullish(),
  packUnit: z.preprocess(emptyToNull, z.string().trim().max(10).nullish()),
  kcalPerPack: z
    .number({ error: "Paket kalorisi sayı olmalı." })
    .positive("Paket kalorisi sıfırdan büyük olmalı.")
    .max(200_000, "Paket kalorisi çok büyük.")
    .nullish(),
  valveType: z.enum(VALVE_TYPES, { error: "Geçersiz valf tipi." }).nullish(),
  url: z.string().trim().max(500).refine(isHttpUrl, "Bağlantı geçersiz.").nullish(),
};

export const productCreateSchema = z.object({ catalogItemId: z.uuid({ error: "Kalem bulunamadı." }), ...productFields });
export const productUpdateSchema = z.object(productFields).partial();
export type ProductCreateInput = z.input<typeof productCreateSchema>;
export type ProductUpdateInput = z.input<typeof productUpdateSchema>;

/** Paket boyutu birimsiz kaydedilmez (ve tersi). */
function packPair(size: number | null | undefined, unit: string | null | undefined) {
  return size && unit ? { packSize: size, packUnit: unit } : { packSize: null, packUnit: null };
}

export async function createProduct(db: Db, householdId: string, raw: ProductCreateInput): Promise<Product> {
  const input = productCreateSchema.parse(raw);
  await visibleCatalogItem(db, householdId, input.catalogItemId);
  if (input.url) {
    // Aynı sayfadan daha önce açılmış ürün: ikincisi açılmaz, bilgisi yenilenir
    const [same] = await db
      .select({ id: product.id })
      .from(product)
      .where(and(eq(product.householdId, householdId), eq(product.catalogItemId, input.catalogItemId), eq(product.url, input.url)));
    if (same) {
      return updateProduct(db, householdId, same.id, productUpdateSchema.parse(input));
    }
  }
  const [row] = await db
    .insert(product)
    .values({
      householdId,
      catalogItemId: input.catalogItemId,
      brand: input.brand ?? null,
      name: input.name,
      barcode: input.barcode ?? null,
      ...packPair(input.packSize, input.packUnit),
      kcalPerPack: input.kcalPerPack ?? null,
      valveType: input.valveType ?? null,
      url: input.url ?? null,
      source: "manual",
    })
    .returning();
  return row;
}

/** Hanenin kendi ürününü günceller (genel ürünler ve başka hanenin ürünleri: hata). */
export async function updateProduct(db: Db, householdId: string, productId: string, raw: ProductUpdateInput): Promise<Product> {
  const patch = productUpdateSchema.parse(raw);
  const [existing] = await db
    .select()
    .from(product)
    .where(and(eq(product.id, productId), eq(product.householdId, householdId)));
  if (!existing) throw new PrefError("Ürün bulunamadı ya da düzenlenemez.");
  const size = patch.packSize !== undefined ? patch.packSize : existing.packSize;
  const unit = patch.packUnit !== undefined ? patch.packUnit : existing.packUnit;
  const [row] = await db
    .update(product)
    .set({
      ...(patch.brand !== undefined ? { brand: patch.brand ?? null } : {}),
      ...(patch.name !== undefined ? { name: patch.name } : {}),
      ...(patch.barcode !== undefined ? { barcode: patch.barcode ?? null } : {}),
      ...packPair(size, unit),
      ...(patch.kcalPerPack !== undefined ? { kcalPerPack: patch.kcalPerPack ?? null } : {}),
      ...(patch.valveType !== undefined ? { valveType: patch.valveType ?? null } : {}),
      ...(patch.url !== undefined ? { url: patch.url ?? null } : {}),
      version: existing.version + 1,
      updatedAt: new Date(),
    })
    .where(eq(product.id, productId))
    .returning();
  return row;
}

export const UNIT_SIZE_UNITS = ["L", "ml", "kg", "g", "Wh", "mAh"] as const;
export const unitSizeSchema = z.object({
  size: z.number({ error: "Bir sayı yazın." }).positive("Sıfırdan büyük bir sayı yazın.").max(100_000, "Bu sayı çok büyük."),
  unit: z.enum(UNIT_SIZE_UNITS, { error: "Birim geçersiz." }),
});
export type UnitSizeInput = z.input<typeof unitSizeSchema>;

/**
 * "Bir adet kaç litre?": boyu kaydın ürününe yazar, böylece toplam ve plan aynı miktarı sayar. Ürünü olmayan kayda
 * ürün açılır; genel ürün değiştirilemez, hanenin kopyası açılır.
 */
export async function setLotUnitSize(db: Db, householdId: string, userId: string | null, lotId: string, raw: UnitSizeInput): Promise<void> {
  const { size, unit } = unitSizeSchema.parse(raw);
  const [row] = await db
    .select({ lot, item: catalogItem, product })
    .from(lot)
    .innerJoin(catalogItem, eq(catalogItem.id, lot.catalogItemId))
    .leftJoin(product, eq(product.id, lot.productId))
    .where(and(eq(lot.id, lotId), eq(lot.householdId, householdId)));
  if (!row) throw new PrefError("Kayıt bulunamadı. Sayfayı yenileyin.");
  const pack = { packSize: size, packUnit: unit };
  const p = row.product;
  if (p?.householdId) {
    await updateProduct(db, householdId, p.id, pack);
    return;
  }
  await db.transaction(async (tx) => {
    // Genel kalem adındaki örnekler ("Kuru gıda (pirinç, makarna)") ürünün adı sanılmasın
    const name = p?.name ?? receiptTextOf(row.lot.note)?.slice(0, 120) ?? row.item.name.replace(/\s*\([^)]*\)/g, "").slice(0, 120);
    const created = await createProduct(tx, householdId, { catalogItemId: row.item.id, name, brand: p?.brand, kcalPerPack: p?.kcalPerPack, ...pack });
    await updateLot(tx, householdId, userId, lotId, { productId: created.id });
  });
}

export const linkItemSchema = z.object({
  name: z.string().trim().min(1, "Kalem adı gerekli.").max(120),
  category: z.enum(RECEIPT_CATEGORIES as [ReceiptCategory, ...ReceiptCategory[]]),
  unit: z.string().trim().min(1).max(20),
  /** Düzenlenen kayıt: yalnızca onun kullandığı hane kalemi yeni açılmaz, adı düzeltilir */
  lotId: z.uuid().nullish(),
});
export type LinkItemInput = z.input<typeof linkItemSchema>;

/**
 * Bağlantıdan okunan ürüne uyan kalem yoksa haneye özel kalem (SPEC §5.22). Aynı adlı kalem varsa o kullanılır. Kayıt,
 * hanenin başka hiçbir kayıtta kullanılmayan kendi kalemindeyse (fişten "Gurme ürün" gibi belirsiz adla açılmış) kalemin
 * adı ve kategorisi düzeltilir.
 */
export async function itemForLink(db: Db, householdId: string, raw: LinkItemInput): Promise<string> {
  const { lotId, unit, ...item } = linkItemSchema.parse(raw);
  const key = normalizeForMatch(item.name);
  return db.transaction(async (tx) => {
    const [own] = lotId
      ? await tx
          .select({ id: catalogItem.id, category: catalogItem.category })
          .from(lot)
          .innerJoin(catalogItem, eq(catalogItem.id, lot.catalogItemId))
          .where(and(eq(lot.id, lotId), eq(lot.householdId, householdId), eq(catalogItem.householdId, householdId)))
      : [];
    if (own) {
      const others = await tx.select({ id: lot.id }).from(lot).where(and(eq(lot.catalogItemId, own.id), ne(lot.id, lotId!))).limit(1);
      const names = await tx
        .select({ id: catalogItem.id, name: catalogItem.name })
        .from(catalogItem)
        .where(or(isNull(catalogItem.householdId), eq(catalogItem.householdId, householdId)));
      if (!others.length && !names.some((n) => n.id !== own.id && normalizeForMatch(n.name) === key)) {
        await tx
          .update(catalogItem)
          .set({ ...item, ...(item.category !== own.category ? { dateTypeDefault: dateTypeForNewItem(item) } : {}) })
          .where(eq(catalogItem.id, own.id));
        return own.id;
      }
    }
    return (await ensureItems(tx, householdId, [{ item, unit }])).get(key)!;
  });
}
