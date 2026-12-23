/**
 * Fotoğraftan ürün etiketi okuma (Claude Haiku 5.5; `AI_LABEL_MODEL=claude-sonnet-5-5` ile Sonnet): ürün adı, marka, barkod, paket boyutu, kalori, son tarih
 * (SKT/TETT/STT) ve hanenin katalog kalemi. Sonuç formu doldurur; kullanıcı kontrol edip kaydeder.
 *
 * - Fotoğraflar istemcide küçültülür (en uzun kenar 1568 px) ve yalnızca bu çağrı için Anthropic'e gönderilir;
 *   Kiler fotoğrafı ve modelin yanıtını saklamaz (kullanım sayısı ve belirteç adedi: ai_usage).
 * - Yapılandırılmış çıktı (JSON şeması) ve sonrasında sıkı doğrulama: okunamayan ya da tutarsız alan null olur.
 *   Yanlış bir son tarih hiç tarih olmamasından kötüdür.
 * - Güvenlik sınıflandırıcısı nadiren reddedebilir. Sonnet 5.5'te sunucu tarafı yedek model (`fallbacks: "default"`)
 *   açılır; Haiku 5.5'te yedek yoktur (parametre gönderilmez), ret istemcide "okunamadı" olarak gösterilir.
 *
 * Next.js'e bağlı değildir (testler sahte istemciyle çalıştırır).
 */
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { isValidGtinChecksum, normalizeEanInput } from "@/lib/barcode/ean";
import { PACK_UNITS, type PackUnit } from "@/lib/barcode/units";
import { daysInMonth, endOfMonthIso, isoDate } from "@/lib/dates";

export const LABEL_MODELS = ["claude-haiku-5-5", "claude-sonnet-5-5"] as const;
export type LabelModel = (typeof LABEL_MODELS)[number];
export const LABEL_MODEL: LabelModel = "claude-haiku-5-5";

/** Kullanılacak model: `AI_LABEL_MODEL` listede varsa o, yoksa Haiku 5.5. */
export function labelModel(env: Record<string, string | undefined> = process.env): LabelModel {
  const v = env.AI_LABEL_MODEL?.trim();
  return (LABEL_MODELS as readonly string[]).includes(v ?? "") ? (v as LabelModel) : LABEL_MODEL;
}
export const LABEL_MAX_IMAGES = 3;
export const LABEL_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export type LabelImageType = (typeof LABEL_IMAGE_TYPES)[number];

const DATE_TYPES = ["SKT", "TETT", "STT"] as const;
export type LabelDateType = (typeof DATE_TYPES)[number];

/** Modelin doldurduğu şema (alan açıklamaları modele gider). */
export const labelOutputSchema = z.object({
  isProduct: z.boolean().describe("false if the photos do not show a product package"),
  name: z.string().nullable().describe("Product name in Turkish without the brand, as a shopper would say it"),
  brand: z.string().nullable().describe("Brand only"),
  barcode: z.string().nullable().describe("EAN/UPC digits printed under the barcode, only if every digit is legible"),
  packSize: z.number().nullable().describe("Net quantity of one package (number only)"),
  packUnit: z.enum(PACK_UNITS).nullable().describe("Unit of packSize"),
  kcalPerPack: z.number().nullable().describe("Energy of the whole package in kcal"),
  dateType: z.enum(DATE_TYPES).nullable().describe("Kind of the expiry date printed on the package"),
  expiresYear: z.number().int().nullable().describe("Four-digit year of the expiry date"),
  expiresMonth: z.number().int().nullable().describe("Month (1-12) of the expiry date"),
  expiresDay: z.number().int().nullable().describe("Day of the expiry date; null if only month and year are printed"),
  catalogIndex: z.number().int().nullable().describe("Number of the matching household catalog item, or null"),
  note: z.string().nullable().describe("One short Turkish sentence if something needs the user's attention, else null"),
});
export type LabelOutput = z.infer<typeof labelOutputSchema>;

export const LABEL_SYSTEM_PROMPT = `You read photos of one packaged product that a household in Turkey is adding to its emergency-supply inventory, and fill the JSON fields from what is visible on the package.

Read, don't guess: when a field is not legible in the photos, return null. A wrong expiry date is worse than none, because the household relies on it to rotate food before it spoils.

- name: the product in Turkish, without the brand (e.g. "Zeytinyağlı ton balığı", "Uzun ömürlü süt"). brand: the brand only.
- barcode: only when every digit under the barcode is legible.
- packSize + packUnit: net quantity of one package as sold (500 g, 1,5 L, 4 adet). For a multipack sold as one unit, the total (3 × 80 g → 240 g).
- kcalPerPack: per-100 g (or ml) energy in kcal × net quantity ÷ 100, only when the nutrition table is legible. Use kcal, not kJ.
- Expiry dates on Turkish packages: "S.K.T." / "Son Kullanma Tarihi" → SKT; "T.E.T.T." / "Tavsiye Edilen Tüketim Tarihi" → TETT; "S.T.T." / "Son Tüketim Tarihi" → STT. Production dates ("Üretim", "Ü.T.", "ÜRT", "Prod.") are not the expiry: ignore them. A date with no label counts only when it is clearly an expiry (e.g. "EXP", "BBE", "Best before"); pick the closest type.
- Dates are written day-month-year in Turkey (15.03.2027, 15/03/27, 03.2027). Two-digit years mean 20xx. When only month and year are printed, leave expiresDay null.
- catalogIndex: the number of the household catalog item (listed in the message) this product is a stock of, or null when none fits.
- note: only for something the user should check before saving (e.g. "Tarihin son hanesi okunmuyor."); otherwise null.`;

export interface LabelCatalogItem {
  id: string;
  /** Eş anlamlı adlar için (modele gitmez) */
  slug?: string;
  name: string;
  category: string;
}

