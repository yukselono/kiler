/**
 * GET /api/barcode/[ean] — barkoddan ürün bilgisi (SPEC §12): önce hanenin ürünleri, sonra
 * önbellek, sonra Open Food Facts. Oturum gerekir. Yanıt: { source, product } (lib/barcode/types.ts).
 * İsteğe bağlı `?hane=<householdId>`: istemcinin çevrimdışı deposu hangi haneye aitse o hane aranır.
 * Kullanıcı başına istek sınırı (dakikada 60, günde 500): aşılırsa 429 `rate_limited`.
 * Kontrol hanesi tutmayan barkod Open Food Facts'e sorulmaz ve önbelleğe yazılmaz (lib/barcode/lookup.ts).
 */
import { cookies } from "next/headers";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { getCurrentUser, getMembershipFor, getMemberships, HOUSEHOLD_COOKIE } from "@/lib/dal";
import { db } from "@/lib/db/client";
import { normalizeEanInput } from "@/lib/barcode/ean";
import { lookupBarcode } from "@/lib/barcode/lookup";
import { consumeBarcodeLimit } from "@/lib/security/rate-limit";

const NO_STORE = { "Cache-Control": "private, no-store" };

function fail(status: number, code: string, error: string, headers: Record<string, string> = {}) {
  return Response.json({ error, code }, { status, headers: { ...NO_STORE, ...headers } });
}

async function resolveHousehold(userId: string, requested: string | null): Promise<string | null> {
  if (requested) {
    if (!z.uuid().safeParse(requested).success) return null;
    return (await getMembershipFor(userId, requested)) ? requested : null;
  }
  const rows = await getMemberships(userId);
  if (rows.length === 0) return null;
  const preferred = (await cookies()).get(HOUSEHOLD_COOKIE)?.value;
  return (rows.find((r) => r.household.id === preferred) ?? rows[0]).household.id;
}

export async function GET(request: NextRequest, ctx: RouteContext<"/api/barcode/[ean]">) {
  const user = await getCurrentUser();
  if (!user) return fail(401, "unauthenticated", "Oturum açmanız gerekiyor.");

  const { ean } = await ctx.params;
  const code = normalizeEanInput(ean);
  if (!code) return fail(400, "invalid_barcode", "Barkod 8–14 haneli bir sayı olmalı.");

  try {
    const limit = await consumeBarcodeLimit(db, user.id);
    if (!limit.allowed) {
      return fail(429, "rate_limited", "Çok fazla barkod araması yapıldı. Biraz sonra tekrar deneyin.", {
        "Retry-After": String(limit.retryAfterS),
      });
    }
    const householdId = await resolveHousehold(user.id, request.nextUrl.searchParams.get("hane"));
    if (!householdId) return fail(403, "not_member", "Bu haneye üye değilsiniz.");
    const result = await lookupBarcode(db, householdId, code);
    return Response.json(result, { headers: NO_STORE });
  } catch (err) {
    console.error("[barcode]", err);
    return fail(500, "server_error", "Barkod aranırken bir hata oluştu.");
  }
}
