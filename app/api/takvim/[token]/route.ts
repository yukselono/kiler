import { connection } from "next/server";
import { db } from "@/lib/db/client";
import { env } from "@/lib/env";
import { buildCalendarFeed, resolveFeedToken } from "@/lib/services/calendar";

/**
 * Kişisel takvim beslemesi (ICS): `GET /api/takvim/{belirteç}` ya da `…/{belirteç}.ics`. Oturum gerekmez
 * (takvim uygulamaları çerez göndermez); yetki gizli belirteçtir. Belirteç yalnızca SHA-256 özetiyle saklanır,
 * Ayarlar → Takvim'den yenilenebilir ya da silinebilir. Bilinmeyen belirteçte 404 (var olup olmadığı sızmaz).
 */
const HEADERS = {
  "cache-control": "private, no-store",
  "x-robots-tag": "noindex, nofollow",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
};

export async function GET(_req: Request, ctx: RouteContext<"/api/takvim/[token]">) {
  await connection();
  const { token: raw } = await ctx.params;
  const token = raw.replace(/\.ics$/i, "");
  const userId = await resolveFeedToken(db, token);
  if (!userId) {
    return new Response("Takvim bağlantısı bulunamadı ya da yenilenmiş.", {
      status: 404,
      headers: { ...HEADERS, "content-type": "text/plain; charset=utf-8" },
    });
  }
  const body = await buildCalendarFeed(db, userId, env.appUrl);
  return new Response(body, {
    headers: {
      ...HEADERS,
      "content-type": "text/calendar; charset=utf-8",
      "content-disposition": 'inline; filename="kiler.ics"',
    },
  });
}
