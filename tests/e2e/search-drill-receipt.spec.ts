/**
 * Genel arama (SPEC §5.16), aile tatbikatı (SPEC §5.14) ve fişten toplu ekleme (SPEC §5.15) — "E2E Evi" ile.
 * Fiş okuma yapay zekâya gönderilmez: /api/fis-oku yanıtı testte verilir.
 */
import path from "node:path";
import { expect, test } from "@playwright/test";
import { sampleInvoice } from "../fixtures/invoice";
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
            { text: "SU 5L", name: "İçme suyu", brand: null, count: 2, packSize: 5, packUnit: "L", totalPrice: 59.9, catalogItemId: null, category: "Su" },
            { text: "EKMEK", name: "Ekmek", brand: null, count: 1, packSize: null, packUnit: null, totalPrice: 15, catalogItemId: null, category: "Gıda" },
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
  // Eşleşmeyen satırlar da kategorili ve seçili gelir
  await expect(save).toHaveText("Stoğa ekle (2)");
  await expect(review.getByLabel("Ekmek: kalem")).toHaveValue("yeni:Gıda");

  // Su satırına mevcut kalem seçilir, miktar 2 × 5 L = 10 L
  const water = page.getByTestId("receipt-row").filter({ hasText: "SU 5L" });
  await water.getByLabel("İçme suyu: kalem").selectOption({ label: "İçme suyu (Su)" });
  await expect(water.getByLabel("İçme suyu stoğa eklensin")).toBeChecked();
  await expect(water.getByLabel("İçme suyu: miktar")).toHaveValue("10");
  await review.getByLabel("Nereye koyuyorsunuz?").selectOption({ label: "Mutfak dolabı" });
  await save.click();

  const saved = page.getByTestId("receipt-saved");
  await expect(saved).toContainText("2 ürün stoğa eklendi");
  await saved.getByRole("link", { name: "Envantere git" }).click();
  await page.waitForURL(/\/envanter$/);
  await expect(page.getByText("İçme suyu").first()).toBeVisible();
  await expect(page.getByRole("region", { name: "Gıda" }).getByText("Ekmek", { exact: true }).first()).toBeVisible();
});

test("PDF fatura: seçilir, kaldırılır, okunur; uygun olmayan dosya modele gitmeden reddedilir", async ({ page }) => {
  await page.goto("/envanter/fis");
  const pdfInput = page.getByTestId("receipt-pdf-input");
  test.skip((await page.getByTestId("receipt-pick").count()) === 0, "Fotoğraf okuma kapalı (ANTHROPIC_API_KEY yok).");
  const read = page.getByTestId("receipt-read");
  await waitForHydration(read);
  await expect(read).toBeDisabled();

  // Tarayıcıda: PDF olmayan ve çok büyük dosya
  await pdfInput.setInputFiles({ name: "fatura.pdf", mimeType: "application/pdf", buffer: Buffer.from("<html></html>") });
  await expect(page.getByTestId("receipt-error")).toContainText("bir PDF değil");
  await pdfInput.setInputFiles({ name: "fatura.pdf", mimeType: "application/pdf", buffer: Buffer.alloc(4_100_000, "%PDF-") });
  await expect(page.getByTestId("receipt-error")).toContainText("en fazla 4 MB");

  // Sunucuda: şifreli, çok uzun ve sahte PDF (gerçek uç nokta; model çağrılmadan döner)
  const post = async (buffer: Buffer) => {
    const res = await page.request.post("/api/fis-oku", { multipart: { pdf: { name: "fatura.pdf", mimeType: "application/pdf", buffer } } });
    return { status: res.status(), code: ((await res.json()) as { code: string }).code };
  };
  expect(await post(await sampleInvoice({ userPassword: "1234" }))).toEqual({ status: 422, code: "encrypted" });
  expect(await post(await sampleInvoice({ pages: 21 }))).toEqual({ status: 422, code: "too_many_pages" });
  expect(await post(Buffer.from("sahte"))).toEqual({ status: 422, code: "not_pdf" });

  // Seçilen PDF fotoğraf düğmelerinin yerini alır; kaldırınca geri gelirler
  const file = { name: "siparis-faturasi.pdf", mimeType: "application/pdf", buffer: await sampleInvoice() };
  await pdfInput.setInputFiles(file);
  await expect(page.getByTestId("receipt-pdf")).toContainText("siparis-faturasi.pdf");
  await expect(page.getByTestId("receipt-input")).toHaveCount(0);
  await page.getByRole("button", { name: "PDF'i kaldır" }).click();
  await expect(page.getByTestId("receipt-input")).toHaveCount(1);
  await pdfInput.setInputFiles(file);

  let sent = "";
  await page.route("**/api/fis-oku", async (route) => {
    sent = route.request().postDataBuffer()?.toString("latin1") ?? "";
    await route.fulfill({
      json: {
        reading: {
          isReceipt: true,
          store: "Örnek Market",
          purchasedOn: null,
          note: null,
          lines: [{ text: "Pınar Kaynak Suyu 5 L", name: "Kaynak suyu", brand: "Pınar", count: 4, packSize: 5, packUnit: "L", totalPrice: 199.62, catalogItemId: null, category: "Su" }],
        },
        remaining: 28,
      },
    });
  });
  await expect(read).toHaveText("Faturayı oku");
  await read.click();
  await expect(page.getByTestId("receipt-review")).toContainText("Örnek Market: 1 satır okundu");
  await expect(page.getByRole("list", { name: "Fatura satırları" })).toBeVisible();
  // Tek PDF gider; kişisel bilgi taşıyabilen dosya adı gitmez
  expect(sent).toContain('name="pdf"; filename="fatura.pdf"');
  expect(sent).not.toContain("siparis-faturasi");
  expect(sent).not.toContain('name="foto"');
});

