/**
 * POST /api/sync — çevrimdışı kuyruğun senkronu (SPEC §10.3, §12).
 *
 * İstek:  { householdId?, since: string | null, mutations: SyncMutation[], pull?: boolean }
 * Yanıt:  { householdId, applied, conflicts, rejected, changes, serverTime }
 * Hatalar JSON döner: 400 geçersiz istek · 401 oturum yok · 403 üye değil / izleyici değişiklik
 * gönderdi / başka siteden istek · 415 JSON değil · 503 geçici veritabanı hatası.
 * Protokol: lib/sync/protocol.ts · uygulama: lib/sync/server.ts
 */
import { cookies } from "next/headers";
import type { NextRequest } from "next/server";
import { getCurrentUser, getMembershipFor, getMemberships, HOUSEHOLD_COOKIE } from "@/lib/dal";
import { db } from "@/lib/db/client";
import { isTransientDbError } from "@/lib/sync/errors";
import { type SyncErrorBody, type SyncErrorCode, syncRequestSchema } from "@/lib/sync/protocol";
import { handleSync, type SyncRole } from "@/lib/sync/server";

const NO_STORE = { "Cache-Control": "private, no-store" };

function fail(status: number, code: SyncErrorCode, error: string, extra: Partial<SyncErrorBody> = {}) {
  return Response.json({ error, code, ...extra } satisfies SyncErrorBody, { status, headers: NO_STORE });
}

async function resolveMember(userId: string, householdId: string | undefined): Promise<{ householdId: string; role: SyncRole } | null> {
  if (householdId) {
    // Kuyruk hangi haneye aitse o hane: çerez başka sekmede değişmiş olsa bile kayıtlar yanlış haneye yazılmaz.
    const row = await getMembershipFor(userId, householdId);
    return row ? { householdId: row.householdId, role: row.role } : null;
  }
  const rows = await getMemberships(userId);
  if (rows.length === 0) return null;
  const preferred = (await cookies()).get(HOUSEHOLD_COOKIE)?.value;
  const row = rows.find((r) => r.household.id === preferred) ?? rows[0];
  return { householdId: row.household.id, role: row.membership.role };
}

export async function POST(request: NextRequest) {
  // Başka siteden gelen (CSRF) istekleri reddet; oturum çerezi SameSite=Lax olsa da ikinci savunma hattı.
  if (request.headers.get("sec-fetch-site") === "cross-site") {
    return fail(403, "forbidden_origin", "Bu istek kabul edilmedi.");
  }
  if (!(request.headers.get("content-type") ?? "").toLowerCase().includes("application/json")) {
    return fail(415, "unsupported_media_type", "İstek gövdesi JSON olmalı.");
  }

  const user = await getCurrentUser();
  if (!user) return fail(401, "unauthenticated", "Oturum açmanız gerekiyor.");

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return fail(400, "invalid_request", "Geçersiz JSON.");
  }
  const parsed = syncRequestSchema.safeParse(raw);
  if (!parsed.success) {
    return fail(400, "invalid_request", "Geçersiz senkron isteği.", {
      issues: parsed.error.issues.slice(0, 10).map((i) => ({ path: i.path.join("."), message: i.message })),
    });
  }

  try {
    const member = await resolveMember(user.id, parsed.data.householdId);
    if (!member) return fail(403, "not_member", "Bu haneye üye değilsiniz.");
    const result = await handleSync(db, { userId: user.id, householdId: member.householdId, role: member.role }, parsed.data);
    return Response.json(result.body, { status: result.status, headers: NO_STORE });
  } catch (err) {
    console.error("[sync]", err);
    return isTransientDbError(err)
      ? fail(503, "unavailable", "Sunucu şu anda yanıt veremiyor; değişiklikler cihazda bekliyor.")
      : fail(500, "server_error", "Senkron sırasında beklenmeyen bir hata oluştu.");
  }
}
