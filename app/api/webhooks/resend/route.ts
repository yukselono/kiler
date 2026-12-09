/**
 * POST /api/webhooks/resend — Resend olayları (Svix imzalı). Kalıcı geri dönme ve şikâyette adres engellenir
 * (lib/email/webhook.ts). İmza hatalı ya da RESEND_WEBHOOK_SECRET tanımsızsa 401; bilinmeyen olay türleri 200.
 * Yanıtlar ayrıntı sızdırmaz; günlüğe kişisel veri (adres) yazılmaz.
 */
import { db } from "@/lib/db/client";
import { env } from "@/lib/env";
import { handleResendEvent, verifySvixSignature } from "@/lib/email/webhook";

const NO_STORE = { "Cache-Control": "no-store" };
/** Resend olayları küçüktür; daha büyük gövde okunmaz. */
const MAX_BODY = 256 * 1024;

export async function POST(req: Request) {
  const length = Number(req.headers.get("content-length") ?? 0);
  if (length > MAX_BODY) return Response.json({ error: "Çok büyük." }, { status: 413, headers: NO_STORE });
  const body = await req.text();
  if (body.length > MAX_BODY) return Response.json({ error: "Çok büyük." }, { status: 413, headers: NO_STORE });

  const valid = verifySvixSignature(env.resendWebhookSecret, {
    id: req.headers.get("svix-id"),
    timestamp: req.headers.get("svix-timestamp"),
    signature: req.headers.get("svix-signature"),
  }, body);
  if (!valid) return Response.json({ error: "Yetkisiz." }, { status: 401, headers: NO_STORE });

  let event: unknown;
  try {
    event = JSON.parse(body);
  } catch {
    return Response.json({ error: "Geçersiz gövde." }, { status: 400, headers: NO_STORE });
  }
  if (!event || typeof event !== "object") return Response.json({ error: "Geçersiz gövde." }, { status: 400, headers: NO_STORE });

  try {
    const outcome = await handleResendEvent(db, event as Parameters<typeof handleResendEvent>[1]);
    if (outcome.handled) {
      console.log(`[webhook] ${outcome.type} engellenen=${outcome.suppressed} durum=${outcome.status ?? "-"}`);
    }
    return Response.json({ ok: true, handled: outcome.handled }, { headers: NO_STORE });
  } catch (err) {
    console.error("[webhook] işlenemedi:", err instanceof Error ? err.name : "hata");
    // 500: Resend/Svix yeniden dener.
    return Response.json({ error: "İşlenemedi." }, { status: 500, headers: NO_STORE });
  }
}
