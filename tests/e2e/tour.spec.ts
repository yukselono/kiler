/**
 * Tur modu (SPEC §5.5, §15.2) — mobil görünüm, auth.setup.ts'in oluşturduğu "E2E Evi" ile.
 *
 * AC-TOUR-01: Konum QR'ı okutulunca (etiketteki `/q/{token}` adresi) o konumun lotları açılır;
 *             bir lotun tarihini güncellemek en fazla 3 dokunuş.
 * AC-TOUR-02: Çevrimdışıyken yapılan 5 güncelleme kuyruğa alınır; bağlantı gelince senkronlanır ve
 *             sunucuda görünür.
 * AC-TOUR-03: Bilinen barkod okutulunca ürün bilgisi 1 sn içinde (cihazdan) dolar; bilinmeyen
 *             barkodda elle giriş formu açılır.
 *
 * Kamera yerine barkod elle yazılır (aynı arama yolu). Hane başka testlerin lotlarını da içerebilir;
 * her test kendi lotunu benzersiz ürün adıyla tur ekranından ekler.
 */
import { randomUUID } from "node:crypto";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { openDb } from "./helpers";

let tagSeq = 0;
/** Ürün adları için benzersiz ek (aynı hanede tekrar çalıştırmalarda kartlar karışmasın). */
const uniqueTag = () => `${Date.now().toString(36)}${(++tagSeq).toString(36)}`;
const THIS_YEAR = Number(new Intl.DateTimeFormat("en", { timeZone: "Europe/Istanbul", year: "numeric" }).format(new Date()));
const MONTHS = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];

let eanSeq = 0;
/** Geçerli kontrol haneli, mağaza içi (200–299) önekli benzersiz EAN-13. */
function uniqueEan(): string {
  eanSeq += 1;
  const body = `200${String(Date.now()).slice(-7)}${String(eanSeq).padStart(2, "0")}`.slice(0, 12);
  const sum = body.split("").reduce((s, d, i) => s + Number(d) * (i % 2 === 0 ? 1 : 3), 0);
  return `${body}${(10 - (sum % 10)) % 10}`;
}

interface SyncLotJson {
  id: string;
  quantity: number;
  expiresOn: string | null;
  datePrecision: string | null;
  locationId: string | null;
  needsCheck: boolean;
  lastVerifiedAt: string | null;
  productId: string | null;
}

async function openTour(page: Page, path = "/tur") {
  await page.goto(path);
  await expect(page.getByTestId("tour-app")).toHaveAttribute("data-ready", "true");
}

async function openLocation(page: Page, name: string): Promise<string> {
  const button = page.getByTestId("location-button").filter({ hasText: name });
  await expect(button).toBeVisible();
  const id = (await button.getAttribute("data-location-id"))!;
  await button.click();
  await expect(page).toHaveURL(new RegExp(`/tur/${id}$`));
  await expect(page.getByTestId("location-name")).toHaveText(name);
  return id;
}

/** Tur ekranından barkodla yeni ürün + lot ekler; kartı döner. */
async function addProduct(page: Page, opts: { ean: string; name: string; search: string; item: string }): Promise<Locator> {
  await page.getByTestId("add-product-button").click();
  const dialog = page.getByTestId("add-product");
  await expect(dialog).toBeVisible();
  await dialog.getByTestId("ean-input").fill(opts.ean);
  await dialog.getByTestId("ean-submit").click();
  // Bilinmeyen barkod: elle giriş formu açılır (Open Food Facts'te yok ya da ulaşılamadı)
  await expect(dialog.getByTestId("lookup-source")).toHaveAttribute("data-source", /^(none|offline)$/);
  await dialog.getByTestId("product-name-input").fill(opts.name);
  await dialog.getByTestId("catalog-search").fill(opts.search);
  await dialog.getByTestId("catalog-option").filter({ hasText: opts.item }).first().click();
  await expect(dialog.getByTestId("chosen-item")).toContainText(opts.item);
  await dialog.getByTestId("add-save").click();
  await expect(dialog).toBeHidden();
  const card = page.getByTestId("lot-card").filter({ hasText: opts.name });
  await expect(card).toBeVisible();
  return card;
}

async function waitSynced(page: Page) {
  await expect(page.getByTestId("sync-status")).toHaveAttribute("data-pending", "0");
  await expect(page.getByTestId("sync-status")).toHaveAttribute("data-phase", "idle");
}

