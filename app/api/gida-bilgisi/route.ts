/**
 * POST /api/gida-bilgisi — stoktaki gıdaların paket ağırlığı ve kalorisi (Claude Sonnet 5.6; lib/ai/food.ts).
 *
 * Pano, bilgisi eksik ürün varsa açılışta arka planda çağırır; sayfa beklemez. Yanıt: { added, remaining }.
 * Fotoğraf okumayla aynı günlük kotayı paylaşır; ayrıca hane başına günde en çok 10 istek
 * (sürekli başarısız olan sorgu fotoğraf okuma hakkını bitirmesin).
 */
import type { NextRequest } from "next/server";
import { aiEnabled, checkAiQuota } from "@/lib/ai/quota";
import { fail, NO_STORE, resolveMember } from "@/lib/ai/route";
import { canWrite, getCurrentUser } from "@/lib/dal";
import { db } from "@/lib/db/client";
import { consumeRateLimit } from "@/lib/security/rate-limit";
import { evaluateHousehold } from "@/lib/services/alerts";
import { fetchFoodFacts, missingFoodFacts } from "@/lib/services/food-facts";

export const maxDuration = 120;

export async function POST(request: NextRequest) {
  if (request.headers.get("sec-fetch-site") === "cross-site") return fail(403, "forbidden_origin", "Bu istek kabul edilmedi.");
  if (!aiEnabled()) return fail(503, "disabled", "Yapay zekâ şu an kapalı.");
  const user = await getCurrentUser();
  if (!user) return fail(401, "unauthenticated", "Oturum açmanız gerekiyor.");
  const member = await resolveMember(user.id, request.nextUrl.searchParams.get("hane"));
  if (!member) return fail(403, "not_member", "Bu haneye üye değilsiniz.");
  if (!canWrite(member.membership.role)) return fail(403, "viewer", "Yetkiniz yok.");
  const householdId = member.household.id;
  if (!(await missingFoodFacts(db, householdId)).length) return Response.json({ added: 0, remaining: 0 }, { headers: NO_STORE });

  const burst = await consumeRateLimit(db, `ai-food:h:${householdId}`, { windowMs: 86_400_000, max: 10 });
  if (!burst.allowed) return fail(429, "rate_limited", "Biraz sonra tekrar denenecek.");
  if (!(await checkAiQuota(db, householdId)).ok) return fail(429, "quota", "Bugünkü yapay zekâ hakkı doldu.");
  try {
    const result = await fetchFoodFacts(db, householdId, user.id);
    // Eksikler değişen kaloriye göre hemen yenilenir; olmazsa günlük iş yeniler
    if (result.added && !result.remaining) await evaluateHousehold(db, householdId).catch(() => console.error("[gida-bilgisi] uyarılar yenilenemedi"));
    return Response.json(result, { headers: NO_STORE });
  } catch (err) {
    // Ürün adları günlüğe yazılmaz
    console.error("[gida-bilgisi]", err instanceof Error ? err.name : "hata");
    return fail(502, "failed", "Gıda bilgisi alınamadı.");
  }
}
