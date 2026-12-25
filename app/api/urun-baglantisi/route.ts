/**
 * POST /api/urun-baglantisi?hane= — yapıştırılan ürün sayfasından ad, paket ve kalori (Claude Sonnet 5.5; lib/ai/link.ts).
 *
 * İstek: { url, haric? } (`haric`: eşleşmede önerilmeyecek kalem). Yanıt: { product }. Sayfayı Anthropic açar; sunucumuz
 * verilen adrese hiçbir zaman bağlanmaz. Hiçbir şey kaydedilmez: sonuç formu doldurur. Fotoğraf okumayla aynı günlük
 * hakkı ve dakika sınırını paylaşır.
 */
import Anthropic from "@anthropic-ai/sdk";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { LabelReadError } from "@/lib/ai/label";
import { LINK_MODEL, readProductLink } from "@/lib/ai/link";
import { aiEnabled, checkAiQuota, recordAiUsage } from "@/lib/ai/quota";
import { fail, NO_STORE, resolveMember } from "@/lib/ai/route";
import { canWrite, getCurrentUser } from "@/lib/dal";
import { db } from "@/lib/db/client";
import { productUrlFrom } from "@/lib/product-link";
import { consumeRateLimit } from "@/lib/security/rate-limit";
import { stockOptions } from "@/lib/services/catalog-options";

export const maxDuration = 300;

const bodySchema = z.object({ url: z.string().max(2000), haric: z.uuid().nullish() });

export async function POST(request: NextRequest) {
  if (request.headers.get("sec-fetch-site") === "cross-site") return fail(403, "forbidden_origin", "Bu istek kabul edilmedi.");
  if (!aiEnabled()) return fail(503, "disabled", "Bağlantıdan okuma şu an kapalı.");
  const user = await getCurrentUser();
  if (!user) return fail(401, "unauthenticated", "Oturum açmanız gerekiyor.");
  const body = bodySchema.safeParse(await request.json().catch(() => null));
  const url = body.success ? productUrlFrom(body.data.url) : null;
  if (!body.success || !url) return fail(400, "invalid_url", "Bu bir ürün sayfası bağlantısı değil. Marketin sitesinden ürünün bağlantısını kopyalayın.");
  const member = await resolveMember(user.id, request.nextUrl.searchParams.get("hane"));
  if (!member) return fail(403, "not_member", "Bu haneye üye değilsiniz.");
  if (!canWrite(member.membership.role)) return fail(403, "viewer", "İzleyiciler ürün ekleyemez.");
  const householdId = member.household.id;

  const burst = await consumeRateLimit(db, `ai-label:m:${user.id}`, { windowMs: 60_000, max: 6 });
  if (!burst.allowed) return fail(429, "rate_limited", "Biraz yavaş: bir dakika sonra tekrar deneyin.", { "Retry-After": "60" });
  if (!(await checkAiQuota(db, householdId)).ok) return fail(429, "quota", "Bugünkü yapay zekâ hakkı doldu. Bilgileri elle yazabilirsiniz.");

  const catalog = (await stockOptions(db, householdId)).filter((c) => c.id !== body.data.haric).map((c) => ({ id: c.id, slug: c.slug, name: c.name, category: c.category }));
  const record = (u: { model: string; inputTokens: number; outputTokens: number }, ok: boolean) =>
    recordAiUsage(db, { householdId, userId: user.id, kind: "link", ...u, ok }).catch((err) => console.error("[urun-baglantisi] kullanım kaydı", err));
  try {
    const { product, usage } = await readProductLink({ url, catalog });
    await record(usage, true);
    if (!product) return fail(422, "not_found", "Bu sayfadan ürün okunamadı. Aynı ürünün başka bir marketteki bağlantısını deneyin ya da bilgileri elle yazın.");
    return Response.json({ product }, { headers: NO_STORE });
  } catch (err) {
    await record(err instanceof LabelReadError ? err.usage : { model: LINK_MODEL, inputTokens: 0, outputTokens: 0 }, false);
    // Adres günlüğe yazılmaz; 400 yanıtı aracın Console'da kapalı olduğunu söyleyebilir
    console.error("[urun-baglantisi]", err instanceof Anthropic.APIError ? `${err.status} ${err.type ?? ""}` : err instanceof Error ? err.name : "hata");
    return fail(502, "failed", "Sayfa şu an okunamadı. Biraz sonra yeniden deneyin ya da bilgileri elle yazın.");
  }
}
