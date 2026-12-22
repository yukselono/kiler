/**
 * Fişten toplu stoğa ekleme (SPEC §5.15): gözden geçirilmiş satırlar tek işlemde lot olur ve alışveriş listesinden
 * düşer (`settleListForLot`). Fişte son kullanma tarihi yoktur: lot kalemin tarih türüyle ama tarihsiz açılır,
 * tur modu tarihi sorar. Fiyat ve alış günü lotta saklanır; satırın fişteki yazısı nota yazılır.
 */
import { inArray } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/lib/db/client";
import { catalogItem } from "@/lib/db/schema";
import type { SettledListItem } from "@/lib/list-settle";
import { optionalIsoDate } from "@/lib/schemas";
import { settleListForLot } from "./list";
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
        catalogItemId: z.uuid({ error: "Kalem seçin." }),
        quantity: z.number().positive("Miktar sıfırdan büyük olmalı.").max(100_000, "Miktar çok büyük."),
        unit: z.string().trim().min(1).max(20),
        price: z.number().min(0).max(1_000_000).nullish(),
        text: z.string().trim().max(120).nullish(),
      }),
    )
    .min(1, "Stoğa eklenecek satır seçin.")
    .max(RECEIPT_MAX_ROWS, `Tek seferde en fazla ${RECEIPT_MAX_ROWS} satır eklenebilir.`),
});
export type ReceiptAddInput = z.input<typeof receiptAddSchema>;

export interface ReceiptAddResult {
  created: number;
  settled: SettledListItem[];
}

export async function addReceiptLots(db: Db, householdId: string, userId: string | null, raw: ReceiptAddInput, today: string): Promise<ReceiptAddResult> {
  const input = receiptAddSchema.parse(raw);
  const ids = [...new Set(input.rows.map((r) => r.catalogItemId))];
  const items = await db.select({ id: catalogItem.id, dateTypeDefault: catalogItem.dateTypeDefault }).from(catalogItem).where(inArray(catalogItem.id, ids));
  const dateType = new Map(items.map((i) => [i.id, i.dateTypeDefault]));
  const doc = input.source === "fatura" ? "Fatura" : "Fiş";
  const origin = input.store ? `${doc} (${input.store})` : doc;

  return db.transaction(async (tx) => {
    const settled: SettledListItem[] = [];
    for (const r of input.rows) {
      // Kalemin varlığı ve haneye aitliği createLot içinde denetlenir
      const lot = await createLot(tx, householdId, userId, {
        catalogItemId: r.catalogItemId,
        locationId: input.locationId ?? null,
        quantity: r.quantity,
        unit: r.unit,
        dateType: dateType.get(r.catalogItemId) ?? "none",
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
    return { created: input.rows.length, settled };
  });
}
