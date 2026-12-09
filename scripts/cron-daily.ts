/**
 * Günlük işi sunucu olmadan çalıştırır (hedefleri güncelle → uyarıları değerlendir → e-postaları dağıt):
 *
 *   pnpm cron:daily
 *
 * Üretimde aynı işi Vercel Cron `/api/cron/daily` üzerinden yapar (bkz. vercel.json). Kendi sunucunuzda
 * (Docker) bu betiği sistem cron'u ile çağırabilirsiniz: `0 5 * * *` (UTC) = 08:00 Türkiye.
 */
import { loadEnvConfig } from "@next/env";

async function main() {
  loadEnvConfig(process.cwd(), process.env.NODE_ENV !== "production");
  // Ortam yüklendikten sonra içe aktar (veritabanı istemcisi DATABASE_URL'i ilk kullanımda okur).
  const { db, getPool } = await import("../lib/db/client");
  const { runDaily } = await import("../lib/services/cron");
  try {
    // Özet, aşama sürelerini (`ms`) içerir; aynı dilimde ikinci çalıştırma dağıtmaz (dilim kilidi).
    const summary = await runDaily(db, new Date());
    console.log(JSON.stringify(summary, null, 2));
    if (summary.errors.length) process.exitCode = 1;
  } finally {
    await getPool().end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
