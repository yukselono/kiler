/**
 * Nottan envanter güncelleme (SPEC §5.20): kayıt özetleri ve gözden geçirilmiş satırların tek işlemde yazılması.
 * Eşleşen kaydın yalnızca miktarı ve son tarihi değişir (konum, fiyat, not kalır); eşleşmeyen satır yeni kayıt olur.
 */
import { and, eq, inArray, isNull, or } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/lib/db/client";
import { catalogItem, lot, product } from "@/lib/db/schema";
import type { DateType } from "@/lib/engine/types";
import { isFoodItem, normalizeForMatch } from "@/lib/import/mapping";
import { isCountUnit } from "@/lib/engine/units";
import { duplicateGroups } from "@/lib/inventory/duplicates";
import type { SettledListItem } from "@/lib/list-settle";
import { type PasteLot, receiptTextOf } from "@/lib/paste/match";
import { packFromText, PASTE_MAX_ROWS } from "@/lib/paste/parse";
import { RECEIPT_CATEGORIES, type ReceiptCategory } from "@/lib/receipt/lines";
import { optionalIsoDate } from "@/lib/schemas";
import { listLots } from "./inventory";
import { settleListForLot } from "./list";
import { createLot, INACTIVE_STATUSES, type LotPatch, updateLot } from "./lots";
import { ensureItems } from "./receipt";

export async function pasteLots(db: Db, householdId: string, today: string): Promise<PasteLot[]> {
  const rows = await listLots(db, householdId, today);
  const groups = new Map<string, string>();
  for (const g of duplicateGroups(rows)) {
    for (const r of g) {
      const same = g.filter((x) => x.lot.expiresOn === r.lot.expiresOn);
      if (same.length > 1) groups.set(r.lot.id, same[0].lot.id);
    }
  }
  return rows.map((r) => {
    const receiptText = receiptTextOf(r.lot.note);
    return {
      id: r.lot.id,
      title: r.title,
      catalogItemId: r.item.id,
      itemName: r.item.name,
      category: r.item.category,
      receiptText,
      quantity: r.lot.quantity,
      unit: r.lot.unit,
      expiresOn: r.lot.expiresOn,
      datePrecision: r.lot.datePrecision,
      location: r.location?.name ?? null,
      pack: r.product?.packSize && r.product.packUnit ? { size: r.product.packSize, unit: r.product.packUnit } : packFromText(receiptText),
      countPack: isCountUnit(r.product?.packUnit ?? r.item.packUnit),
      group: groups.get(r.lot.id) ?? null,
    };
  });
}

/** Kullanıcıya olduğu gibi gösterilebilecek hata (sunucu işlemi UserError'a çevirir). */
export class PasteError extends Error {}

export const pasteApplySchema = z.object({
  /** Yeni kayıtların konumu */
  locationId: z.uuid().nullish(),
  rows: z
    .array(
      z
        .object({
          lotId: z.uuid().nullish(),
          catalogItemId: z.uuid().nullish(),
          newCategory: z.enum(RECEIPT_CATEGORIES as [ReceiptCategory, ...ReceiptCategory[]]).nullish(),
          name: z.string().trim().min(1).max(120),
          /** null: kayıttaki miktar değişmez */
          quantity: z.number().positive("Miktar sıfırdan büyük olmalı.").max(100_000, "Miktar çok büyük.").nullable(),
          unit: z.string().trim().min(1).max(20),
          /** Boş: kayıttaki tarih değişmez */
          expiresOn: optionalIsoDate,
          datePrecision: z.enum(["day", "month", "year"]).nullish(),
          dateType: z.enum(["SKT", "TETT", "STT"]).nullish(),
        })
        .refine((r) => [r.lotId, r.catalogItemId, r.newCategory].filter(Boolean).length === 1, { error: "Kayıt ya da kalem seçin." }),
    )
    .min(1, "En az bir satır seçin.")
    // Ayrı kayıtlardaki ürünün her kaydı ayrı satırdır
    .max(PASTE_MAX_ROWS * 3, "Çok fazla kayıt var. Notu ikiye bölüp ayrı ayrı işleyin.")
    .refine((rows) => {
      const ids = rows.flatMap((r) => (r.lotId ? [r.lotId] : []));
      return new Set(ids).size === ids.length;
    }, "Aynı kayıt iki satırda seçili."),
});
export type PasteApplyInput = z.input<typeof pasteApplySchema>;

export interface PasteApplyResult {
  updated: number;
  created: number;
  settled: SettledListItem[];
}

