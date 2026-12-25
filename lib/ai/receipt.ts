/**
 * Market fişinin fotoğrafından ya da PDF faturadan alınan ürünleri okuma (Claude Haiku 5.5; `AI_LABEL_MODEL` ile Sonnet 5.5): mağaza,
 * alış tarihi ve satırlar (ürün, marka, adet, paket boyutu, satır tutarı, hanenin katalog kalemi). Sonuç gözden
 * geçirme ekranını doldurur; kullanıcı satırları seçip düzeltir, sonra stoğa toplu eklenir (SPEC §5.15).
 *
 * Etiket okumayla aynı ilkeler (lib/ai/label.ts): fotoğraf ve yanıt saklanmaz (yalnızca ai_usage), yapılandırılmış
 * çıktı sıkı doğrulanır, okunamayan ya da akla yatmayan alan null olur. Fişte son kullanma tarihi yoktur: tarih
 * sonra tur modunda girilir. Faturadaki alıcı bilgileri (ad, adres, vergi/T.C. kimlik no) şemada yoktur, istenmez.
 *
 * Next.js'e bağlı değildir (testler sahte istemciyle çalıştırır).
 */
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { PACK_UNITS } from "@/lib/barcode/units";
import { addDays, daysInMonth, isoDate } from "@/lib/dates";
import { sureMatcher } from "@/lib/import/mapping";
import { RECEIPT_CATEGORIES, type ReceiptCategory, type ReceiptLine, type ReceiptReading } from "@/lib/receipt/lines";
import { type LabelCatalogItem, type LabelImage, LabelReadError, type LabelModel, type LabelUsage, LABEL_MODEL, labelContextText } from "./label";

export const RECEIPT_MAX_LINES = 80;

const lineSchema = z.object({
  text: z.string().describe("The product line exactly as printed"),
  name: z.string().nullable().describe("What the product is, in plain Turkish without brand or abbreviations"),
  unclear: z.boolean().describe("true when the printed line does not say what kind of product it is"),
  brand: z.string().nullable().describe("Brand only, if recognisable"),
  count: z.number().nullable().describe("Number of packages bought (the multiplier, e.g. 3 for '3 X 12,50'); null if not printed"),
  packSize: z.number().nullable().describe("Net quantity of one package if printed (1 for '1L', 500 for '500G'); for weighed goods the weight"),
  packUnit: z.enum(PACK_UNITS).nullable().describe("Unit of packSize"),
  totalPrice: z.number().nullable().describe("Line total in TL including VAT, after any line discount"),
  catalogIndex: z.number().int().nullable().describe("Number of the matching household catalog item, or null"),
  category: z.enum(RECEIPT_CATEGORIES as [ReceiptCategory, ...ReceiptCategory[]]).describe("Best-fitting category; always filled, also when catalogIndex is null"),
});

/** Modelin doldurduğu şema (alan açıklamaları modele gider). */
export const receiptOutputSchema = z.object({
  isReceipt: z.boolean().describe("false if this is not a shopping receipt or an invoice for purchased products"),
  store: z.string().nullable().describe("Store, chain or online marketplace that sold the goods"),
  purchaseYear: z.number().int().nullable(),
  purchaseMonth: z.number().int().nullable(),
  purchaseDay: z.number().int().nullable(),
  lines: z.array(lineSchema).describe("Purchased product lines in printed order"),
  note: z.string().nullable().describe("One short Turkish sentence if something needs the user's attention, else null"),
});
export type ReceiptOutput = z.infer<typeof receiptOutputSchema>;

