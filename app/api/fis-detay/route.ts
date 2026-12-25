/**
 * POST /api/fis-detay?hane= — fişteki ürünlerin marketin sitesindeki tam karşılığı (Claude Sonnet 5.5 + web araması; lib/ai/lookup.ts).
 *
 * İstek: { market, store, lines: LookupQuestion[] } (en çok 24 farklı ürün). Yanıt: { results, failed }, sırası istekle aynı.
 * Günlük yapay zekâ hakkından bir okuma düşer; arama pahalı olduğu için ayrıca hane başına günde en çok 10.
 * Hiçbir şey stoğa yazılmaz: sonuç gözden geçirme ekranında onaylanır.
 */
import Anthropic from "@anthropic-ai/sdk";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { LabelReadError } from "@/lib/ai/label";
import { LOOKUP_MODEL, lookupProducts } from "@/lib/ai/lookup";
import { aiEnabled, checkAiQuota, recordAiUsage } from "@/lib/ai/quota";
import { fail, NO_STORE, resolveMember } from "@/lib/ai/route";
import { canWrite, getCurrentUser } from "@/lib/dal";
import { db } from "@/lib/db/client";
import { LOOKUP_MAX_LINES, MARKET_IDS } from "@/lib/receipt/lookup";
import { consumeRateLimit } from "@/lib/security/rate-limit";

export const maxDuration = 300;

const bodySchema = z.object({
  market: z.enum(MARKET_IDS),
  store: z.string().max(80).nullable(),
  lines: z
    .array(
      z.object({
        text: z.string().min(1).max(120),
        name: z.string().max(120).nullable(),
        brand: z.string().max(80).nullable(),
        unitPrice: z.number().min(0).max(1_000_000).nullable(),
        size: z.string().max(30).nullable(),
      }),
    )
    .min(1)
    .max(LOOKUP_MAX_LINES),
});

export async function POST(request: NextRequest) {
  if (request.headers.get("sec-fetch-site") === "cross-site") return fail(403, "forbidden_origin", "Bu istek kabul edilmedi.");
  if (!aiEnabled()) return fail(503, "disabled", "Ürün araması şu an kapalı.");
  const user = await getCurrentUser();
  if (!user) return fail(401, "unauthenticated", "Oturum açmanız gerekiyor.");
  const body = bodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return fail(400, "invalid_request", "Fiş satırları okunamadı.");
  const member = await resolveMember(user.id, request.nextUrl.searchParams.get("hane"));
  if (!member) return fail(403, "not_member", "Bu haneye üye değilsiniz.");
  if (!canWrite(member.membership.role)) return fail(403, "viewer", "İzleyiciler ürün ekleyemez.");
  const householdId = member.household.id;

  if (!(await checkAiQuota(db, householdId)).ok) return fail(429, "quota", "Bugünkü yapay zekâ hakkı doldu. Ürünleri bu haliyle ekleyebilirsiniz.");
  const daily = await consumeRateLimit(db, `ai-lookup:h:${householdId}`, { windowMs: 86_400_000, max: 10 });
  if (!daily.allowed) return fail(429, "rate_limited", "Bugünkü ürün arama hakkı doldu. Ürünleri bu haliyle ekleyebilirsiniz.");

  const record = (u: { model: string; inputTokens: number; outputTokens: number }, ok: boolean) =>
    recordAiUsage(db, { householdId, userId: user.id, kind: "lookup", ...u, ok }).catch((err) => console.error("[fis-detay] kullanım kaydı", err));
  try {
    const { results, failed, usage } = await lookupProducts({ questions: body.data.lines, market: body.data.market, store: body.data.store });
    await record(usage, true);
    return Response.json({ results, failed }, { headers: NO_STORE });
  } catch (err) {
    await record(err instanceof LabelReadError ? err.usage : { model: LOOKUP_MODEL, inputTokens: 0, outputTokens: 0 }, false);
    // Ürün adları günlüğe yazılmaz; 400 yanıtı ayarın kapalı olduğunu (web araması) söyleyebilir
    console.error("[fis-detay]", err instanceof Anthropic.APIError ? `${err.status} ${err.message.slice(0, 300)}` : err instanceof Error ? err.name : "hata");
    return fail(502, "failed", "Ürünler internette aranamadı. Biraz sonra yeniden deneyin ya da bu haliyle ekleyin.");
  }
}
