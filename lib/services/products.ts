/**
 * Ürün kayıtları (marka, paket, paket kalorisi, valf tipi). Ürünler hanenindir; genel ürünler (householdId null)
 * buradan değiştirilemez. Kalem, hanenin görebildiği bir katalog kalemi olmalıdır.
 */
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/lib/db/client";
import { type Product, product } from "@/lib/db/schema";
import { VALVE_TYPES } from "@/lib/engine/valve";
import { PrefError, visibleCatalogItem } from "./catalog-prefs";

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
      version: existing.version + 1,
      updatedAt: new Date(),
    })
    .where(eq(product.id, productId))
    .returning();
  return row;
}
