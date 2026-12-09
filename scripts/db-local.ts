/**
 * Yerel geliştirme için proje klasöründe çalışan gömülü Postgres.
 * Sisteme hiçbir şey kurmaz; veri `.data/pg` altında durur.
 *
 *   pnpm db:local          # ön planda çalışır, Ctrl+C ile durur
 *
 * Bağlantı: postgres://kiler:kiler@localhost:54329/kiler
 */
import EmbeddedPostgres from "embedded-postgres";
import { existsSync } from "node:fs";
import path from "node:path";

export const LOCAL_DB = {
  dir: path.resolve(process.cwd(), ".data/pg"),
  port: Number(process.env.LOCAL_PG_PORT ?? 54329),
  user: "kiler",
  password: "kiler",
  database: "kiler",
};

export function localDatabaseUrl() {
  return `postgres://${LOCAL_DB.user}:${LOCAL_DB.password}@localhost:${LOCAL_DB.port}/${LOCAL_DB.database}`;
}

export async function startLocalPostgres() {
  const pg = new EmbeddedPostgres({
    databaseDir: LOCAL_DB.dir,
    user: LOCAL_DB.user,
    password: LOCAL_DB.password,
    port: LOCAL_DB.port,
    persistent: true,
    onLog: () => {},
    onError: (message) => {
      const text = String(message ?? "");
      if (text.trim()) console.error("[postgres]", text.trim());
    },
  });

  if (!existsSync(path.join(LOCAL_DB.dir, "PG_VERSION"))) {
    console.log(`[db] Yeni veritabanı klasörü hazırlanıyor: ${LOCAL_DB.dir}`);
    await pg.initialise();
  }
  await pg.start();
  try {
    await pg.createDatabase(LOCAL_DB.database);
    console.log(`[db] '${LOCAL_DB.database}' veritabanı oluşturuldu.`);
  } catch {
    // zaten var
  }
  return pg;
}

async function main() {
  const pg = await startLocalPostgres();
  console.log(`[db] Postgres hazır: ${localDatabaseUrl()}`);
  console.log("[db] Durdurmak için Ctrl+C.");
  const stop = async () => {
    console.log("\n[db] Postgres durduruluyor…");
    await pg.stop();
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  // Süreci açık tut
  setInterval(() => {}, 1 << 30);
}

if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error("[db] Başlatılamadı:", err);
    process.exit(1);
  });
}
