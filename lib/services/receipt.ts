/**
 * Fişten toplu stoğa ekleme (SPEC §5.15): gözden geçirilmiş satırlar tek işlemde lot olur ve alışveriş listesinden
 * düşer (`settleListForLot`). Fişte son kullanma tarihi yoktur: lot kalemin tarih türüyle ama tarihsiz açılır,
 * tur modu tarihi sorar. Katalogda karşılığı olmayan satır için haneye özel kalem açılır (aynı adlı varsa o kullanılır). Fiyat ve alış günü lotta saklanır; satırın fişteki yazısı nota yazılır.
 */
import { inArray, isNull, or, eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/lib/db/client";
import { catalogItem, product } from "@/lib/db/schema";
import { householdSlug, isFoodItem, normalizeForMatch } from "@/lib/import/mapping";
import type { SettledListItem } from "@/lib/list-settle";
import { optionalIsoDate } from "@/lib/schemas";
import { RECEIPT_CATEGORIES, type ReceiptCategory } from "@/lib/receipt/lines";
import { settleListForLot } from "./list";
import { isHttpUrl } from "@/lib/security/url";
import { createLot } from "./lots";

export const RECEIPT_MAX_ROWS = 80;

export const receiptAddSchema = z.object({
  locationId: z.uuid().nullish(),
  acquiredOn: optionalIsoDate,
  /** Okunan belge: lot notunda "Fiş" ya da "Fatura" yazar */
  source: z.enum(["fis", "fatura"]).default("fis"),
  store: z.string().trim().max(80).nullish(),
  rows: z
    .array(
      z.object({
        catalogItemId: z.uuid({ error: "Kalem seçin." }).nullish(),
        /** Kalem yoksa: bu ad ve kategoriyle haneye özel kalem */
        newItem: z.object({ name: z.string().trim().min(1).max(120), category: z.enum(RECEIPT_CATEGORIES as [ReceiptCategory, ...ReceiptCategory[]]) }).nullish(),
        quantity: z.number().positive("Miktar sıfırdan büyük olmalı.").max(100_000, "Miktar çok büyük."),
        unit: z.string().trim().min(1).max(20),
        price: z.number().min(0).max(1_000_000).nullish(),
        text: z.string().trim().max(120).nullish(),
        /** Marketin sitesinde bulunan ürün (lib/receipt/lookup.ts); lota bağlanır */
        product: z
          .object({
            name: z.string().trim().min(1).max(120),
            brand: z.string().trim().max(80).nullish(),
            packSize: z.number().positive().max(1_000_000).nullish(),
            packUnit: z.string().trim().max(10).nullish(),
            kcalPerPack: z.number().min(0).max(250_000).nullish(),
            url: z.string().max(500).refine(isHttpUrl).nullish(),
          })
          .nullish(),
      }).refine((r) => !!r.catalogItemId !== !!r.newItem, { error: "Kalem seçin." }),
    )
    .min(1, "Stoğa eklenecek satır seçin.")
    .max(RECEIPT_MAX_ROWS, `Tek seferde en fazla ${RECEIPT_MAX_ROWS} satır eklenebilir.`),
});
export type ReceiptAddInput = z.input<typeof receiptAddSchema>;

export interface ReceiptAddResult {
  /** Açılan kayıt sayısı: aynı ürünün satırları birleştiği için satırdan az olabilir */
  created: number;
  settled: SettledListItem[];
}

type NewItem = { name: string; category: ReceiptCategory };

/** Haneye özel açılan kalemin tarih türü */
export const dateTypeForNewItem = (item: NewItem) => (isFoodItem(item) ? "TETT" : item.category === "Sağlık" ? "SKT" : "none");

/** Yeni kalemleri açar; ad → kalem kimliği. Aynı adlı genel ya da hane kalemi varsa yenisi açılmaz. */
export async function ensureItems(tx: Db, householdId: string, wanted: { item: NewItem; unit: string }[]): Promise<Map<string, string>> {
  const byName = new Map<string, string>();
  if (!wanted.length) return byName;
  const rows = await tx
    .select({ id: catalogItem.id, name: catalogItem.name, slug: catalogItem.slug, category: catalogItem.category, sort: catalogItem.sort, householdId: catalogItem.householdId })
    .from(catalogItem)
    .where(or(isNull(catalogItem.householdId), eq(catalogItem.householdId, householdId)));
  // Görev kalemleri stoğa girmez: aynı adı taşısa da eşleşmez
  for (const r of rows) if (r.category !== "Yapılacak") byName.set(normalizeForMatch(r.name), r.id);
  const slugs = new Set(rows.filter((r) => r.householdId).map((r) => r.slug));
  let sort = rows.reduce((m, r) => Math.max(m, r.sort), 0);
  for (const { item, unit } of wanted) {
    const key = normalizeForMatch(item.name);
    if (byName.has(key)) continue;
    // Uzun adlarda slug kısalır: farklı iki ad aynı slug'a düşerse sonuna sayı eklenir
    const base = householdSlug(item.name);
    let slug = base;
    for (let n = 2; slugs.has(slug); n++) slug = `${base}-${n}`;
    slugs.add(slug);
    const [row] = await tx
      .insert(catalogItem)
      .values({
        householdId,
        slug,
        name: item.name,
        category: item.category,
        unit,
        defaultPriority: "iyi",
        dateTypeDefault: dateTypeForNewItem(item),
        sort: ++sort,
      })
      .returning({ id: catalogItem.id });
    byName.set(key, row.id);
  }
  return byName;
}

/**
 * Fişte ayrı satırlara basılmış aynı ürün tek kayıt olur: miktar ve tutar toplanır, son tarih bir kez girilir. Marketteki
 * ürünü seçilmiş satırlar o ürüne, seçilmemişler belgedeki yazıya göre eşleşir; yazısız satır birleştirilmez. Bir satırın
 * tutarı bilinmiyorsa toplam da bilinmez.
 */
function mergeSameProduct<T extends { itemId: string; quantity: number; unit: string; price?: number | null; text?: string | null; product?: object | null }>(rows: readonly T[]): T[] {
  const merged = new Map<unknown, T>();
  for (const r of rows) {
    const same = r.product ?? (r.text ? normalizeForMatch(r.text) : null);
    const key = same ? JSON.stringify([r.itemId, r.unit, same]) : r;
    const first = merged.get(key);
    merged.set(
      key,
      first
        ? {
            ...first,
            quantity: Math.round((first.quantity + r.quantity) * 1000) / 1000,
            price: first.price == null || r.price == null ? null : Math.round((first.price + r.price) * 100) / 100,
          }
        : r,
    );
  }
  return [...merged.values()];
}

export async function addReceiptLots(db: Db, householdId: string, userId: string | null, raw: ReceiptAddInput, today: string): Promise<ReceiptAddResult> {
  const input = receiptAddSchema.parse(raw);
  const doc = input.source === "fatura" ? "Fatura" : "Fiş";
  const origin = input.store ? `${doc} (${input.store})` : doc;

  return db.transaction(async (tx) => {
    const created = await ensureItems(tx, householdId, input.rows.flatMap((r) => (r.newItem ? [{ item: r.newItem, unit: r.unit }] : [])));
    const rows = mergeSameProduct(input.rows.map((r) => ({ ...r, itemId: r.newItem ? created.get(normalizeForMatch(r.newItem.name))! : r.catalogItemId! })));
    const items = await tx
      .select({ id: catalogItem.id, dateTypeDefault: catalogItem.dateTypeDefault })
      .from(catalogItem)
      .where(inArray(catalogItem.id, [...new Set(rows.map((r) => r.itemId))]));
    const dateType = new Map(items.map((i) => [i.id, i.dateTypeDefault]));
    const settled: SettledListItem[] = [];
    const productFor = async (r: (typeof rows)[number]): Promise<string | null> => {
      if (!r.product) return null;
      const p = r.product;
      const [row] = await tx
        .insert(product)
        .values({
          householdId,
          catalogItemId: r.itemId,
          name: p.name,
          brand: p.brand || null,
          packSize: p.packSize ?? null,
          packUnit: p.packUnit ?? null,
          kcalPerPack: p.kcalPerPack ?? null,
          url: p.url ?? null,
          source: "manual",
        })
        .returning({ id: product.id });
      return row.id;
    };
    for (const r of rows) {
      // Kalemin varlığı ve haneye aitliği createLot içinde denetlenir
      const lot = await createLot(tx, householdId, userId, {
        catalogItemId: r.itemId,
        productId: await productFor(r),
        locationId: input.locationId ?? null,
        quantity: r.quantity,
        unit: r.unit,
        dateType: dateType.get(r.itemId) ?? "none",
        acquiredOn: input.acquiredOn ?? today,
        price: r.price ?? null,
        note: r.text ? `${origin}: ${r.text}` : origin,
      });
      for (const s of await settleListForLot(tx, householdId, userId, lot)) {
        // Aynı satır birden çok lotla düştüyse ilk önceki durumu geri al için korunur
        const i = settled.findIndex((x) => x.id === s.id);
        if (i < 0) settled.push(s);
        else settled[i] = { ...s, before: settled[i].before };
      }
    }
    return { created: rows.length, settled };
  });
}
