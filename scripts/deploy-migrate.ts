/**
 * Vercel derlemesinde göç: yalnızca üretim dağıtımında (VERCEL_ENV=production) çalışır.
 * Önizleme ve yerel derlemeler veritabanına dokunmaz. Göçler yalnızca ekleyici (expand) yazılır;
 * böylece yeni şema, eski sürüm hâlâ yayındayken de güvenlidir.
 *
 * Aynı anda iki üretim derlemesi başlarsa danışma kilidi (advisory lock) göçleri sıraya koyar.
 * Havuzsuz bağlantı (DATABASE_URL_UNPOOLED) tercih edilir: oturum kilidi PgBouncer üzerinden güvenilmez.
 *
 * Göçlerden sonra genel katalog tohumu da yazılır (idempotent upsert): yeni katalog kalemleri ve alanları
 * (ör. evcil hayvan maması, kartuş valf tipi) kodla birlikte yayına çıkar.
 */
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { seedCatalog } from "./seed";

const LOCK_KEY = 4_524_101; // "kiler-migrate" için sabit anahtar

async function main() {
  if (process.env.VERCEL_ENV !== "production") {
    console.log(`[göç] Atlandı (VERCEL_ENV=${process.env.VERCEL_ENV ?? "yok"}).`);
    return;
  }
  const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  if (!url) {
    console.error("[göç] DATABASE_URL tanımlı değil; üretim derlemesi durduruldu.");
    process.exit(1);
  }
  const pool = new Pool({ connectionString: url, max: 1, connectionTimeoutMillis: 30_000 });
  const client = await pool.connect();
  const started = Date.now();
  try {
    await client.query("select pg_advisory_lock($1)", [LOCK_KEY]);
    await migrate(drizzle(client), { migrationsFolder: "./drizzle" });
    console.log(`[göç] Göçler uygulandı (${Date.now() - started} ms).`);
    const n = await seedCatalog(url);
    console.log(`[göç] Katalog tohumu yazıldı: ${n} kalem (${Date.now() - started} ms).`);
  } finally {
    await client.query("select pg_advisory_unlock($1)", [LOCK_KEY]).catch(() => {});
    client.release();
    await pool.end();
  }
}

main().catch((err: unknown) => {
  // Bağlantı dizesi hata iletisine sızmasın diye yalnızca ad ve kod yazılır.
  const e = err as { name?: string; code?: string; message?: string };
  console.error(`[göç] Hata: ${e?.name ?? "Error"}${e?.code ? ` (${e.code})` : ""}: ${String(e?.message ?? "").replace(/postgres(ql)?:\/\/\S+/g, "[bağlantı]")}`);
  process.exit(1);
});
