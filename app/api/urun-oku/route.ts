/**
 * POST /api/urun-oku — ürün fotoğraflarından etiket okuma (Claude Haiku 5.5; lib/ai/label.ts).
 *
 * İstek: multipart/form-data, 1–3 `foto` (JPEG/PNG/WebP, her biri en çok 2,5 MB; istemci küçültür), isteğe bağlı
 * `hane` (istemcinin çevrimdışı deposunun hanesi). Yanıt: { reading: LabelReading, remaining }.
 * Hatalar JSON döner: 400 geçersiz istek · 401 oturum yok · 403 üye değil / izleyici / başka siteden istek ·
 * 413 dosya büyük · 429 sınır doldu · 503 özellik kapalı ya da servis meşgul · 502 okuma başarısız.
 * Fotoğraflar saklanmaz; her çağrı ai_usage'a belirteç sayısıyla yazılır.
 */
import Anthropic from "@anthropic-ai/sdk";
import { cookies } from "next/headers";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { LABEL_IMAGE_TYPES, LABEL_MAX_IMAGES, type LabelImage, type LabelImageType, LabelReadError, labelModel, readLabel } from "@/lib/ai/label";
import { aiEnabled, checkAiQuota, recordAiUsage } from "@/lib/ai/quota";
import { canWrite, getCurrentUser, getMemberships, HOUSEHOLD_COOKIE } from "@/lib/dal";
import { todayInTz } from "@/lib/dates";
import { db } from "@/lib/db/client";
import { consumeRateLimit } from "@/lib/security/rate-limit";
import { catalogOptions } from "@/lib/services/catalog-options";

export const maxDuration = 90;

const MAX_IMAGE_BYTES = 2_500_000;
const NO_STORE = { "Cache-Control": "private, no-store" };

function fail(status: number, code: string, error: string, headers: Record<string, string> = {}) {
  return Response.json({ error, code }, { status, headers: { ...NO_STORE, ...headers } });
}

async function resolveMember(userId: string, requested: string | null) {
  const rows = await getMemberships(userId);
  if (requested) {
    if (!z.uuid().safeParse(requested).success) return null;
    return rows.find((r) => r.household.id === requested) ?? null;
  }
  if (rows.length === 0) return null;
  const preferred = (await cookies()).get(HOUSEHOLD_COOKIE)?.value;
  return rows.find((r) => r.household.id === preferred) ?? rows[0];
}

export async function POST(request: NextRequest) {
  if (request.headers.get("sec-fetch-site") === "cross-site") return fail(403, "forbidden_origin", "Bu istek kabul edilmedi.");
  if (!aiEnabled()) return fail(503, "disabled", "Fotoğraftan okuma şu an kapalı.");

  const user = await getCurrentUser();
  if (!user) return fail(401, "unauthenticated", "Oturum açmanız gerekiyor.");

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return fail(400, "invalid_request", "Fotoğraflar okunamadı.");
  }
  const files = form.getAll("foto").filter((f): f is File => f instanceof File);
  if (files.length === 0 || files.length > LABEL_MAX_IMAGES) {
    return fail(400, "invalid_request", `1 ile ${LABEL_MAX_IMAGES} arasında fotoğraf gönderin.`);
  }
  if (files.some((f) => !LABEL_IMAGE_TYPES.includes(f.type as LabelImageType))) {
    return fail(400, "invalid_request", "Fotoğraf JPEG, PNG ya da WebP olmalı.");
  }
  if (files.some((f) => f.size > MAX_IMAGE_BYTES)) return fail(413, "too_large", "Fotoğraf çok büyük.");

  const hane = form.get("hane");
  const member = await resolveMember(user.id, typeof hane === "string" ? hane : null);
  if (!member) return fail(403, "not_member", "Bu haneye üye değilsiniz.");
  if (!canWrite(member.membership.role)) return fail(403, "viewer", "İzleyiciler ürün ekleyemez.");
  const householdId = member.household.id;

  const burst = await consumeRateLimit(db, `ai-label:m:${user.id}`, { windowMs: 60_000, max: 6 });
  if (!burst.allowed) return fail(429, "rate_limited", "Biraz yavaş: bir dakika sonra tekrar deneyin.", { "Retry-After": "60" });
  const quota = await checkAiQuota(db, householdId);
  if (!quota.ok) {
    return fail(
      429,
      "quota",
      quota.reason === "household"
        ? "Bu hane bugünkü fotoğraf okuma hakkını kullandı. Yarın tekrar deneyin ya da bilgileri elle girin."
        : "Fotoğraftan okuma bugün için doldu. Bilgileri elle girin.",
    );
  }

  const images: LabelImage[] = await Promise.all(
    files.map(async (f) => ({ mediaType: f.type as LabelImageType, data: Buffer.from(await f.arrayBuffer()).toString("base64") })),
  );
  const catalog = (await catalogOptions(db, householdId)).map((c) => ({ id: c.id, name: c.name, category: c.category }));
  const today = todayInTz(member.household.timezone);
  const model = labelModel();
  const usageRow = (u: { model: string; inputTokens: number; outputTokens: number }, ok: boolean) =>
    recordAiUsage(db, { householdId, userId: user.id, ...u, ok }).catch((err) => console.error("[urun-oku] kullanım kaydı", err));

  try {
    const result = await readLabel({ images, catalog, today, model });
    await usageRow(result, true);
    return Response.json({ reading: result.reading, remaining: quota.remaining - 1 }, { headers: NO_STORE });
  } catch (err) {
    if (err instanceof LabelReadError) {
      await usageRow(err.usage, false);
      return fail(502, "unreadable", "Fotoğraf okunamadı. Daha yakından, net bir fotoğraf deneyin ya da bilgileri elle girin.");
    }
    // Başarısız çağrı da sayılır (döngüyle maliyet oluşmasın); belirteç bilinmiyorsa 0.
    await usageRow({ model, inputTokens: 0, outputTokens: 0 }, false);
    if (err instanceof Anthropic.RateLimitError || err instanceof Anthropic.InternalServerError || err instanceof Anthropic.APIConnectionError) {
      console.error("[urun-oku] servis", err.message);
      return fail(503, "busy", "Okuma servisi şu an meşgul. Biraz sonra tekrar deneyin.");
    }
    if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
      console.error("[urun-oku] API anahtarı geçersiz ya da yetkisiz");
      return fail(503, "disabled", "Fotoğraftan okuma şu an kullanılamıyor.");
    }
    console.error("[urun-oku]", err);
    return fail(502, "failed", "Fotoğraf okunamadı. Bilgileri elle girebilirsiniz.");
  }
}
