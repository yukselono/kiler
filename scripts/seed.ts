/** Genel katalog tohumunu veritabanına yazar (idempotent): pnpm db:seed */
import { loadEnvConfig } from "@next/env";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { loadCatalogSeed, toCatalogRow } from "../lib/catalog/seed";
import * as schema from "../lib/db/schema";

export async function seedCatalog(connectionString: string) {
  const pool = new Pool({ connectionString, max: 1 });
  const db = drizzle(pool, { schema });
  try {
    const items = loadCatalogSeed();
    const rows = items.map((item, i) => toCatalogRow(item, i));
    for (const row of rows) {
      await db
        .insert(schema.catalogItem)
        .values(row)
        .onConflictDoUpdate({
          target: [schema.catalogItem.householdId, schema.catalogItem.slug],
          set: {
            name: sql`excluded.name`,
            category: sql`excluded.category`,
            unit: sql`excluded.unit`,
            defaultPriority: sql`excluded.default_priority`,
            preferredSource: sql`excluded.preferred_source`,
            dateTypeDefault: sql`excluded.date_type_default`,
            checkKind: sql`excluded.check_kind`,
            checkIntervalDays: sql`excluded.check_interval_days`,
            sensitivities: sql`excluded.sensitivities`,
            maxStorageC: sql`excluded.max_storage_c`,
            valveType: sql`excluded.valve_type`,
            ruleKey: sql`excluded.rule_key`,
            scope: sql`excluded.scope`,
            packSize: sql`excluded.pack_size`,
            packUnit: sql`excluded.pack_unit`,
            kcalPerPack: sql`excluded.kcal_per_pack`,
            defaultQuantity: sql`excluded.default_quantity`,
            storageHint: sql`excluded.storage_hint`,
            note: sql`excluded.note`,
            sort: sql`excluded.sort`,
          },
        });
    }
    return rows.length;
  } finally {
    await pool.end();
  }
}

if (process.argv[1]?.endsWith("seed.ts")) {
  loadEnvConfig(process.cwd());
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL tanımlı değil (.env.local).");
    process.exit(1);
  }
  seedCatalog(url)
    .then((n) => console.log(`[db] Katalog tohumu yazıldı: ${n} kalem.`))
    .catch((err) => {
      console.error("[db] Tohum hatası:", err);
      process.exit(1);
    });
}
