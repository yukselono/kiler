/**
 * Nottan güncelleme (SPEC §5.20) — "E2E Evi" ile. Testte geçerli yapay zekâ anahtarı yoktur: eşleştirme ad
 * benzerliğine düşer; akışın geri kalanı gerçektir.
 */
import { expect, test } from "@playwright/test";
import { eq, inArray } from "drizzle-orm";
import * as schema from "@/lib/db/schema";
import { openDb, waitForHydration } from "./helpers";

test("not yapıştırılır, gözden geçirilir, eklenir; aynı ürün ikinci notta güncellenir", async ({ page }) => {
  test.setTimeout(90_000);
  // Hane bütün testlerde ortak: ad her çalıştırmada başka olsun (rakam miktar sanılır, o yüzden harf)
  const tag = Array.from({ length: 6 }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join("");
  const pilaf = `Pilav ${tag}`;
  const candle = `Mum ${tag}`;
  const readNote = async (note: string) => {
    await page.goto("/envanter/metin");
    const read = page.getByTestId("paste-read");
    await waitForHydration(read);
    await expect(read).toBeDisabled();
    await page.getByLabel("Notunuz").fill(note);
    await read.click();
    await expect(page.getByTestId("paste-review")).toBeVisible({ timeout: 40_000 });
  };
  const row = (name: string) => page.getByTestId("paste-row").filter({ hasText: name });

  await readNote(`Raf 1:\n${pilaf} 3 paket skt 05.04.2028\nMuhallebi 1 kutu skt 31.02.2027\n8 adet ${candle} sky 03.2033`);
  await expect(page.getByTestId("paste-skipped")).toContainText("Raf 1:");
  await expect(row(pilaf)).toHaveAttribute("data-state", "new");
  await expect(row(pilaf)).toContainText("3 paket, 5 Nis 2028");
  await expect(row(candle)).toContainText("8 adet, Mar 2033");
  // Olmayan tarih uyarıyla açık gelir; satır çıkarılır
  await expect(row("Muhallebi")).toContainText("31.02.2027");
  await page.getByLabel("Muhallebi uygulansın").uncheck();
  await page.getByTestId("paste-save").click();
  await expect(page.getByTestId("paste-saved")).toContainText("2 yeni kayıt eklendi");

  await readNote(`${pilaf} 2 paket skt 05.04.2029`);
  await expect(row(pilaf)).toHaveAttribute("data-state", "update");
  await expect(row(pilaf)).toContainText("3 paket, 5 Nis 2028");
  await expect(row(pilaf)).toContainText("2 paket, 5 Nis 2029");
  await page.getByTestId("paste-save").click();
  await expect(page.getByTestId("paste-saved")).toContainText("1 kayıt nottaki haliyle");

  // Çoklu paket: kayıt içindekileri saydığı için 2 × 4 = 8; "Yalnızca tarihleri işle" miktara dokunmaz
  await readNote(`${candle} 4’lü paket 2 adet skt 04.2033`);
  await expect(row(candle)).toContainText("8 adet, Nis 2033");
  await expect(row(candle)).toContainText("2 paket × 4");
  const datesOnly = page.getByRole("switch", { name: /Yalnızca tarihleri işle/ });
  await expect(datesOnly).toHaveCount(0);

  await readNote(`${candle} 3 adet skt 05.2033`);
  await expect(row(candle)).toContainText("3 adet, May 2033");
  await expect(page.getByTestId("paste-review")).toContainText("1 kaydın miktarı da nottakiyle değişecek.");
  await datesOnly.click();
  await expect(row(candle)).toContainText("8 adet, May 2033");
  await expect(row(candle)).not.toContainText("3 adet");
  await page.getByTestId("paste-save").click();
  await expect(page.getByTestId("paste-saved")).toContainText("1 kayıt nottaki haliyle");

  // Ürün iki ayrı kayıttaysa toplam şişmez: tarih ikisine de yazılır, miktarlar kalır
  const match = `Kibrit ${tag}`;
  await readNote(`${match} 6 kutu\n${match} 6 kutu`);
  await page.getByTestId("paste-save").click();
  await expect(page.getByTestId("paste-saved")).toContainText("2 yeni kayıt eklendi");
  await readNote(`${match} 20 kutu skt 01.2034`);
  await expect(page.getByTestId("paste-split")).toContainText("2 ayrı kayıtta, toplam 12 kutu");
  await readNote(`${match} 12 kutu skt 01.2034`);
  await expect(row(match)).toContainText("12 kutu, Oca 2034");
  await expect(row(match)).toContainText("2 ayrı kayıtta");
  await expect(page.getByTestId("paste-split")).toHaveCount(0);
  await page.getByTestId("paste-save").click();
  await expect(page.getByTestId("paste-saved")).toContainText("2 kayıt nottaki haliyle");
  // Ortak hanede ayrı kayıt kalmasın: envanterdeki "ayrı kayıtlarda" kartını başka testler de görür
  const { pool, db } = openDb();
  try {
    const gone = await db
      .delete(schema.lot)
      .where(inArray(schema.lot.catalogItemId, db.select({ id: schema.catalogItem.id }).from(schema.catalogItem).where(eq(schema.catalogItem.name, match))))
      .returning({ quantity: schema.lot.quantity, expiresOn: schema.lot.expiresOn });
    expect(gone).toEqual([
      { quantity: 6, expiresOn: "2034-01-31" },
      { quantity: 6, expiresOn: "2034-01-31" },
    ]);
  } finally {
    await pool.end();
  }

  await page.getByRole("link", { name: "Envantere git" }).click();
  await page.waitForURL(/\/envanter$/);
  await expect(page.getByRole("link", { name: new RegExp(`^${pilaf} 2 paket`) }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: new RegExp(`^${pilaf} 3 paket`) })).toHaveCount(0);
  await expect(page.getByRole("link", { name: new RegExp(`^${candle} 8 adet`, "i") }).first()).toBeVisible();
});
