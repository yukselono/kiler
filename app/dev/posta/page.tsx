import { desc } from "drizzle-orm";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { db } from "@/lib/db/client";
import { emailLog } from "@/lib/db/schema";
import { isDevMailboxVisible } from "@/lib/env";

export const metadata: Metadata = { title: "Geliştirici posta kutusu" };

/**
 * Yerel geliştirme posta kutusu: RESEND_API_KEY yokken gönderilen e-postalar burada görünür.
 * Anahtar tanımlıyken ya da üretim derlemesinde (DEV_MAILBOX=1 verilmedikçe) 404 döner.
 */
export default function DevMailboxPage() {
  return (
    <main className="mx-auto max-w-3xl space-y-4 p-4">
      <h1 className="text-xl font-semibold">Geliştirici posta kutusu</h1>
      <p className="text-sm text-muted-foreground">
        RESEND_API_KEY tanımlı olmadığı için e-postalar gönderilmedi; son 30 e-posta aşağıda. Sayfayı yenileyerek yenilerini görün.
      </p>
      <Suspense fallback={<p className="text-sm text-muted-foreground">Yükleniyor…</p>}>
        <Mailbox />
      </Suspense>
    </main>
  );
}

async function Mailbox() {
  await connection();
  if (!isDevMailboxVisible()) notFound();
  const rows = await db.select().from(emailLog).orderBy(desc(emailLog.createdAt)).limit(30);
  if (rows.length === 0) return <p className="text-sm">Henüz e-posta yok.</p>;
  return (
    <ul className="space-y-4">
      {rows.map((m) => (
        <li key={m.id} className="overflow-hidden rounded-xl border bg-card" data-testid="dev-mail">
          <div className="border-b p-3 text-sm">
            <div className="font-medium" data-testid="dev-mail-subject">{m.subject}</div>
            <div className="text-muted-foreground">
              → {m.to} · {m.kind} · {m.createdAt.toLocaleString("tr-TR", { timeZone: "Europe/Istanbul" })}
            </div>
          </div>
          {m.html ? (
            <iframe title={m.subject} srcDoc={m.html} className="h-[420px] w-full bg-white" sandbox="allow-popups allow-popups-to-escape-sandbox" />
          ) : (
            <pre className="whitespace-pre-wrap p-3 text-xs">{m.text}</pre>
          )}
        </li>
      ))}
    </ul>
  );
}
