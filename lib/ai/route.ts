/**
 * Fotoğraf okuma uç noktalarının ortak kapısı (/api/urun-oku, /api/fis-oku): başka siteden istek, özellik kapalı,
 * oturum, fotoğraf sayısı/türü/boyutu, hane üyeliği ve yazma yetkisi, dakika sınırı ve günlük kota. Hata yanıtları
 * JSON'dur ve önbelleğe alınmaz. Okuma hatalarının yanıta çevrilmesi de buradadır (`aiFailure`).
 */
import Anthropic from "@anthropic-ai/sdk";
import { cookies } from "next/headers";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { canWrite, getCurrentUser, getMemberships, HOUSEHOLD_COOKIE } from "@/lib/dal";
import { db } from "@/lib/db/client";
import { consumeRateLimit } from "@/lib/security/rate-limit";
import { RECEIPT_MAX_PDF_BYTES, RECEIPT_MAX_PDF_PAGES } from "@/lib/receipt/lines";
import { LABEL_IMAGE_TYPES, type LabelImage, type LabelImageType, LabelReadError, type LabelUsage } from "./label";
import { type PdfProblem, pdfProblem } from "./pdf";
import { aiEnabled, checkAiQuota, recordAiUsage } from "./quota";

export const NO_STORE = { "Cache-Control": "private, no-store" };
export const MAX_IMAGE_BYTES = 2_500_000;

const PDF_ERRORS: Record<PdfProblem, string> = {
  not_pdf: "Bu dosya bir PDF değil. Faturanın PDF halini seçin.",
  encrypted: "Bu PDF şifreli, açılamıyor. Şifresiz halini indirin ya da faturanın fotoğrafını çekin.",
  too_many_pages: `Bu PDF çok uzun: en fazla ${RECEIPT_MAX_PDF_PAGES} sayfa okunabilir.`,
};

export function fail(status: number, code: string, error: string, headers: Record<string, string> = {}) {
  return Response.json({ error, code }, { status, headers: { ...NO_STORE, ...headers } });
}

export async function resolveMember(userId: string, requested: string | null) {
  const rows = await getMemberships(userId);
  if (requested) {
    if (!z.uuid().safeParse(requested).success) return null;
    return rows.find((r) => r.household.id === requested) ?? null;
  }
  if (rows.length === 0) return null;
  const preferred = (await cookies()).get(HOUSEHOLD_COOKIE)?.value;
  return rows.find((r) => r.household.id === preferred) ?? rows[0];
}

export interface AiRequest {
  userId: string;
  householdId: string;
  timezone: string;
  images: LabelImage[];
  /** PDF fatura (base64); yalnızca `pdf: true` ile açılan uçta gelir ve o zaman `images` boştur */
  pdf: string | null;
  remaining: number;
  /** Kullanımı ai_usage'a yazar (hata yutulur: kayıt yazılamazsa okuma sonucu yine döner) */
  record: (u: LabelUsage, ok: boolean) => Promise<void>;
}

/** İsteği doğrular; geçmezse hazır hata yanıtını döndürür. */
export async function openAiRequest(
  request: NextRequest,
  opts: { kind: "label" | "receipt"; maxImages: number; tag: string; pdf?: boolean },
): Promise<AiRequest | Response> {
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
  const pdfs = opts.pdf ? form.getAll("pdf").filter((f): f is File => f instanceof File) : [];
  if (pdfs.length > 1 || (pdfs.length === 1 && files.length > 0)) {
    return fail(400, "invalid_request", "Tek seferde bir PDF ya da fotoğraflar gönderin.");
  }
  if (pdfs.some((f) => f.size > RECEIPT_MAX_PDF_BYTES)) return fail(413, "too_large", "PDF çok büyük: en fazla 4 MB olabilir.");
  if (pdfs.length === 0 && (files.length === 0 || files.length > opts.maxImages)) {
    return fail(400, "invalid_request", `1 ile ${opts.maxImages} arasında fotoğraf gönderin.`);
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

  let pdf: string | null = null;
  if (pdfs.length) {
    const bytes = Buffer.from(await pdfs[0].arrayBuffer());
    const problem = pdfProblem(bytes);
    if (problem) return fail(422, problem, PDF_ERRORS[problem]);
    pdf = bytes.toString("base64");
  }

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
  return {
    userId: user.id,
    householdId,
    timezone: member.household.timezone,
    images,
    pdf,
    remaining: quota.remaining,
    record: (u, ok) =>
      recordAiUsage(db, { householdId, userId: user.id, kind: opts.kind, ...u, ok }).catch((err) => console.error(`[${opts.tag}] kullanım kaydı`, err)),
  };
}

/** Okuma hatasını kaydeder ve kullanıcıya gösterilecek yanıta çevirir. */
export async function aiFailure(err: unknown, req: AiRequest, model: string, opts: { tag: string; unreadable: string }): Promise<Response> {
  if (err instanceof LabelReadError) {
    await req.record(err.usage, false);
    return fail(502, "unreadable", opts.unreadable);
  }
  // Başarısız çağrı da sayılır (döngüyle maliyet oluşmasın); belirteç bilinmiyorsa 0.
  await req.record({ model, inputTokens: 0, outputTokens: 0 }, false);
  if (err instanceof Anthropic.RateLimitError || err instanceof Anthropic.InternalServerError || err instanceof Anthropic.APIConnectionError) {
    console.error(`[${opts.tag}] servis`, err.message);
    return fail(503, "busy", "Okuma servisi şu an meşgul. Biraz sonra tekrar deneyin.");
  }
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
    console.error(`[${opts.tag}] API anahtarı geçersiz ya da yetkisiz`);
    return fail(503, "disabled", "Fotoğraftan okuma şu an kullanılamıyor.");
  }
  console.error(`[${opts.tag}]`, err);
  if (req.pdf) return fail(502, "failed", "PDF okunamadı. Faturanın fotoğrafını çekebilir ya da ürünleri elle ekleyebilirsiniz.");
  return fail(502, "failed", "Fotoğraf okunamadı. Bilgileri elle girebilirsiniz.");
}