/** Sunucudaki güncel durum: POST /api/sync tam görüntü (oturum çerezleriyle). */
async function serverLots(page: Page): Promise<Map<string, SyncLotJson>> {
  const res = await page.request.post("/api/sync", { data: { since: null, mutations: [] } });
  expect(res.ok(), await res.text()).toBeTruthy();
  const body = (await res.json()) as { changes: { lots: SyncLotJson[] } };
  return new Map(body.changes.lots.map((l) => [l.id, l]));
}

test.describe("Tur modu", () => {
  test("AC-TOUR-03: bilinmeyen barkodda elle giriş formu, bilinen barkod 1 sn içinde dolar", async ({ page }) => {
    await openTour(page);
    await openLocation(page, "Mutfak dolabı");

    const ean = uniqueEan();
    const name = `E2E Ton ${uniqueTag()}`;
    const card = await addProduct(page, { ean, name, search: "konserve", item: "Protein konservesi" });
    await expect(card.getByTestId("qty-value")).toContainText("1");
    await expect(card.getByTestId("badge-no-date")).toBeVisible();
    await waitSynced(page);

    // Aynı barkod tekrar okutulunca ürün cihazdaki kayıttan anında gelir
    await page.getByTestId("add-product-button").click();
    const dialog = page.getByTestId("add-product");
    await dialog.getByTestId("ean-input").fill(ean);
    const started = Date.now();
    await dialog.getByTestId("ean-submit").click();
    await expect(dialog.getByTestId("product-name")).toHaveText(name);
    const elapsed = Date.now() - started;
    const source = dialog.getByTestId("lookup-source");
    await expect(source).toHaveAttribute("data-source", "local");
    expect(Number(await source.getAttribute("data-ms"))).toBeLessThan(1000);
    expect(elapsed).toBeLessThan(1500);
    // Kayıtlı ürünün kalemi hazır gelir; yalnızca miktar ve tarih kalır
    await expect(dialog.getByTestId("chosen-item")).toContainText("Protein konservesi");
    await dialog.getByRole("button", { name: "Kapat" }).click();

    // Ürün sunucuya da kaydedildi: sunucu araması hanenin ürününü bulur
    const res = await page.request.get(`/api/barcode/${ean}`);
    expect(res.ok()).toBeTruthy();
    expect(await res.json()).toMatchObject({ source: "local", product: { name, barcode: ean } });
  });

  test("AC-TOUR-01: QR etiketi konumu açar, tarih en fazla 3 dokunuşta girilir", async ({ page }) => {
    await openTour(page);
    const locationButton = page.getByTestId("location-button").filter({ hasText: "Merdiven altı" });
    const locationId = (await locationButton.getAttribute("data-location-id"))!;

    const { pool } = openDb();
    let qrToken: string;
    try {
      const { rows } = await pool.query<{ qr_token: string }>("select qr_token from location where id = $1", [locationId]);
      qrToken = rows[0].qr_token;
    } finally {
      await pool.end();
    }

    // Telefon kamerası etiketi okuyunca etiketteki adres açılır → o konumun turu
    await page.goto(`/q/${qrToken}`);
    await expect(page).toHaveURL(new RegExp(`/tur/${locationId}$`));
    await expect(page.getByTestId("tour-app")).toHaveAttribute("data-ready", "true");
    await expect(page.getByTestId("location-name")).toHaveText("Merdiven altı");

    const name = `E2E Pil ${uniqueTag()}`;
    const card = await addProduct(page, { ean: uniqueEan(), name, search: "pil", item: "Pil AA" });
    await expect(card.getByTestId("badge-no-date")).toBeVisible();

    // Yıl önceden seçili (gelecek yıl): tarihe dokun (1) → aya dokun (2) = kaydedildi
    let taps = 0;
    await card.getByTestId("lot-date-button").click();
    taps++;
    const drawer = page.getByTestId("date-drawer");
    await expect(drawer).toBeVisible();
    await drawer.getByTestId("month-8").click();
    taps++;
    await expect(drawer).toBeHidden();
    await expect(card.getByTestId("lot-date-button")).toContainText(`${MONTHS[7]} ${THIS_YEAR + 1}`);
    expect(taps).toBeLessThanOrEqual(3);

    // Başka yıl: tarihe dokun (1) → yıl (2) → ay (3)
    taps = 0;
    await card.getByTestId("lot-date-button").click();
    taps++;
    await expect(drawer).toBeVisible();
    await drawer.getByRole("radio", { name: String(THIS_YEAR + 3) }).click();
    taps++;
    await drawer.getByTestId("month-3").click();
    taps++;
    await expect(drawer).toBeHidden();
    await expect(card.getByTestId("lot-date-button")).toContainText(`${MONTHS[2]} ${THIS_YEAR + 3}`);
    expect(taps).toBeLessThanOrEqual(3);

    await waitSynced(page);
    const lotId = (await card.getAttribute("data-lot-id"))!;
    const lot = (await serverLots(page)).get(lotId);
    expect(lot).toMatchObject({ expiresOn: `${THIS_YEAR + 3}-03-31`, datePrecision: "month", locationId });
  });

  test("AC-TOUR-02: çevrimdışı 5 güncelleme kuyruğa alınır, bağlantı gelince sunucuda görünür", async ({ page, context }) => {
    await openTour(page);
    const locationId = await openLocation(page, "Kapalı balkon dolabı");
    const cardA = await addProduct(page, { ean: uniqueEan(), name: `E2E Sardalya ${uniqueTag()}`, search: "konserve", item: "Protein konservesi" });
    const cardB = await addProduct(page, { ean: uniqueEan(), name: `E2E Nohut ${uniqueTag()}`, search: "konserve", item: "Protein konservesi" });
    const lotA = (await cardA.getAttribute("data-lot-id"))!;
    const lotB = (await cardB.getAttribute("data-lot-id"))!;
    await waitSynced(page);

    await context.setOffline(true);
    const status = page.getByTestId("sync-status");
    await expect(status).toHaveAttribute("data-phase", "offline");

    // 1) Doğru  2) tarih  3) + (A)   4) + (B)  5) Burada değil (B)
    await cardA.getByTestId("verify-button").click();
    await expect(cardA.getByTestId("lot-verified")).toBeVisible();
    await cardA.getByTestId("lot-date-button").click();
    await page.getByTestId("date-drawer").getByTestId("month-6").click();
    await expect(page.getByTestId("date-drawer")).toBeHidden();
    await cardA.getByTestId("qty-plus").click();
    await expect(cardA.getByTestId("qty-value")).toContainText("2");
    await cardB.getByTestId("qty-plus").click();
    await expect(cardB.getByTestId("qty-value")).toContainText("2");
    await cardB.getByTestId("lot-more-button").click();
    await page.getByTestId("lot-actions-drawer").getByTestId("action-not-here").click();
    await expect(cardB).toBeHidden();

    await expect(status).toHaveAttribute("data-pending", "5");
    await expect(status).toContainText("Çevrimdışı · 5 değişiklik bekliyor");
    await expect(cardA.getByText("Eşitlenmedi")).toBeVisible();

    // Henüz sunucuda yok
    let server = await serverLots(page);
    expect(server.get(lotA)).toMatchObject({ quantity: 1, expiresOn: null });
    expect(server.get(lotB)).toMatchObject({ quantity: 1, locationId });

    // Bağlantı gelince kuyruk kendiliğinden boşalır
    await context.setOffline(false);
    await waitSynced(page);
    await expect(status).toContainText("Eşitlendi");
    await expect(cardA.getByText("Eşitlenmedi")).toBeHidden();

    server = await serverLots(page);
    expect(server.get(lotA)).toMatchObject({ quantity: 2, expiresOn: `${THIS_YEAR + 1}-06-30`, datePrecision: "month", locationId });
    expect(server.get(lotA)?.lastVerifiedAt).toBeTruthy();
    expect(server.get(lotB)).toMatchObject({ quantity: 2, locationId: null, needsCheck: true });
  });

  test("tanınmayan etiket ve hatalı API istekleri anlaşılır hata verir", async ({ page }) => {
    // Biçimi doğru ama hiçbir hanede olmayan etiket: dostça mesaj (giriş yapılmış kullanıcı)
    await page.goto("/q/BilinmeyenEtiket1234567");
    await expect(page.getByRole("heading", { name: "Etiket tanınmadı" })).toBeVisible();

    const badSync = await page.request.post("/api/sync", { data: { since: "dün", mutations: [] } });
    expect(badSync.status()).toBe(400);
    expect(await badSync.json()).toMatchObject({ code: "invalid_request", issues: [expect.objectContaining({ path: "since" })] });

    const foreignSync = await page.request.post("/api/sync", { data: { householdId: randomUUID(), since: null, mutations: [] } });
    expect(foreignSync.status()).toBe(403);
    expect(await foreignSync.json()).toMatchObject({ code: "not_member" });

    const badEan = await page.request.get("/api/barcode/12ab");
    expect(badEan.status()).toBe(400);
    expect(await badEan.json()).toMatchObject({ code: "invalid_barcode" });

    const foreignEan = await page.request.get(`/api/barcode/8690000000001?hane=${randomUUID()}`);
    expect(foreignEan.status()).toBe(403);
  });
});
