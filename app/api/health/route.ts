/**
 * GET /api/health — { ok, db: "up" | "down", ms }. Veritabanı 3 sn içinde yanıt vermezse 503.
 * Önbelleğe alınmaz; hata ayrıntısı döndürmez. Not: Neon uykudaysa her istek veritabanını uyandırır; izleme
 * aracını sık aralıkla (ör. dakikada bir) çağırmayın.
 */
import { connection } from "next/server";
import { db } from "@/lib/db/client";
import { checkHealth } from "@/lib/services/health";

export async function GET() {
  await connection();
  const result = await checkHealth(() => db);
  return Response.json(result, {
    status: result.ok ? 200 : 503,
    headers: { "Cache-Control": "no-store" },
  });
}
