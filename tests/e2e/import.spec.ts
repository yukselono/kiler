/** AC-IMP-01/03: örnek tablonun önizlemesi ve içe aktarılması (mobil görünüm). */
import path from "node:path";
import { expect, test } from "@playwright/test";
import { waitForHydration } from "./helpers";

const SAMPLE = path.join(process.cwd(), "tests/fixtures/kiler-ornek.xlsx");

test("tablo önizlenir, satır düzeltilir ve içe aktarılır", async ({ page }) => {
  await page.goto("/ayarlar/aktar");
  await waitForHydration(page.getByTestId("import-file"));
  await page.getByTestId("import-file").setInputFiles(SAMPLE);
  await expect(page.getByText("kiler-ornek.xlsx").first()).toBeVisible();
  await page.getByTestId("import-preview").click();

  const preview = page.getByTestId("import-preview-result");
  await expect(preview).toContainText("99");
  await expect(preview).toContainText("Eşleşen");
  // AC-IMP-03: sipariş toplamı tablodakiyle aynı
  await expect(preview).toContainText("9.333,05");

  // Bir satırı elle atla → özet güncellenir
  const row = page.getByTestId("import-row").filter({ hasText: "Hijyen suyu (bidonlarda)" });
  await row.locator("select").selectOption("skip");
  await expect(row).toHaveAttribute("data-action", "skip");

  await page.getByTestId("import-apply").click();
  const report = page.getByTestId("import-report");
  await expect(report).toContainText("İçe aktarma tamamlandı");
  await expect(report).toContainText("Eşleşen");

  // Envanterde lotlar görünür
  await page.goto("/envanter");
  await expect(page.getByText("İçme suyu").first()).toBeVisible();
});
