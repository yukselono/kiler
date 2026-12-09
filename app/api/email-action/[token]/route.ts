import { connection } from "next/server";
import { db } from "@/lib/db/client";
import { env } from "@/lib/env";
import { EMAIL_ACTION_TEXT, previewEmailAction, runEmailAction } from "@/lib/services/email-actions";

/**
 * E-postadaki tek kullanımlık düğmeler (SPEC §7.4). GET yalnızca onay sayfası gösterir (bağlantı önizleyicileri ve
 * güvenlik tarayıcıları işlemi tetiklemesin); işlem POST ile yapılır. Kurallar: lib/services/email-actions.ts
 *
 * Tek tıkla abonelikten çıkış (RFC 8058): posta istemcisi `List-Unsubscribe` adresine
 * `List-Unsubscribe=One-Click` gövdesiyle POST eder; onay sayfası olmadan çıkış yapılır. Bu istek yalnızca
 * abonelikten çıkma bağlantılarında çalışır (başka bir düğmeyi tetikleyemez).
 */

function page(title: string, body: string, status = 200) {
  const html = `<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)} · Kiler</title>
<style>body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#f4effd;color:#221c3a;margin:0;padding:24px}main{max-width:480px;margin:10vh auto;background:#fff;border:1px solid #e5def5;border-radius:16px;padding:24px}h1{font-size:20px;margin:0 0 12px}p{line-height:1.5}button,a.btn{display:inline-block;background:#6b4fc4;color:#fff;border:0;border-radius:10px;padding:14px 18px;font-size:16px;font-weight:600;text-decoration:none;cursor:pointer;min-height:48px}a{color:#6b4fc4}.muted{color:#5c5874;font-size:14px}</style></head>
<body><main><div class="muted" style="font-weight:700;letter-spacing:1px;color:#6b4fc4">KİLER</div>${body}</main></body></html>`;
  return new Response(html, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-robots-tag": "noindex",
      "referrer-policy": "no-referrer",
    },
  });
}

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const openApp = () => `<p><a class="btn" href="${esc(env.appUrl)}/pano">Uygulamayı aç</a></p>`;

function refused(reason: string, status: 410 | 500 = 410) {
  const heading = status === 500 ? "İşlem yapılamadı" : "Bağlantı kullanılamıyor";
  return page(heading, `<h1>${heading}</h1><p>${esc(reason)}</p>${openApp()}`, status);
}

export async function GET(_req: Request, ctx: RouteContext<"/api/email-action/[token]">) {
  await connection();
  const { token } = await ctx.params;
  const p = await previewEmailAction(db, token);
  if (!p.ok) return refused(p.reason);
  const text = EMAIL_ACTION_TEXT[p.action];
  const subject = p.subjectTitle ? `<p class="muted">${esc(p.subjectTitle)}</p>` : "";
  return page(
    text.question,
    `<h1>${esc(text.question)}</h1>${subject}<form method="post"><button type="submit">${esc(text.button)}</button></form><p class="muted">Vazgeçmek için bu sayfayı kapatabilirsiniz.</p>`,
  );
}

/** RFC 8058 gövdesi: `List-Unsubscribe=One-Click` (application/x-www-form-urlencoded ya da multipart/form-data). */
async function isOneClick(req: Request): Promise<boolean> {
  const type = req.headers.get("content-type") ?? "";
  if (!/application\/x-www-form-urlencoded|multipart\/form-data/i.test(type)) return false;
  try {
    const form = await req.formData();
    return form.get("List-Unsubscribe") === "One-Click";
  } catch {
    return false;
  }
}

export async function POST(req: Request, ctx: RouteContext<"/api/email-action/[token]">) {
  const { token } = await ctx.params;
  const oneClick = await isOneClick(req);
  const r = await runEmailAction(db, token, new Date(), oneClick ? { onlyActions: ["unsubscribe"] } : {});
  if (!r.ok) return refused(r.reason, r.status);
  return page("Tamam", `<h1>Tamam</h1><p>${esc(EMAIL_ACTION_TEXT[r.action].done)}</p>${openApp()}`);
}
