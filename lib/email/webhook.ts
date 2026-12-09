/**
 * Resend webhook'u (Svix imzalı). İmza: base64(HMAC-SHA256(anahtar, `${svix-id}.${svix-timestamp}.${gövde}`)),
 * anahtar = `whsec_` sonrasındaki base64 değer. `svix-signature` başlığı boşlukla ayrılmış `v1,<imza>` listesidir.
 * Zaman damgası ±5 dakika içinde olmalı (yeniden oynatma koruması).
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { emailLog } from "@/lib/db/schema";
import { type SuppressionReason, suppressEmail } from "./suppression";

export const WEBHOOK_TOLERANCE_SEC = 5 * 60;

export interface SvixHeaders {
  id: string | null;
  timestamp: string | null;
  signature: string | null;
}

export function svixKey(secret: string): Buffer | null {
  const raw = secret.startsWith("whsec_") ? secret.slice("whsec_".length) : secret;
  if (!raw || !/^[A-Za-z0-9+/=]+$/.test(raw)) return null;
  const key = Buffer.from(raw, "base64");
  return key.length ? key : null;
}

export function signSvix(secret: string, id: string, timestamp: string, body: string): string {
  const key = svixKey(secret);
  if (!key) throw new Error("Geçersiz webhook anahtarı");
  return createHmac("sha256", key).update(`${id}.${timestamp}.${body}`).digest("base64");
}

/** İmza geçerli mi? Eksik başlık, bozuk anahtar, süresi geçmiş/ileri zaman damgası → false. */
export function verifySvixSignature(
  secret: string,
  headers: SvixHeaders,
  body: string,
  nowMs: number = Date.now(),
  toleranceSec: number = WEBHOOK_TOLERANCE_SEC,
): boolean {
  const { id, timestamp, signature } = headers;
  if (!secret || !id || !timestamp || !signature) return false;
  if (!/^\d{1,12}$/.test(timestamp)) return false;
  if (Math.abs(nowMs / 1000 - Number(timestamp)) > toleranceSec) return false;
  const key = svixKey(secret);
  if (!key) return false;
  const expected = Buffer.from(createHmac("sha256", key).update(`${id}.${timestamp}.${body}`).digest("base64"));
  for (const part of signature.split(" ")) {
    const [version, sig] = part.split(",", 2);
    if (version !== "v1" || !sig) continue;
    const got = Buffer.from(sig);
    if (got.length === expected.length && timingSafeEqual(got, expected)) return true;
  }
  return false;
}

/* ------------------------------------------------------------------ */
/* Olaylar                                                             */
/* ------------------------------------------------------------------ */

interface ResendEmailEvent {
  type?: unknown;
  data?: {
    email_id?: unknown;
    to?: unknown;
    bounce?: { type?: unknown; subType?: unknown };
    suppressed?: { type?: unknown };
  };
}

export type WebhookOutcome =
  | { handled: false; type: string }
  | { handled: true; type: string; suppressed: number; status: "bounced" | "complained" | null };

function recipients(to: unknown): string[] {
  if (typeof to === "string") return [to];
  return Array.isArray(to) ? to.filter((x): x is string => typeof x === "string") : [];
}

/** Kalıcı geri dönme mi? Resend `email.bounced` = kalıcı ret; açıkça geçici/belirsiz olanlar engellenmez. */
export function isHardBounce(bounce: { type?: unknown } | undefined): boolean {
  const type = typeof bounce?.type === "string" ? bounce.type : "";
  return !/transient|soft|undetermined/i.test(type);
}

/**
 * Doğrulanmış olayı işler: `email.bounced` (kalıcı) ve `email.complained` adresi engeller ve email_log'daki durumu
 * günceller; `email.suppressed` (Resend'in kendi listesi) da adresi engeller. Diğer olaylar yok sayılır.
 */
export async function handleResendEvent(db: Db, event: ResendEmailEvent): Promise<WebhookOutcome> {
  const type = typeof event.type === "string" ? event.type : "unknown";
  const data = event.data ?? {};
  const providerId = typeof data.email_id === "string" ? data.email_id : null;

  let reason: SuppressionReason | null = null;
  let status: "bounced" | "complained" | null = null;
  let detail: string | null = null;
  if (type === "email.bounced") {
    if (!isHardBounce(data.bounce)) return { handled: true, type, suppressed: 0, status: null };
    reason = "bounce";
    status = "bounced";
    detail = [data.bounce?.type, data.bounce?.subType].filter((x) => typeof x === "string").join("/") || null;
  } else if (type === "email.complained") {
    reason = "complaint";
    status = "complained";
  } else if (type === "email.suppressed") {
    const t = typeof data.suppressed?.type === "string" ? data.suppressed.type : "";
    reason = /complain/i.test(t) ? "complaint" : "bounce";
    detail = t || null;
  } else {
    return { handled: false, type };
  }

  const to = recipients(data.to);
  for (const address of to) await suppressEmail(db, address, reason, { detail: detail?.slice(0, 120) ?? null, providerId });
  if (status && providerId) {
    await db.update(emailLog).set({ status }).where(eq(emailLog.providerId, providerId));
  }
  return { handled: true, type, suppressed: to.length, status };
}
