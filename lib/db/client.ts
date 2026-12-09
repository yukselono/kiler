/**
 * Postgres bağlantısı (node-postgres havuzu + Drizzle).
 * Yerelde `pnpm db:local` (gömülü Postgres), Vercel'de Neon bağlantı dizesi kullanılır.
 */
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import type { PgDatabase } from "drizzle-orm/pg-core";
import { Pool, type PoolConfig } from "pg";
import * as schema from "./schema";

export type Schema = typeof schema;
/** Hem node-postgres hem PGlite (testler) hem de işlem (transaction) nesneleri için ortak tip. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Db = PgDatabase<any, Schema>;

const globalForDb = globalThis as unknown as { __kilerPool?: Pool; __kilerDb?: NodePgDatabase<Schema> };

/** PgBouncer (Neon "-pooler" adresi ya da `pgbouncer=true`) bağlantı başlangıcında `statement_timeout` kabul etmez. */
export function isPooledConnection(connectionString: string): boolean {
  try {
    const url = new URL(connectionString);
    return url.hostname.includes("-pooler") || url.searchParams.get("pgbouncer") === "true";
  } catch {
    return false;
  }
}

/**
 * Havuz ayarları. Zaman aşımları: bağlantı kurma 10 sn (Neon uykudan uyanırken bile yeter), boşta bağlantı 10 sn,
 * sunucu tarafında sorgu süresi 30 sn (`DATABASE_STATEMENT_TIMEOUT_MS`, 0 = kapalı).
 *
 * `statement_timeout` başlangıç parametresi olarak gönderilir; PgBouncer bunu reddettiğinden havuzlu (pooler)
 * bağlantıda gönderilmez — orada rol düzeyinde ayarlayın: `ALTER ROLE <rol> SET statement_timeout = '30s';`
 */
export function buildPoolConfig(connectionString: string, source: Record<string, string | undefined> = process.env): PoolConfig {
  const statementTimeout = Number(source.DATABASE_STATEMENT_TIMEOUT_MS ?? 30_000);
  const config: PoolConfig = {
    connectionString,
    max: Number(source.DATABASE_POOL_MAX ?? 10),
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 10_000,
  };
  if (Number.isFinite(statementTimeout) && statementTimeout > 0 && !isPooledConnection(connectionString)) {
    config.statement_timeout = statementTimeout;
  }
  return config;
}

function createPool() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error(
      "DATABASE_URL tanımlı değil. Yerelde `.env.local` dosyasını oluşturun (bkz. README) ya da `pnpm dev:local` kullanın.",
    );
  }
  const pool = new Pool(buildPoolConfig(connectionString));
  // Boştaki bir bağlantı koparsa (Neon uykuya geçti) süreç çökmesin; havuz yeni bağlantı açar.
  pool.on("error", (err) => console.error("[db] boştaki bağlantı hatası:", err.message));
  if (process.env.VERCEL) {
    // Fluid Compute: askıya alınmadan önce boştaki bağlantıları kapat.
    import("@vercel/functions")
      .then(({ attachDatabasePool }) => attachDatabasePool(pool))
      .catch(() => {});
  }
  return pool;
}

export function getPool(): Pool {
  if (!globalForDb.__kilerPool) globalForDb.__kilerPool = createPool();
  return globalForDb.__kilerPool;
}

function getDb(): NodePgDatabase<Schema> {
  if (!globalForDb.__kilerDb) globalForDb.__kilerDb = drizzle(getPool(), { schema });
  return globalForDb.__kilerDb;
}

/** Uygulama genelinde kullanılan veritabanı nesnesi (ilk erişimde bağlanır). */
export const db: NodePgDatabase<Schema> = new Proxy({} as NodePgDatabase<Schema>, {
  get(_target, prop, receiver) {
    const real = getDb();
    const value = Reflect.get(real, prop, receiver);
    return typeof value === "function" ? value.bind(real) : value;
  },
});

export { schema };
