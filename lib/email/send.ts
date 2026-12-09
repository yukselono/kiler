/**
 * E-posta gönderimi. RESEND_API_KEY varsa Resend ile gönderir; yoksa (yerel geliştirme)
 * konsola yazar ve email_log tablosuna kaydeder — /dev/posta sayfasından görülebilir.
 *
 * - Engellenen adreslere (email_suppression: geri dönme/şikâyet) gönderilmez; kayda `suppressed` yazılır.
 * - Üretim dağıtımında anahtar yoksa geliştirici posta kutusuna düşülmez: gönderim başarısız sayılır.
 * - EMAIL_REPLY_TO tanımlıysa tüm e-postalara Reply-To eklenir.
 */
import type { ReactElement } from "react";
import { render, toPlainText } from "react-email";
import { Resend } from "resend";
import { db as defaultDb, type Db } from "@/lib/db/client";
import { emailLog } from "@/lib/db/schema";
import { env, isDevMailbox, isProductionDeployment } from "@/lib/env";
import { safeErrorMessage } from "@/lib/observability";
import { findSuppression, isSuppressedFor } from "./suppression";

export interface SendEmailInput {
  to: string;
  subject: string;
  /**
   * email_log'a yazılacak konu (verilmezse `subject`). Konu gizli bir değer içeriyorsa (ör. giriş kodu)
   * kodsuz hâlini verin: gerçek gönderimde kayda yalnızca bu yazılır. Geliştirici posta kutusunda
   * (/dev/posta) konu ve içerik olduğu gibi saklanır.
   */
  logSubject?: string;
  react: ReactElement;
  /** e-posta türü: otp, alert, digest, invite… */
  kind: string;
  headers?: Record<string, string>;
  /** Resend Idempotency-Key: aynı anahtarla ikinci istek yeni e-posta göndermez (24 saat). */
  idempotencyKey?: string;
  db?: Db;
}

export interface SendEmailResult {
  ok: boolean;
  id?: string;
  error?: string;
  /** Adres engelli olduğu için gönderilmedi (yeniden denemek anlamsız) */
  suppressed?: boolean;
}

let resendClient: Resend | null = null;
function resend() {
  if (!resendClient) resendClient = new Resend(env.resendApiKey);
  return resendClient;
}

/** Resend'in istek sınırı (varsayılan saniyede 2): bu süreçteki gönderimler arasında en az bu kadar beklenir. */
const MIN_SEND_INTERVAL_MS = 550;
let nextSendAt = 0;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitForSendSlot() {
  const now = Date.now();
  const at = Math.max(now, nextSendAt);
  nextSendAt = at + MIN_SEND_INTERVAL_MS;
  if (at > now) await sleep(at - now);
}

type ResendSendResult = Awaited<ReturnType<Resend["emails"]["send"]>>;

async function sendViaResend(payload: Parameters<Resend["emails"]["send"]>[0], idempotencyKey?: string): Promise<ResendSendResult> {
  const options = idempotencyKey ? { idempotencyKey } : undefined;
  await waitForSendSlot();
  const first = await resend().emails.send(payload, options);
  if (first.error?.name !== "rate_limit_exceeded") return first;
  // Sınıra takıldı: bir kez, kısa bir beklemeden sonra yeniden dene (aynı Idempotency-Key ile güvenli).
  await sleep(1_000);
  await waitForSendSlot();
  return resend().emails.send(payload, options);
}

export async function sendEmail(input: SendEmailInput): Promise<SendEmailResult> {
  const db = input.db ?? defaultDb;
  const loggedSubject = input.logSubject ?? input.subject;

  // Engel listesi okunamazsa gönderim engellenmez (giriş kodları teslim edilebilsin).
  const suppression = await findSuppression(db, input.to).catch((err: unknown) => {
    console.error("[e-posta] engel listesi okunamadı:", safeErrorMessage(err));
    return null;
  });
  if (isSuppressedFor(suppression, input.kind)) {
    await db
      .insert(emailLog)
      .values({ to: input.to, subject: loggedSubject, kind: input.kind, status: "suppressed", error: suppression?.reason ?? null })
      .catch(() => {});
    return { ok: false, suppressed: true, error: "suppressed" };
  }

  if (!env.resendApiKey && isProductionDeployment()) {
    const message = "RESEND_API_KEY tanımlı değil";
    console.error(`[e-posta] gönderilmedi: ${message} (tür: ${input.kind})`);
    await db
      .insert(emailLog)
      .values({ to: input.to, subject: loggedSubject, kind: input.kind, status: "failed", error: message })
      .catch(() => {});
    return { ok: false, error: message };
  }

  const html = await render(input.react);
  const text = toPlainText(html);

  if (isDevMailbox()) {
    console.log(
      `\n[e-posta] (geliştirme — gönderilmedi) → ${input.to}\n  Konu: ${input.subject}\n  ${text
        .split("\n")
        .filter(Boolean)
        .slice(0, 6)
        .join("\n  ")}\n  Tamamı: ${env.appUrl}/dev/posta\n`,
    );
    const [row] = await db
      .insert(emailLog)
      .values({ to: input.to, subject: input.subject, kind: input.kind, html, text, status: "dev" })
      .returning({ id: emailLog.id });
    return { ok: true, id: row?.id };
  }

  try {
    const replyTo = env.emailReplyTo;
    const { data, error } = await sendViaResend(
      {
        from: env.emailFrom,
        to: input.to,
        subject: input.subject,
        html,
        text,
        headers: input.headers,
        ...(replyTo ? { replyTo } : {}),
      },
      input.idempotencyKey,
    );
    if (error) throw new Error(error.message);
    // Gönderildi: kayıt yazılamasa bile sonuç başarılıdır (aksi halde çağıran yeniden gönderebilirdi).
    await db
      .insert(emailLog)
      .values({ to: input.to, subject: loggedSubject, kind: input.kind, status: "sent", providerId: data?.id ?? null })
      .catch((err: unknown) => console.error("[e-posta] gönderim kaydı yazılamadı:", safeErrorMessage(err)));
    return { ok: true, id: data?.id };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[e-posta] gönderilemedi (tür: ${input.kind}):`, safeErrorMessage(err));
    await db
      .insert(emailLog)
      .values({ to: input.to, subject: loggedSubject, kind: input.kind, status: "failed", error: message })
      .catch(() => {});
    return { ok: false, error: message };
  }
}