export interface LabelImage {
  mediaType: LabelImageType;
  /** base64, satır sonu yok */
  data: string;
}

/** Doğrulanmış okuma: istemciye giden biçim. */
export interface LabelReading {
  isProduct: boolean;
  name: string | null;
  brand: string | null;
  barcode: string | null;
  packSize: number | null;
  packUnit: PackUnit | null;
  kcalPerPack: number | null;
  date: { iso: string; precision: "day" | "month"; type: LabelDateType | null } | null;
  catalogItemId: string | null;
  note: string | null;
}

const clean = (s: string | null, max: number) => {
  const t = s?.replace(/\s+/g, " ").trim() ?? "";
  return t ? t.slice(0, max) : null;
};

/** Model çıktısını doğrular: tutarsız ya da akla yatmayan değerler atılır. `today`: YYYY-AA-GG (hanenin saat dilimi). */
export function toLabelReading(out: LabelOutput, catalog: readonly LabelCatalogItem[], today: string): LabelReading {
  const digits = out.barcode?.replace(/\D/g, "") ?? "";
  const ean = normalizeEanInput(digits);
  const barcode = ean && isValidGtinChecksum(ean) ? ean : null;

  const packSize = out.packSize !== null && out.packSize > 0 && out.packSize < 1_000_000 ? out.packSize : null;
  const kcal = out.kcalPerPack !== null && out.kcalPerPack > 0 && out.kcalPerPack < 100_000 ? Math.round(out.kcalPerPack) : null;

  let date: LabelReading["date"] = null;
  const y = out.expiresYear;
  const m = out.expiresMonth;
  const thisYear = Number(today.slice(0, 4));
  if (y !== null && m !== null && y >= thisYear - 5 && y <= thisYear + 30 && m >= 1 && m <= 12) {
    const d = out.expiresDay;
    if (d !== null && d >= 1 && d <= daysInMonth(y, m)) date = { iso: isoDate(y, m, d), precision: "day", type: out.dateType };
    else if (d === null) date = { iso: endOfMonthIso(y, m), precision: "month", type: out.dateType };
  }

  const idx = out.catalogIndex;
  const item = idx !== null && Number.isInteger(idx) && idx >= 0 && idx < catalog.length ? catalog[idx] : null;

  return {
    isProduct: out.isProduct,
    name: clean(out.name, 120),
    brand: clean(out.brand, 80),
    barcode,
    packSize,
    packUnit: packSize !== null ? out.packUnit : null,
    kcalPerPack: kcal,
    date,
    catalogItemId: item?.id ?? null,
    note: clean(out.note, 200),
  };
}

/** Katalog listesi ve bugünün tarihi: aynı hane için bir tur boyunca değişmez, önbelleğe alınır. */
export function labelContextText(catalog: readonly LabelCatalogItem[], today: string): string {
  const lines = catalog.map((c, i) => `${i}. ${c.name} (${c.category})`);
  return `Today is ${today}.\n\nHousehold catalog:\n${lines.join("\n")}`;
}

export interface LabelUsage {
  model: string;
  inputTokens: number;
  outputTokens: number;
}

/** Model yanıt verdi ama sonuç kullanılamıyor (reddetti ya da çıktı yarım kaldı); belirteçler yine harcandı. */
export class LabelReadError extends Error {
  constructor(
    public code: "refused" | "incomplete",
    public usage: LabelUsage,
  ) {
    super(code === "refused" ? "Model fotoğrafı okumayı reddetti." : "Model çıktısı yarım kaldı.");
  }
}

export interface LabelReadResult extends LabelUsage {
  reading: LabelReading;
}

/** Fotoğrafları okur. İstemci verilmezse ANTHROPIC_API_KEY ile oluşturulur. */
export async function readLabel(opts: {
  images: readonly LabelImage[];
  catalog: readonly LabelCatalogItem[];
  today: string;
  model?: LabelModel;
  client?: Anthropic;
}): Promise<LabelReadResult> {
  const client = opts.client ?? new Anthropic();
  const model = opts.model ?? LABEL_MODEL;
  const response = await client.beta.messages.parse(
    {
      model,
      // Düşünme varsayılan olarak açık ve max_tokens'tan yer: kısa JSON için bol pay.
      max_tokens: 8000,
      // Sunucu tarafı yedek model yalnızca Sonnet 5.5'te var; Haiku 5.5'e gönderilmez.
      ...(model === "claude-sonnet-5-5" ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
      output_config: { effort: "low", format: betaZodOutputFormat(labelOutputSchema) },
      system: LABEL_SYSTEM_PROMPT,
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: labelContextText(opts.catalog, opts.today), cache_control: { type: "ephemeral" } },
            ...opts.images.map((img) => ({
              type: "image" as const,
              source: { type: "base64" as const, media_type: img.mediaType, data: img.data },
            })),
            { type: "text", text: "Read the product in these photos." },
          ],
        },
      ],
    },
    // Kullanıcı telefonda bekliyor: uzun beklemek yerine bir kez yeniden denenir, sonra hata gösterilir.
    { timeout: 60_000, maxRetries: 1 },
  );

  const usage: LabelUsage = {
    model: response.model,
    inputTokens:
      response.usage.input_tokens + (response.usage.cache_creation_input_tokens ?? 0) + (response.usage.cache_read_input_tokens ?? 0),
    outputTokens: response.usage.output_tokens,
  };
  if (response.stop_reason === "refusal") throw new LabelReadError("refused", usage);
  if (response.stop_reason === "max_tokens" || !response.parsed_output) throw new LabelReadError("incomplete", usage);
  return { reading: toLabelReading(response.parsed_output, opts.catalog, opts.today), ...usage };
}
