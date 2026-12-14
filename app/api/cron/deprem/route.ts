import { cronAuthorized } from "@/lib/cron-auth";
import { db } from "@/lib/db/client";
import { syncQuakes } from "@/lib/services/quake";

/**
 * Deprem işi (SPEC §5.18): ~15 dakikada bir (vercel.json → schedules). AFAD'dan (olmazsa EMSC) son depremleri
 * çeker, yakındaki hanelere uyarı açar ve anlık bildirim gönderir. Yanıt: çalıştırma özeti.
 */
export const maxDuration = 60;

async function handle(req: Request) {
  if (!cronAuthorized(req)) return Response.json({ error: "Yetkisiz." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  const summary = await syncQuakes(db);
  return Response.json(summary, { status: summary.error ? 207 : 200, headers: { "Cache-Control": "no-store" } });
}

export const GET = handle;
export const POST = handle;
