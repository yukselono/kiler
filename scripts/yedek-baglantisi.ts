/**
 * Yedek rolünün (kiler_yedek) parolasını yeniler ve GitHub'daki BACKUP_DATABASE_URL gizli değerini günceller.
 *
 * Parola veritabanının içinde üretilir ve yalnızca bu sürecin belleğinden geçer: ekrana, sorgu metnine
 * (dolayısıyla sorgu geçmişine ve pg_stat_statements'a) yazılmaz. Rolün kendisi docs/yedekleme.md'deki
 * SQL ile bir kez açılır; bu betik ilk kurulumda ve parolayı yenilemek istediğinizde çalıştırılır.
 *
 * Üretim değişkenleriyle, .env.local içermeyen bir klasörden çalıştırın (yoksa yerel adres kazanır):
 *   vercel env run -e production -- sh -c 'cd <proje klasörü> && pnpm db:yedek-baglantisi'
 *
 * Yerel deneme (GitHub'a bir şey yazmaz): pnpm db:yedek-baglantisi --yerel
 */
import { execFileSync } from "node:child_process";
import { Client } from "pg";

const ROL = "kiler_yedek";
const REPO = "yukselono/kiler";
const SECRET = "BACKUP_DATABASE_URL";

/** Hata iletisinde bağlantı dizesi görünmesin. */
function temiz(err: unknown): string {
  const e = err as { name?: string; code?: string; message?: string };
  const msg = String(e?.message ?? err).replace(/postgres(ql)?:\/\/\S+/g, "[bağlantı]");
  return `${e?.name ?? "Error"}${e?.code ? ` (${e.code})` : ""}: ${msg}`;
}

async function main() {
  const yerel = process.argv.includes("--yerel");
  const sahipUrl = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  if (!sahipUrl) throw new Error("DATABASE_URL tanımlı değil.");
  const host = new URL(sahipUrl).hostname;
  if (!yerel && !host.endsWith(".neon.tech")) throw new Error("Hedef Neon değil; durduruldu.");
  if (yerel && !["localhost", "127.0.0.1"].includes(host)) throw new Error("--yerel yalnızca yerel veritabanıyla çalışır.");

  // 1) Parolayı sunucuda üret ve role ata
  const sahip = new Client({ connectionString: sahipUrl });
  await sahip.connect();
  let parola: string;
  try {
    const rol = await sahip.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [ROL]);
    if (!rol.rowCount) throw new Error(`${ROL} rolü yok; önce docs/yedekleme.md'deki SQL'i çalıştırın.`);
    await sahip.query(
      "CREATE TEMP TABLE _yedek_parola AS SELECT replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '') AS v",
    );
    await sahip.query(
      `DO $$ BEGIN EXECUTE format('ALTER ROLE ${ROL} WITH LOGIN PASSWORD %L', (SELECT v FROM _yedek_parola)); END $$`,
    );
    parola = (await sahip.query<{ v: string }>("SELECT v FROM _yedek_parola")).rows[0].v;
    await sahip.query("DROP TABLE _yedek_parola");
  } finally {
    await sahip.end();
  }

  // 2) Yedek dizesi: aynı veritabanı, havuzsuz uç, yedek rolü
  const url = new URL(sahipUrl);
  url.hostname = url.hostname.replace("-pooler.", ".");
  url.username = ROL;
  url.password = parola;
  const yedekUrl = url.toString();

  // 3) Dene: bu rolle okunabiliyor, yazılamıyor
  const yedek = new Client({ connectionString: yedekUrl });
  await yedek.connect();
  try {
    const { rows } = await yedek.query<{ rol: string; hane: number }>(
      "SELECT current_user AS rol, (SELECT count(*)::int FROM household) AS hane",
    );
    if (rows[0].rol !== ROL) throw new Error(`Bağlanan rol beklenmedik: ${rows[0].rol}`);
    let yazabildi = true;
    await yedek.query("BEGIN");
    try {
      await yedek.query("UPDATE household SET id = id WHERE false");
    } catch {
      yazabildi = false;
    } finally {
      await yedek.query("ROLLBACK");
    }
    if (yazabildi) throw new Error(`${ROL} yazabiliyor; salt okunur değil, durduruldu.`);
    console.log(`Bağlantı denendi: ${ROL} okuyabiliyor (${rows[0].hane} hane), yazamıyor.`);
  } finally {
    await yedek.end();
  }

  // 4) GitHub gizli değeri (stdin'den; ekrana yazılmaz)
  if (yerel) {
    console.log("Yerel deneme: GitHub'a bir şey yazılmadı.");
    return;
  }
  execFileSync("gh", ["secret", "set", SECRET, "--repo", REPO], {
    input: yedekUrl,
    stdio: ["pipe", "ignore", "inherit"],
  });
  console.log(`${SECRET} GitHub'a kaydedildi (${REPO}).`);
}

main().catch((err: unknown) => {
  console.error(`[yedek] ${temiz(err)}`);
  process.exit(1);
});
