/** Uçtan uca testlerin ortak yardımcıları: veritabanına doğrudan erişim (yalnızca test kurulumu ve temizliği). */
import type { Locator } from "@playwright/test";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "@/lib/db/schema";

export const E2E_EMAIL_PREFIX = "e2e-";
export const E2E_EMAIL_DOMAIN = "@example.com";

export function openDb() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL tanımlı değil (.env.local).");
  const pool = new Pool({ connectionString, max: 2 });
  return { pool, db: drizzle(pool, { schema }) };
}

/** Geliştirici posta kutusundan (email_log) son giriş kodunu okur. */
export async function readLatestOtp(pool: Pool, email: string, timeoutMs = 10_000): Promise<string> {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    const { rows } = await pool.query<{ text: string | null }>(
      `select text from email_log where "to" = $1 and kind = 'otp' order by created_at desc limit 1`,
      [email],
    );
    const code = rows[0]?.text?.match(/\b(\d{6})\b/)?.[1];
    if (code) return code;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Giriş kodu bulunamadı: ${email}. RESEND_API_KEY boş olmalı (geliştirici posta kutusu).`);
}

/**
 * React bu öğeyi devraldı mı (hidrasyon)? Sayfa etkileşime hazır olmadan yazılan değer, seçilen dosya ya da
 * gönderilen form kaybolur; özellikle geliştirme sunucusunun ilk derlemesinde. İstemci bileşenleri `load`
 * olayından sonra da yüklenebildiği için `goto` tek başına yetmez.
 */
export async function waitForHydration(locator: Locator, timeoutMs = 30_000) {
  await locator.waitFor({ state: "attached", timeout: timeoutMs });
  await locator.evaluate(
    (el, ms) =>
      new Promise<void>((resolve, reject) => {
        const ready = () => Object.keys(el).some((k) => k.startsWith("__reactProps$"));
        if (ready()) return resolve();
        const started = Date.now();
        const timer = setInterval(() => {
          if (ready()) {
            clearInterval(timer);
            resolve();
          } else if (Date.now() - started > ms) {
            clearInterval(timer);
            reject(new Error("Sayfa etkileşime hazır olmadı (hidrasyon)."));
          }
        }, 50);
      }),
    timeoutMs,
  );
}