export const RECEIPT_SYSTEM_PROMPT = `You read a shopping receipt (fiş, as photos) or an invoice (fatura, e-Arşiv, e-Fatura; as photos or a PDF) from a store in Turkey. A household is adding what it bought to its emergency-supply inventory. Fill the JSON fields from what is printed.

Read, don't guess: when a value is not legible, return null.

- lines: one entry per purchased product, in printed order. Skip totals (TOPLAM, ARA TOPLAM), VAT (KDV, TOPKDV), payment (NAKİT, KREDİ KARTI, PARA ÜSTÜ), discount-only lines (İNDİRİM), loyalty, the carrier-bag fee (POŞET, ALIŞVERİŞ POŞETİ; but ÇÖP POŞETİ, BUZDOLABI POŞETİ are products), shipping and service fees (KARGO, HİZMET BEDELİ) and footer text. When the same product is printed on several lines, keep them separate.
- text: the product line as printed (e.g. "PNR SUT Y.YAGLI 1L"), without the price.
- name: what the product is in plain Turkish without brand or abbreviations, as a shopper would say it ("Yarım yağlı süt", "Nohut konservesi", "Alkalin pil AA"). brand: the brand when recognisable from the abbreviation (PNR → Pınar), else null.
- unclear: true when the line only prints a brand, series or word that does not tell what the product is ("ORNEK GOLD SERISI"). Then do not invent a kind of product such as "Gurme ürün" or "Özel ürün": set name to the printed words in normal spelling, brand included ("Örnek Gold Serisi"), and brand to null. Otherwise false.
- count: the package multiplier ("3 AD X 12,50" or "3 X 12,50" on the line or the line above → 3). null when no multiplier is printed.
- packSize + packUnit: the net quantity of one package when printed in the line (1L, 500G, 5 LT, 4'LÜ → 4 adet). For goods sold by weight ("0,742 KG X 89,90"), packSize is the weight (0.742, kg) and count is null.
- totalPrice: the line total in TL after a discount printed directly under it. Turkish receipts use a decimal comma (12,50 → 12.5).
- On an invoice, lines are the rows of the goods table (Mal Hizmet). count is the Miktar column when its unit is pieces (Adet, C62, Paket, Koli); a quantity in kg or litres is the packSize instead. totalPrice includes VAT: use the VAT-inclusive amount when printed, otherwise add the row's KDV to its Mal Hizmet Tutarı. The purchase date is Fatura Tarihi (or Sipariş Tarihi), never the due date. store is the seller (or the marketplace, e.g. Trendyol), never the buyer (SAYIN, Alıcı). Set isReceipt to false for bills with no products (electricity, water, gas, phone, subscriptions).
- Never put the buyer's name, address, phone, tax or ID number in any field, including note.
- Dates on receipts are day-month-year (14.12.2026, 14/12/26). Two-digit years mean 20xx.
- catalogIndex: the number of the household catalog item (listed in the message) this product is a stock of. Match by kind of product, ignoring brand, size, flavour and wording ("Koroplast çöp torbası büyük" is the rubbish-bag item). Some item names start with a purpose ("Acil tuvalet: topaklaşan kedi kumu" is cat litter, "Acil tuvalet: kalın çöp poşeti" is rubbish bags): match on the product after the colon. Return null only when the catalog has no item of that kind; never pick a different kind of product just to fill the field.
- category: always choose the best-fitting one, even when catalogIndex is null. Su: drinking water. Gıda: all food and other drinks (soup, bread, vegetables, tea). Bebek: baby food, nappies. Hijyen: cleaning, laundry, paper goods, rubbish bags, personal care, pet litter. Sağlık: medicine, first aid. Pişirme: cookware, foil, food bags, stove fuel. Isınma: blankets, clothing, heaters. Enerji: batteries, torches, candles, chargers. İletişim: radio, phone. Para & belge: stationery, documents. Güvenlik: tools, detectors and any household item that fits nowhere else.
- note: only for something the user should check (e.g. "Fişin alt kısmı fotoğrafta yok."); otherwise null.`;

const clean = (s: string | null, max: number) => {
  const t = s?.replace(/\s+/g, " ").trim() ?? "";
  return t ? t.slice(0, max) : null;
};

const inRange = (n: number | null, min: number, max: number) => (n !== null && Number.isFinite(n) && n > min && n < max ? n : null);

