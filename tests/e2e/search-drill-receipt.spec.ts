/**
 * Genel arama (SPEC §5.16), aile tatbikatı (SPEC §5.14) ve fişten toplu ekleme (SPEC §5.15) — "E2E Evi" ile.
 * Fiş okuma yapay zekâya gönderilmez: /api/fis-oku yanıtı testte verilir.
 */
import path from "node:path";
import { expect, test } from "@playwright/test";
import { waitForHydration } from "./helpers";

test("arama: büyüteç ve / kısayolu; konum ve sayfa bulunur, sonuç yoksa söylenir", async ({ page }) => {
  await page.goto("/pano");
  const link = page.getByTestId("search-link");
  await waitForHydration(link);
  await page.keyboard.press("/");
  await page.waitForURL(/\/ara$/);

  const input = page.getByTestId("search-input");
  await waitForHydration(input);
  await expect(input).toBeFocused();
  await input.fill("merdiven");
  await page.waitForURL(/\/ara\?q=merdiven$/);
  await expect(page.getByTestId("search-group-konum")).toContainText("Merdiven altı");

  await input.fill("TATBİKAT");
  const pages = page.getByTestId("search-group-sayfa");
  await expect(pages).toContainText("Aile tatbikatı");

  await input.fill("zzqqxx");
  await expect(page.getByTestId("search-empty")).toBeVisible();

  await input.fill("tatbikat");
  await pages.getByRole("link", { name: /Aile tatbikatı/ }).click();
  await page.waitForURL(/\/tatbikat$/);
});

test("tatbikat: adımlar sırayla, eksik bilgi görünür, atlanan adım işaretlenir, kayıt geçmişe düşer", async ({ page }) => {
  await page.goto("/tatbikat");
  const start = page.getByTestId("drill-start");
  await waitForHydration(start);
  await start.click();

  const run = page.getByTestId("drill-run");
  await expect(run.getByRole("heading", { name: "Çök, kapan, tutun" })).toBeVisible();
  await expect(page.getByTestId("drill-countdown")).toBeVisible();
  await page.getByTestId("drill-next").click();
  await expect(run.getByRole("heading", { name: "Herkes iyi mi?" })).toBeVisible();
  await page.getByTestId("drill-next").click();

  // Aile kartı boş: vana yeri "eksik"
  await expect(run.getByRole("heading", { name: "Gaz, su, elektrik" })).toBeVisible();
  await expect(run).toContainText("Eksik. Aile kartına yazın.");
  await run.getByRole("button", { name: "Atla" }).click();

  for (const title of ["Acil çantayı alın", "Binadan çıkın", "Buluşma noktasına gidin"]) {
    await expect(run.getByRole("heading", { name: title })).toBeVisible();
    await page.getByTestId("drill-next").click();
  }
  await expect(run.getByRole("heading", { name: "Haber verin" })).toBeVisible();
  await expect(page.getByTestId("drill-next")).toHaveText("Tamam, bitir");
  await page.getByTestId("drill-next").click();

  const done = page.getByTestId("drill-done");
  await expect(done).toContainText("Tatbikat bitti");
  await expect(done.locator("li").filter({ hasText: "Gaz, su, elektrik" })).toContainText("Atlandı");
  await expect(done).toContainText("Aile kartında eksik bilgiler");
  await done.getByLabel("Kaç kişi katıldı? (isteğe bağlı)").fill("2");
  await done.getByLabel("Not (isteğe bağlı)").fill("E2E: vana yerini karta yazalım.");
  await page.getByTestId("drill-save").click();

  await expect(page.locator("[data-sonner-toast]").filter({ hasText: "Tatbikat kaydedildi" })).toBeVisible();
  await expect(page.getByTestId("drill-history")).toContainText("E2E: vana yerini karta yazalım.");
  await expect(page.getByTestId("drill-history")).toContainText("2 kişi");
});

test("fiş: menüden açılır, okunan satırlar gözden geçirilip stoğa eklenir", async ({ page }) => {
  await page.goto("/pano");
  const button = page.getByTestId("quick-add");
  await waitForHydration(button);
  await button.click();
  const entry = page.getByTestId("quick-receipt");
  test.skip((await entry.count()) === 0, "Fotoğraf okuma kapalı (ANTHROPIC_API_KEY yok).");
  await entry.click();
  await page.waitForURL(/\/envanter\/fis$/);

  await page.route("**/api/fis-oku", (route) =>
    route.fulfill({
      json: {
        reading: {
          isReceipt: true,
          store: "E2E Market",
          purchasedOn: null,
          note: null,
          lines: [
            { text: "SU 5L", name: "İçme suyu", brand: null, count: 2, packSize: 5, packUnit: "L", totalPrice: 59.9, catalogItemId: null },
            { text: "EKMEK", name: "Ekmek", brand: null, count: 1, packSize: null, packUnit: null, totalPrice: 15, catalogItemId: null },
          ],
        },
        remaining: 29,
      },
    }),
  );
  const input = page.getByTestId("receipt-input");
  await waitForHydration(page.getByTestId("receipt-read"));
  await input.setInputFiles(path.join(process.cwd(), "app/apple-icon.png"));
  await expect(page.getByRole("img", { name: "Fiş fotoğrafı 1" })).toBeVisible();
  await page.getByTestId("receipt-read").click();

  const review = page.getByTestId("receipt-review");
  await expect(review).toContainText("2 satır okundu, 0 tanesi bir kalemle eşleşti");
  const save = page.getByTestId("receipt-save");
  await expect(save).toHaveText("Stoğa ekle (0)");
  await expect(save).toBeDisabled();

  // Su satırına kalem seçilir: satır seçili olur, miktar 2 × 5 L = 10 L
  const water = page.getByTestId("receipt-row").filter({ hasText: "SU 5L" });
  await water.getByLabel("İçme suyu: kalem").selectOption({ label: "İçme suyu (Su)" });
  await expect(water.getByLabel("İçme suyu stoğa eklensin")).toBeChecked();
  await expect(water.getByLabel("İçme suyu: miktar")).toHaveValue("10");
  await review.getByLabel("Nereye koyuyorsunuz?").selectOption({ label: "Mutfak dolabı" });
  await expect(save).toHaveText("Stoğa ekle (1)");
  await save.click();

  const saved = page.getByTestId("receipt-saved");
  await expect(saved).toContainText("1 ürün stoğa eklendi");
  await saved.getByRole("link", { name: "Envantere git" }).click();
  await page.waitForURL(/\/envanter$/);
  await expect(page.getByText("İçme suyu").first()).toBeVisible();
});
