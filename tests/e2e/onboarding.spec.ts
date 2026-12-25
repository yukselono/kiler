/**
 * Karşılama (SPEC §5.1–5.2): yeni hesap girişten sonra sihirbaza düşer; hane, kişiler, ev, konumlar ve plan seçilir;
 * ilk öneriler plan sayfasında açılır, eksikler tek dokunuşla alışveriş listesine eklenir ve pano stok girişini öne alır.
 */
import { devices, expect, test } from "@playwright/test";
import { E2E_EMAIL_DOMAIN, E2E_EMAIL_PREFIX, openDb, readLatestOtp, waitForHydration } from "./helpers";

/** `browser.newContext()` projenin oturum dosyasını da devralır; yeni kullanıcı için boş oturum. */
const NO_SESSION = { cookies: [], origins: [] };

test("yeni hesap: sihirbaz → ilk öneriler → alışveriş listesi → pano", async ({ browser, baseURL }) => {
  const email = `${E2E_EMAIL_PREFIX}kurulum-${Date.now()}${E2E_EMAIL_DOMAIN}`;
  const ctx = await browser.newContext({ ...devices["Pixel 7"], baseURL, storageState: NO_SESSION });
  const page = await ctx.newPage();

  // Giriş: kod e-postayla gelir, yeni hesap karşılamaya düşer
  await page.goto("/giris");
  await waitForHydration(page.getByLabel("E-posta"));
  await page.getByLabel("E-posta").fill(email);
  await page.getByRole("button", { name: "Giriş kodu gönder" }).click();
  const { pool } = openDb();
  try {
    await page.getByLabel(/adresine gelen kod/).fill(await readLatestOtp(pool, email));
  } finally {
    await pool.end();
  }
  await page.getByRole("button", { name: "Giriş yap" }).click();
  await page.waitForURL(/\/kurulum$/);
  const wizard = page.getByTestId("onboarding");
  await expect(wizard.getByText("Adım 1/5: Hane")).toBeVisible();
  await waitForHydration(page.getByRole("button", { name: "Devam" }));

  // 1. Hane
  await expect(page.getByLabel("Ülke")).toHaveValue("TR");
  await page.getByLabel("İl", { exact: true }).selectOption("İstanbul");
  await page.getByLabel("İlçe (isteğe bağlı)").selectOption("Kadıköy");
  await page.getByRole("button", { name: "Devam" }).click();

  // 2. Kişiler: iki kişi daha; üçüncüsü çocuk olunca otomatik adı da "Çocuk C" olur
  await expect(wizard.getByText("Adım 2/5: Kişiler")).toBeVisible();
  const addPerson = page.getByRole("button", { name: "Yetişkin / çocuk" });
  await addPerson.click();
  await addPerson.click();
  await page.getByRole("combobox", { name: "Yıl" }).nth(2).selectOption("2018");
  await expect(wizard.getByText(/^Çocuk C ·/)).toBeVisible();
  await expect(wizard.getByText(/^Yetişkin B ·/)).toBeVisible();
  await page.getByRole("button", { name: "Devam" }).click();

  // 3. Ev: balkon yok
  await expect(wizard.getByText("Adım 3/5: Ev")).toBeVisible();
  await page.getByRole("radiogroup", { name: "Balkon" }).getByRole("radio", { name: "Yok" }).click();
  await page.getByRole("button", { name: "Devam" }).click();

  // 4. Konumlar: balkon dolabı seçili gelmez, diğerleri seçili
  await expect(wizard.getByText("Adım 4/5: Konumlar")).toBeVisible();
  const templates = page.getByRole("group", { name: "Konum şablonları" });
  await expect(templates.getByRole("checkbox", { name: /Kapalı balkon dolabı/ })).toHaveAttribute("aria-checked", "false");
  await expect(templates.getByRole("checkbox", { name: /Mutfak dolabı/ })).toHaveAttribute("aria-checked", "true");
  await page.getByRole("button", { name: "Devam" }).click();

  // 5. Plan: yere göre riskler seçili gelir, savaş ve siber saldırı gelmez; süreyi hane 1 haftaya indirir
  await expect(wizard.getByText("Adım 5/5: Plan")).toBeVisible();
  const quake = page.getByTestId("risk-deprem");
  await expect(quake.getByRole("checkbox")).toBeChecked();
  await expect(quake).toContainText("Yüksek (öneri)");
  await expect(page.getByTestId("risk-siber").getByRole("checkbox")).not.toBeChecked();
  const suggestion = page.getByTestId("risk-suggestion");
  await expect(suggestion).toContainText("Önerilen süre: 14 gün");
  await expect(page.getByRole("switch", { name: /Çıkış çantası/ })).toBeChecked();
  await quake.getByRole("checkbox").click();
  await expect(suggestion).toContainText("Önerilen süre: 5 gün");
  await quake.getByRole("checkbox").click();
  await expect(suggestion).toContainText("Önerilen süre: 14 gün");
  await page.getByRole("radiogroup", { name: "Süre" }).getByRole("radio", { name: "1 hafta" }).click();
  await page.getByTestId("onboarding-submit").click();

  // İlk öneriler: kişi ve süreye göre hesaplandı; eksikler listeye eklenir
  await page.waitForURL(/\/plan\?ilk=1$/);
  const welcome = page.getByTestId("welcome");
  await expect(welcome).toContainText("3 kişi ve 1 hafta için");
  const addGaps = welcome.getByTestId("add-gaps");
  await waitForHydration(addGaps);
  await expect(addGaps).toHaveText(/Eksikleri alışveriş listesine ekle \(\d+\)/);
  // Karşılama kutusundayken aynı düğme sayfada ikinci kez yok
  await expect(page.getByTestId("add-gaps")).toHaveCount(1);
  await addGaps.click();
  await expect(page.getByText(/^Alışveriş listesine \d+ kalem eklendi\.$/)).toBeVisible();

  // Liste: öncelik plandan (yüksek deprem riski doğalgazı da keser → kamp ocağı Kritik); nakit para listeye girmez
  await page.goto("/liste");
  const row = (name: string) => page.getByTestId("list-item").filter({ hasText: name });
  await expect(row("Kamp ocağı (gazlı)")).toBeVisible();
  await expect(row("Kamp ocağı (gazlı)")).toContainText("Kritik");
  await expect(row("İçme suyu")).toContainText("Kritik");
  await expect(page.getByText("Nakit para (küçük banknot)")).toHaveCount(0);
  await expect(page.getByText("Belge fotokopileri (kimlik, tapu, sigorta)")).toHaveCount(0);

  // Pano: stok yokken "Stoğunuzu girin" (İlk adımlar kartının ilk adımı) skorların üstünde
  await page.goto("/pano");
  const intro = page.getByTestId("stock-intro");
  const score = page.getByRole("region", { name: "Hazırlık skoru" });
  await expect(intro).toBeVisible();
  const [a, b] = await Promise.all([intro.boundingBox(), score.boundingBox()]);
  expect(a!.y).toBeLessThan(b!.y);

  // İlk adımlar: eksikler listeye eklendi (1/6); kapatılınca kart gider, stok kartı tek başına kalır; "Geri al" geri getirir
  const setup = page.getByTestId("setup");
  await expect(setup).toContainText("1/6 tamam");
  await expect(setup.getByTestId("setup-liste")).toHaveAttribute("data-done", "true");
  await expect(setup.getByTestId("setup-aile-karti")).toHaveAttribute("data-done", "false");
  const dismiss = page.getByTestId("setup-dismiss");
  await waitForHydration(dismiss);
  await dismiss.click();
  await expect(setup).toHaveCount(0);
  await expect(page.getByTestId("stock-intro")).toBeVisible();
  await page.locator("[data-sonner-toast]").filter({ hasText: "İlk adımlar kapatıldı" }).getByRole("button", { name: "Geri al" }).click();
  await expect(page.getByTestId("setup")).toBeVisible();

  await ctx.close();
});