/** Model çıktısını doğrular. `today`: YYYY-AA-GG (hanenin saat dilimi). */
export function toReceiptReading(out: ReceiptOutput, catalog: readonly LabelCatalogItem[], today: string): ReceiptReading {
  let purchasedOn: string | null = null;
  const { purchaseYear: y, purchaseMonth: m, purchaseDay: d } = out;
  if (y !== null && m !== null && d !== null && m >= 1 && m <= 12 && y >= 2000 && y <= 2100 && d >= 1 && d <= daysInMonth(y, m)) {
    const iso = isoDate(y, m, d);
    // Gelecekteki ya da iki yıldan eski tarih: büyük olasılıkla yanlış okundu (son kullanma tarihi de olabilir)
    if (iso <= today && iso >= addDays(today, -730)) purchasedOn = iso;
  }

  const sure = sureMatcher(catalog);
  const lines: ReceiptLine[] = [];
  for (const l of out.lines.slice(0, RECEIPT_MAX_LINES)) {
    const text = clean(l.text, 120) ?? clean(l.name, 120);
    if (!text) continue;
    const count = inRange(l.count, 0, 1000);
    const packSize = inRange(l.packSize, 0, 1_000_000);
    const idx = l.catalogIndex;
    const item = idx !== null && Number.isInteger(idx) && idx >= 0 && idx < catalog.length ? catalog[idx] : null;
    lines.push({
      text,
      name: clean(l.name, 120),
      brand: clean(l.brand, 80),
      // Adet tam sayı olmalı; tartılan üründe adet 1
      count: count !== null && Number.isInteger(count) ? count : 1,
      packSize,
      packUnit: packSize !== null ? l.packUnit : null,
      totalPrice: inRange(l.totalPrice, 0, 1_000_000) ?? (l.totalPrice === 0 ? 0 : null),
      catalogItemId: (item ?? sure(l.name, l.category))?.id ?? null,
      category: l.category,
      ...(l.unclear ? { unclear: true } : {}),
    });
  }

  return { isReceipt: out.isReceipt, store: clean(out.store, 80), purchasedOn, lines, note: clean(out.note, 200) };
}

export { RECEIPT_MAX_IMAGES, type ReceiptLine, type ReceiptReading } from "@/lib/receipt/lines";

export interface ReceiptReadResult extends LabelUsage {
  reading: ReceiptReading;
}

const readInstruction = (images: number, pdf: boolean) => {
  if (pdf) return "This PDF is one invoice or receipt. Read it.";
  return images > 1 ? "These photos are parts of one receipt, top to bottom. Read it." : "Read this receipt.";
};

/** Fiş fotoğraflarını ya da PDF faturayı okur. İstemci verilmezse ANTHROPIC_API_KEY ile oluşturulur. Hata: `LabelReadError`. */
export async function readReceipt(opts: {
  images: readonly LabelImage[];
  /** PDF fatura (base64); verilirse fotoğraf gönderilmez */
  pdf?: string | null;
  catalog: readonly LabelCatalogItem[];
  today: string;
  model?: LabelModel;
  client?: Anthropic;
}): Promise<ReceiptReadResult> {
  const client = opts.client ?? new Anthropic();
  const model = opts.model ?? LABEL_MODEL;
  const response = await client.beta.messages.parse(
    {
      model,
      // Uzun fişte satır başına ~70 belirteç + düşünme payı
      max_tokens: 16000,
      ...(model === "claude-sonnet-5-5" ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
      // Kısaltmaları açmak ve kalemle eşleştirmek biraz düşünme ister
      output_config: { effort: "medium", format: betaZodOutputFormat(receiptOutputSchema) },
      system: RECEIPT_SYSTEM_PROMPT,
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: labelContextText(opts.catalog, opts.today), cache_control: { type: "ephemeral" } },
            ...(opts.pdf
              ? [{ type: "document" as const, source: { type: "base64" as const, media_type: "application/pdf" as const, data: opts.pdf } }]
              : opts.images.map((img) => ({
                  type: "image" as const,
                  source: { type: "base64" as const, media_type: img.mediaType, data: img.data },
                }))),
            { type: "text", text: readInstruction(opts.images.length, !!opts.pdf) },
          ],
        },
      ],
    },
    { timeout: 90_000, maxRetries: 1 },
  );

  const usage: LabelUsage = {
    model: response.model,
    inputTokens:
      response.usage.input_tokens + (response.usage.cache_creation_input_tokens ?? 0) + (response.usage.cache_read_input_tokens ?? 0),
    outputTokens: response.usage.output_tokens,
  };
  if (response.stop_reason === "refusal") throw new LabelReadError("refused", usage);
  if (response.stop_reason === "max_tokens" || !response.parsed_output) throw new LabelReadError("incomplete", usage);
  return { reading: toReceiptReading(response.parsed_output, opts.catalog, opts.today), ...usage };
}
