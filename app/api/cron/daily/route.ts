import { cronAuthorized } from "@/lib/cron-auth";
import { db } from "@/lib/db/client";
import { runDaily } from "@/lib/services/cron";

/**
 * Günlük iş. Vercel Cron GET ile `Authorization: Bearer ${CRON_SECRET}` gönderir; GitHub Actions ya da
 * başka bir zamanlayıcı POST kullanabilir (SPEC §12). Yanıt: çalıştırma özeti (sayılar ve süreler, ms).
 */

/** İş 240 sn'den sonra yeni haneye başlamaz (lib/services/cron.ts); temizlik dahil 300 sn'yi aşmaz. */
export const maxDuration = 300;

async function handle(req: Request) {
  // Yanıt, CRON_SECRET'ın tanımlı olup olmadığını belli etmez.
  if (!cronAuthorized(req)) return Response.json({ error: "Yetkisiz." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  const summary = await runDaily(db, new Date());
  const partial = summary.errors.length > 0 || summary.deferred > 0;
  return Response.json(summary, { status: partial ? 207 : 200, headers: { "Cache-Control": "no-store" } });
}

export const GET = handle;
export const POST = handle;
