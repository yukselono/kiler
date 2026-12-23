/**
 * Nottan güncelleme (SPEC §5.20) — "E2E Evi" ile. Testte geçerli yapay zekâ anahtarı yoktur: eşleştirme ad
 * benzerliğine düşer; akışın geri kalanı gerçektir.
 */
import { expect, test } from "@playwright/test";
import { waitForHydration } from "./helpers";

test("not yapıştırılır, gözden geçirilir, eklenir; aynı ürün ikinci notta güncellenir", async ({ page }) => {
  test.setTimeout(90_000);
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

  await readNote("Raf 1:\nSebzeli bulgur pilavı 3 paket skt 05.04.2028\nMuhallebi 1 kutu skt 31.02.2027\n8 adet aaa pil sky 03.2033");
  await expect(page.getByTestId("paste-skipped")).toContainText("Raf 1:");
  await expect(row("Sebzeli")).toHaveAttribute("data-state", "new");
  await expect(row("Sebzeli")).toContainText("3 paket, 5 Nis 2028");
  await expect(row("AAA pil")).toContainText("8 adet, Mar 2033");
  // Olmayan tarih uyarıyla açık gelir; satır çıkarılır
  await expect(row("Muhallebi")).toContainText("31.02.2027");
  await page.getByLabel("Muhallebi uygulansın").uncheck();
  await page.getByTestId("paste-save").click();
  await expect(page.getByTestId("paste-saved")).toContainText("2 yeni kayıt eklendi");

  await readNote("Sebzeli bulgur pilavı 2 paket skt 05.04.2029");
  await expect(row("Sebzeli")).toHaveAttribute("data-state", "update");
  await expect(row("Sebzeli")).toContainText("3 paket, 5 Nis 2028");
  await expect(row("Sebzeli")).toContainText("2 paket, 5 Nis 2029");
  await page.getByTestId("paste-save").click();
  await expect(page.getByTestId("paste-saved")).toContainText("1 kayıt nottaki haliyle");

  await page.getByRole("link", { name: "Envantere git" }).click();
  await page.waitForURL(/\/envanter$/);
  await expect(page.getByRole("link", { name: /^Sebzeli bulgur pilavı 2 paket/ }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: /^Sebzeli bulgur pilavı 3 paket/ })).toHaveCount(0);
});
