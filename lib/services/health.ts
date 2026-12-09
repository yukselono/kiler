/** Sağlık denetimi: veritabanına `SELECT 1`, süre sınırıyla. Ayrıntı (hata metni) döndürmez. */
import { sql } from "drizzle-orm";
import type { Db } from "@/lib/db/client";

export interface HealthResult {
  ok: boolean;
  db: "up" | "down";
  ms: number;
}

export async function checkHealth(getDb: () => Db, timeoutMs = 3_000): Promise<HealthResult> {
  const started = performance.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let up = false;
  try {
    const query = Promise.resolve().then(() => getDb().execute(sql`select 1`));
    // Süre dolduktan sonra biten sorgunun hatası işlenmemiş kalmasın.
    query.catch(() => {});
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("zaman aşımı")), timeoutMs);
    });
    await Promise.race([query, timeout]);
    up = true;
  } catch {
    up = false;
  } finally {
    clearTimeout(timer);
  }
  return { ok: up, db: up ? "up" : "down", ms: Math.round(performance.now() - started) };
}
