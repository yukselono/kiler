/**
 * Postgres bağlantısı (node-postgres havuzu + Drizzle).
 * Yerelde `pnpm db:local` (gömülü Postgres), Vercel'de Neon bağlantı dizesi kullanılır.
 */
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import type { PgDatabase } from "drizzle-orm/pg-core";
import { Pool } from "pg";
import * as schema from "./schema";

export type Schema = typeof schema;
/** Hem node-postgres hem PGlite (testler) hem de işlem (transaction) nesneleri için ortak tip. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Db = PgDatabase<any, Schema>;

const globalForDb = globalThis as unknown as { __kilerPool?: Pool; __kilerDb?: NodePgDatabase<Schema> };

function createPool() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error(
      "DATABASE_URL tanımlı değil. Yerelde `.env.local` dosyasını oluşturun (bkz. README) ya da `pnpm dev:local` kullanın.",
    );
  }
  const pool = new Pool({
    connectionString,
    max: Number(process.env.DATABASE_POOL_MAX ?? 10),
    idleTimeoutMillis: 10_000,
  });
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
