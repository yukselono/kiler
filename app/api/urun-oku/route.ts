/**
 * POST /api/urun-oku — ürün fotoğraflarından etiket okuma (Claude Haiku 5.5; lib/ai/label.ts).
 *
 * İstek: multipart/form-data, 1–3 `foto` (JPEG/PNG/WebP, her biri en çok 2,5 MB; istemci küçültür), isteğe bağlı
 * `hane` (istemcinin çevrimdışı deposunun hanesi). Yanıt: { reading: LabelReading, remaining }.
 * Hatalar JSON döner: 400 geçersiz istek · 401 oturum yok · 403 üye değil / izleyici / başka siteden istek ·
 * 413 dosya büyük · 429 sınır doldu · 503 özellik kapalı ya da servis meşgul · 502 okuma başarısız.
 * Fotoğraflar saklanmaz; her çağrı ai_usage'a belirteç sayısıyla yazılır. Ortak denetimler: lib/ai/route.ts.
 */
import type { NextRequest } from "next/server";
import { LABEL_MAX_IMAGES, labelModel, readLabel } from "@/lib/ai/label";
import { aiFailure, NO_STORE, openAiRequest } from "@/lib/ai/route";
import { todayInTz } from "@/lib/dates";
import { db } from "@/lib/db/client";
import { catalogOptions } from "@/lib/services/catalog-options";

export const maxDuration = 90;

export async function POST(request: NextRequest) {
  const req = await openAiRequest(request, { kind: "label", maxImages: LABEL_MAX_IMAGES, tag: "urun-oku" });
  if (req instanceof Response) return req;

  const catalog = (await catalogOptions(db, req.householdId)).map((c) => ({ id: c.id, name: c.name, category: c.category }));
  const model = labelModel();
  try {
    const result = await readLabel({ images: req.images, catalog, today: todayInTz(req.timezone), model });
    await req.record(result, true);
    return Response.json({ reading: result.reading, remaining: req.remaining - 1 }, { headers: NO_STORE });
  } catch (err) {
    return aiFailure(err, req, model, {
      tag: "urun-oku",
      unreadable: "Fotoğraf okunamadı. Daha yakından, net bir fotoğraf deneyin ya da bilgileri elle girin.",
    });
  }
}
