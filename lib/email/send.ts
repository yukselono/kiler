/**
 * E-posta gönderimi. RESEND_API_KEY varsa Resend ile gönderir; yoksa (yerel geliştirme)
 * konsola yazar ve email_log tablosuna kaydeder — /dev/posta sayfasından görülebilir.
 */
import type { ReactElement } from "react";
import { render, toPlainText } from "react-email";
import { Resend } from "resend";
import { db as defaultDb, type Db } from "@/lib/db/client";
import { emailLog } from "@/lib/db/schema";
import { env, isDevMailbox } from "@/lib/env";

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
  db?: Db;
}

export interface SendEmailResult {
  ok: boolean;
  id?: string;
  error?: string;
}

let resendClient: Resend | null = null;
function resend() {
  if (!resendClient) resendClient = new Resend(env.resendApiKey);
  return resendClient;
}

export async function sendEmail(input: SendEmailInput): Promise<SendEmailResult> {
  const html = await render(input.react);
  const text = toPlainText(html);
  const db = input.db ?? defaultDb;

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

  const loggedSubject = input.logSubject ?? input.subject;
  try {
    const { data, error } = await resend().emails.send({
      from: env.emailFrom,
      to: input.to,
      subject: input.subject,
      html,
      text,
      headers: input.headers,
    });
    if (error) throw new Error(error.message);
    await db
      .insert(emailLog)
      .values({ to: input.to, subject: loggedSubject, kind: input.kind, status: "sent", providerId: data?.id ?? null });
    return { ok: true, id: data?.id };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[e-posta] gönderilemedi:", message);
    await db
      .insert(emailLog)
      .values({ to: input.to, subject: loggedSubject, kind: input.kind, status: "failed", error: message })
      .catch(() => {});
    return { ok: false, error: message };
  }
}