test("fişteki kısa adlar marketin sitesindeki ürüne çevrilir: 1 ton balığı 6 kutu olur", async ({ page }) => {
  await page.goto("/envanter/fis");
  test.skip((await page.getByTestId("receipt-pick").count()) === 0, "Fotoğraf okuma kapalı (ANTHROPIC_API_KEY yok).");
  // Gerçek uç nokta: bozuk istek aramaya gitmeden reddedilir
  expect((await page.request.post("/api/fis-detay", { data: { market: "yok", store: null, lines: [] } })).status()).toBe(400);

  const l = (text: string, name: string, totalPrice: number) => ({ text, name, brand: null, count: 1, packSize: null, packUnit: null, totalPrice, catalogItemId: null, category: "Gıda" });
  await page.route("**/api/fis-oku", (route) =>
    route.fulfill({
      json: {
        reading: { isReceipt: true, store: "5M MİGROS", purchasedOn: null, note: null, lines: [l("ORNEK FUME TON", "E2E füme ton", 324.95), l("ORNEK FUME TON", "E2E füme ton", 324.95), l("ORNEK BALLI", "E2E bal", 129.95), l("ZZZ", "E2E bilinmeyen", 10)] },
        remaining: 29,
      },
    }),
  );
  let asked: { market: string; lines: unknown[] } | null = null;
  await page.route("**/api/fis-detay*", (route) => {
    asked = route.request().postDataJSON();
    const c = (name: string, units: number, size: number, price: number, slug: string) => ({ name, brand: "Örnek", units, kind: units > 1 ? "kutu" : "paket", size, sizeUnit: "g", kcalPer100: 200, price, url: `https://www.migros.com.tr/${slug}` });
    return route.fulfill({
      json: {
        failed: 0,
        results: [
          { sure: true, candidates: [c("E2E füme ton balığı", 6, 75, 324.95, "ton-p-1")] },
          { sure: false, candidates: [c("E2E zencefilli bal", 1, 49, 129.95, "bal-p-1"), c("E2E propolisli bal", 1, 49, 129.95, "bal-p-2")] },
          { sure: false, candidates: [] },
        ],
      },
    });
  });
  await waitForHydration(page.getByTestId("receipt-read"));
  await page.getByTestId("receipt-input").setInputFiles(path.join(process.cwd(), "app/apple-icon.png"));
  await page.getByTestId("receipt-read").click();

  await expect(page.getByLabel("Market", { exact: true })).toHaveValue("migros");
  await page.getByTestId("receipt-search").click();
  await expect(page.getByTestId("receipt-lookup")).toContainText("3 farklı üründen 2 tanesi bulundu");
  expect(asked!).toMatchObject({ market: "migros" });
  expect(asked!.lines).toHaveLength(3);

  const rows = page.getByTestId("receipt-row");
  await expect(rows.nth(0)).toContainText("6 × 75 g");
  await expect(rows.nth(0).getByLabel("Örnek E2E füme ton balığı: miktar")).toHaveValue("6");
  await expect(rows.nth(0).getByRole("link", { name: /Ürün sayfası/ })).toHaveAttribute("href", "https://www.migros.com.tr/ton-p-1");
  await expect(rows.nth(2)).toContainText("Kesin değil");
  await rows.nth(2).getByLabel("ORNEK BALLI: marketteki ürün").selectOption("1");
  await expect(rows.nth(2)).not.toContainText("Kesin değil");
  await expect(rows.nth(3)).toContainText("Bu markette bulunamadı");
  // Fişteki haline dönülebilir
  await rows.nth(1).getByRole("button", { name: /^Bu değil/ }).click();
  await expect(rows.nth(1).getByLabel("E2E füme ton: miktar")).toHaveValue("1");

  // Aynı ürünün iki satırı tek kayıtta toplanır: 2 × 6 = 12 kutu
  await rows.nth(1).getByRole("button", { name: /^Bulunan ürünü kullan/ }).click();
  await rows.nth(3).getByRole("checkbox").uncheck();
  await page.getByTestId("receipt-save").click();
  await expect(page.getByTestId("receipt-saved")).toContainText("2 ürün stoğa eklendi");
  await page.goto("/envanter");
  await expect(page.getByText("Örnek E2E füme ton balığı")).toHaveCount(1);
  await expect(page.getByText(/12\s*kutu/).first()).toBeVisible();
  await expect(page.getByText("Örnek E2E propolisli bal").first()).toBeVisible();
});
