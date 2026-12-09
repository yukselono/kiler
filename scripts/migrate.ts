/** Drizzle göçlerini uygular: pnpm db:migrate */
import { loadEnvConfig } from "@next/env";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";

export async function runMigrations(connectionString: string) {
  const pool = new Pool({ connectionString, max: 1 });
  try {
    await migrate(drizzle(pool), { migrationsFolder: "./drizzle" });
  } finally {
    await pool.end();
  }
}

if (process.argv[1]?.endsWith("migrate.ts")) {
  loadEnvConfig(process.cwd());
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL tanımlı değil (.env.local).");
    process.exit(1);
  }
  runMigrations(url)
    .then(() => console.log("[db] Göçler uygulandı."))
    .catch((err) => {
      console.error("[db] Göç hatası:", err);
      process.exit(1);
    });
}
