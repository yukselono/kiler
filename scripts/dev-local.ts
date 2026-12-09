/**
 * Tek komutla yerel geliştirme: gömülü Postgres → göçler → katalog tohumu → next dev.
 *
 *   pnpm dev:local
 *
 * Postgres zaten çalışıyorsa (ör. ayrı bir terminalde `pnpm db:local`) yeniden başlatılmaz.
 * Ctrl+C hem Next.js'i hem de bu betiğin başlattığı Postgres'i durdurur.
 */
import { loadEnvConfig } from "@next/env";
import { spawn } from "node:child_process";
import net from "node:net";
import { LOCAL_DB, localDatabaseUrl, startLocalPostgres } from "./db-local";
import { runMigrations } from "./migrate";
import { seedCatalog } from "./seed";

function portOpen(port: number, host = "127.0.0.1"): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host });
    socket.once("connect", () => {
      socket.end();
      resolve(true);
    });
    socket.once("error", () => resolve(false));
    socket.setTimeout(1000, () => {
      socket.destroy();
      resolve(false);
    });
  });
}

async function main() {
  loadEnvConfig(process.cwd(), true);
  const url = process.env.DATABASE_URL || localDatabaseUrl();
  const usesLocal = url.includes(`:${LOCAL_DB.port}/`);

  let stopPg: (() => Promise<void>) | null = null;
  if (usesLocal && !(await portOpen(LOCAL_DB.port))) {
    const pg = await startLocalPostgres();
    stopPg = () => pg.stop();
    console.log(`[dev] Gömülü Postgres başlatıldı (${LOCAL_DB.dir}).`);
  } else {
    console.log("[dev] Var olan Postgres kullanılıyor.");
  }

  await runMigrations(url);
  console.log("[dev] Göçler uygulandı.");
  const n = await seedCatalog(url);
  console.log(`[dev] Katalog tohumu yüklendi (${n} kalem).`);

  const child = spawn("pnpm", ["exec", "next", "dev", ...process.argv.slice(2)], {
    stdio: "inherit",
    env: { ...process.env, DATABASE_URL: url },
  });

  let stopping = false;
  const shutdown = async (code = 0) => {
    if (stopping) return;
    stopping = true;
    child.kill("SIGINT");
    if (stopPg) {
      console.log("\n[dev] Postgres durduruluyor…");
      await stopPg().catch(() => {});
    }
    process.exit(code);
  };
  process.on("SIGINT", () => void shutdown(0));
  process.on("SIGTERM", () => void shutdown(0));
  child.on("exit", (code) => void shutdown(code ?? 0));
}

main().catch((err) => {
  console.error("[dev] Başlatılamadı:", err);
  process.exit(1);
});
