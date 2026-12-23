/**
 * POST /api/fis-oku — market fişinin fotoğrafından ya da PDF faturadan alınan ürünler (Claude Haiku 5.5; lib/ai/receipt.ts).
 *
 * İstek: multipart/form-data, 1–3 `foto` (uzun fiş parça parça; JPEG/PNG/WebP, her biri en çok 2,5 MB)
 * ya da tek `pdf` (en çok 4 MB, 20 sayfa, şifresiz), isteğe bağlı `hane`. Yanıt: { reading: ReceiptReading, remaining }. Hatalar ve sınırlar /api/urun-oku ile aynıdır ve aynı günlük
 * kotayı paylaşır (lib/ai/route.ts). Fotoğraf ve PDF saklanmaz; her çağrı ai_usage'a "receipt" olarak yazılır.
 */
import type { NextRequest } from "next/server";
import { labelModel } from "@/lib/ai/label";
import { readReceipt } from "@/lib/ai/receipt";
import { RECEIPT_MAX_IMAGES } from "@/lib/receipt/lines";
import { aiFailure, NO_STORE, openAiRequest } from "@/lib/ai/route";
import { todayInTz } from "@/lib/dates";
import { db } from "@/lib/db/client";
import { stockOptions } from "@/lib/services/catalog-options";

export const maxDuration = 120;

export async function POST(request: NextRequest) {
  const req = await openAiRequest(request, { kind: "receipt", maxImages: RECEIPT_MAX_IMAGES, tag: "fis-oku", pdf: true });
  if (req instanceof Response) return req;

  // Yalnızca stoğa girebilen kalemler (görevler eşleşmesin)
  const catalog = (await stockOptions(db, req.householdId)).map((c) => ({ id: c.id, slug: c.slug, name: c.name, category: c.category }));
  const model = labelModel();
  try {
    const result = await readReceipt({ images: req.images, pdf: req.pdf, catalog, today: todayInTz(req.timezone), model });
    await req.record(result, true);
    return Response.json({ reading: result.reading, remaining: req.remaining - 1 }, { headers: NO_STORE });
  } catch (err) {
    return aiFailure(err, req, model, {
      tag: "fis-oku",
      unreadable: req.pdf
        ? "Fatura okunamadı. Faturanın fotoğrafını çekebilir ya da ürünleri elle ekleyebilirsiniz."
        : "Fiş okunamadı. Fişi düz bir yüzeyde, iyi ışıkta ve yakından çekin; uzun fişi parça parça çekebilirsiniz.",
    });
  }
}