/** Tarihin türü: kaydın kendi türü, yoksa kalemin türü. Günlük dilde her tarihe "SKT" dendiği için nottaki sözcük en sonda gelir. */
export function pasteDateType(current: DateType, item: { name: string; category: string; dateTypeDefault: DateType }, mentioned: "SKT" | "TETT" | "STT" | null): DateType {
  const dated = (t: DateType) => t === "SKT" || t === "TETT" || t === "STT";
  if (dated(current)) return current;
  if (dated(item.dateTypeDefault)) return item.dateTypeDefault;
  if (mentioned === "TETT" || mentioned === "STT") return mentioned;
  return isFoodItem(item) ? "TETT" : "SKT";
}

/** Genel kalemde ("Kuru gıda") yeni kayıt nottaki adıyla görünsün: hanenin aynı adlı ürünü ya da yeni ürün. */
export async function ensureProduct(tx: Db, householdId: string, item: { id: string; name: string }, name: string): Promise<string | null> {
  const key = normalizeForMatch(name);
  if (key === normalizeForMatch(item.name)) return null;
  const rows = await tx
    .select({ id: product.id, brand: product.brand, name: product.name })
    .from(product)
    .where(and(eq(product.catalogItemId, item.id), or(isNull(product.householdId), eq(product.householdId, householdId))));
  const found = rows.find((p) => normalizeForMatch(p.name) === key || normalizeForMatch(`${p.brand ?? ""} ${p.name}`) === key);
  if (found) return found.id;
  const [row] = await tx.insert(product).values({ householdId, catalogItemId: item.id, name, source: "manual" }).returning({ id: product.id });
  return row.id;
}

export async function applyPaste(db: Db, householdId: string, userId: string | null, raw: PasteApplyInput): Promise<PasteApplyResult> {
  const input = pasteApplySchema.parse(raw);
  return db.transaction(async (tx) => {
    const lotIds = input.rows.flatMap((r) => (r.lotId ? [r.lotId] : []));
    const lots = new Map(
      lotIds.length
        ? (
            await tx
              .select({ lot, item: catalogItem })
              .from(lot)
              .innerJoin(catalogItem, eq(catalogItem.id, lot.catalogItemId))
              .where(and(eq(lot.householdId, householdId), inArray(lot.id, lotIds)))
          ).map((r) => [r.lot.id, r])
        : [],
    );
    const created = await ensureItems(
      tx,
      householdId,
      input.rows.flatMap((r) => (r.newCategory ? [{ item: { name: r.name, category: r.newCategory }, unit: r.unit }] : [])),
    );
    const itemOf = (r: (typeof input.rows)[number]) => r.catalogItemId ?? created.get(normalizeForMatch(r.name))!;
    const newIds = [...new Set(input.rows.flatMap((r) => (r.lotId ? [] : [itemOf(r)])))];
    const items = new Map(
      newIds.length
        ? (
            await tx
              .select()
              .from(catalogItem)
              .where(and(inArray(catalogItem.id, newIds), or(isNull(catalogItem.householdId), eq(catalogItem.householdId, householdId))))
          ).map((i) => [i.id, i])
        : [],
    );

    const result: PasteApplyResult = { updated: 0, created: 0, settled: [] };
    for (const r of input.rows) {
      const date = r.expiresOn ? { expiresOn: r.expiresOn, datePrecision: r.datePrecision ?? ("day" as const) } : null;
      if (r.lotId) {
        const current = lots.get(r.lotId);
        if (!current || (INACTIVE_STATUSES as readonly string[]).includes(current.lot.status)) {
          throw new PasteError(`“${r.name}” için seçilen kayıt artık stokta değil. Notu yeniden okutun.`);
        }
        const patch: LotPatch = {
          ...(r.quantity !== null ? { quantity: r.quantity, unit: r.unit, needsCheck: false } : {}),
          ...(date ? { ...date, dateType: pasteDateType(current.lot.dateType, current.item, r.dateType ?? null) } : {}),
        };
        await updateLot(tx, householdId, userId, r.lotId, patch);
        result.updated++;
        continue;
      }
      const item = items.get(itemOf(r));
      if (!item) throw new PasteError(`“${r.name}” için seçilen kalem bulunamadı.`);
      const row = await createLot(tx, householdId, userId, {
        catalogItemId: item.id,
        productId: await ensureProduct(tx, householdId, item, r.name),
        locationId: input.locationId ?? null,
        quantity: r.quantity ?? 1,
        unit: r.unit,
        dateType: date ? pasteDateType("none", item, r.dateType ?? null) : item.dateTypeDefault,
        ...date,
        acquiredOn: null,
      });
      result.created++;
      for (const s of await settleListForLot(tx, householdId, userId, row)) {
        const i = result.settled.findIndex((x) => x.id === s.id);
        if (i < 0) result.settled.push(s);
        else result.settled[i] = { ...s, before: result.settled[i].before };
      }
    }
    return result;
  });
}
