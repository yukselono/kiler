/** Alışveriş listesinde tik atılan kalemin stoğa geçmesi ve geçmiş alışverişler (SPEC §5.6) — "E2E Evi" ile. */
import { expect, type Page, test } from "@playwright/test";
import { waitForHydration } from "./helpers";

async function addByHand(page: Page, title: string) {
  await page.goto("/liste");
  const button = page.getByRole("button", { name: "Elle ekle" });
  await waitForHydration(button);
  await button.click();
  const dialog = page.getByRole("dialog").filter({ hasText: "Listeye ekle" });
  await dialog.getByLabel("Ne alınacak?").fill(title);
  await dialog.getByRole("button", { name: "Ekle", exact: true }).click();
  await expect(page.getByTestId("list-item").filter({ hasText: title })).toBeVisible();
}

const tick = (page: Page, title: string) => page.getByRole("checkbox", { name: `${title} alındı`, exact: true }).click();
const toastFor = (page: Page, title: string) => page.locator("[data-sonner-toast]").filter({ hasText: `“${title}” alındı.` });
const boughtRow = (page: Page, title: string) => page.getByTestId("list-bought").getByTestId("done-item").filter({ hasText: title });

test.describe("Alınan kalem", () => {
  test("tik atınca bildirimden stoğa eklenir, geçmişe geçer ve envanterde görünür", async ({ page }) => {
    await addByHand(page, "düdük");
    await tick(page, "düdük");
    await expect(toastFor(page, "düdük")).toContainText("Alınanlar bölümüne taşındı.");
    await toastFor(page, "düdük").getByRole("button", { name: "Stoğa ekle" }).click();

    // Elle yazılan adın anlattığı katalog kalemi seçili gelir
    const drawer = page.getByRole("dialog").filter({ hasText: "Stoğa ekle: düdük" });
    await expect(drawer.getByTestId("catalog-picker")).toContainText("Düdük");
    await drawer.getByRole("button", { name: "Artır" }).click();
    await drawer.getByTestId("stock-save").click();
    await expect(page.getByText("Düdük stoğa eklendi.")).toBeVisible();
    await expect(drawer).toBeHidden();

    await expect(boughtRow(page, "düdük")).toHaveCount(0);
    const history = page.getByTestId("list-history");
    await history.getByText(/^Geçmiş alışverişler \(\d+\)$/).click();
    await expect(history.getByTestId("done-item").filter({ hasText: "düdük" })).toContainText("Stokta");

    await page.goto("/envanter");
    await expect(page.getByRole("main").getByText("Düdük", { exact: true }).first()).toBeVisible();
  });

  test("katalogda karşılığı olmayan satırda kalem sorulur; Temizle geçmişi silmez", async ({ page }) => {
    await addByHand(page, "kırmızı şey");
    await tick(page, "kırmızı şey");
    await boughtRow(page, "kırmızı şey").getByRole("button", { name: "kırmızı şey: stoğa ekle" }).click();
    const drawer = page.getByRole("dialog").filter({ hasText: "Stoğa ekle: kırmızı şey" });
    await expect(drawer).toContainText("Envanterde hangi kaleme ekleneceğini seçin.");
    await expect(drawer.getByTestId("stock-save")).toHaveCount(0);
    await drawer.getByTestId("catalog-picker").click();
    await page.getByTestId("catalog-picker-search").fill("kafa lambası");
    await page.getByRole("option", { name: /Kafa lambası/ }).click();
    await drawer.getByTestId("stock-save").click();
    await expect(page.getByText("Kafa lambası stoğa eklendi.")).toBeVisible();

    await addByHand(page, "ekmek");
    await tick(page, "ekmek");
    await expect(boughtRow(page, "ekmek")).toBeVisible();
    await page.getByTestId("list-bought").getByRole("button", { name: "Temizle" }).click();
    await page.getByRole("button", { name: "Listeden sil" }).click();
    await expect(page.getByTestId("list-bought")).toHaveCount(0);
    const history = page.getByTestId("list-history");
    await history.getByText(/^Geçmiş alışverişler/).click();
    await expect(history.getByTestId("done-item").filter({ hasText: "kırmızı şey" })).toBeVisible();
    await expect(history.getByTestId("done-item").filter({ hasText: "ekmek" })).toHaveCount(0);
  });

  test("listeden verilen siparişte elle yazılan satır teslim alınınca stoğa girer", async ({ page }) => {
    await addByHand(page, "radyo pilli");
    await page.getByTestId("store-menu").last().click();
    await page.getByRole("menuitem", { name: "Sipariş verdim" }).click();
    const order = page.getByRole("dialog").filter({ hasText: "Sipariş verdim" });
    await order.getByLabel("Site / mağaza").fill("E2E Market");
    await order.getByRole("button", { name: "Siparişi kaydet" }).click();
    await expect(boughtRow(page, "radyo pilli")).toContainText("Sipariş: E2E Market");

    await page.goto("/siparisler");
    const line = page.getByTestId("order-card").filter({ hasText: "E2E Market" }).getByTestId("order-line").filter({ hasText: "radyo pilli" });
    await waitForHydration(line.getByTestId("receive-line"));
    await line.getByTestId("receive-line").click();
    const drawer = page.getByRole("dialog").filter({ hasText: "Teslim alındı: radyo pilli" });
    await expect(drawer.getByRole("button", { name: "Stoğa eklemeden teslim al" })).toBeVisible();
    await drawer.getByTestId("catalog-picker").click();
    await page.getByTestId("catalog-picker-search").fill("radyo");
    await page.getByRole("option", { name: /FM radyo/ }).click();
    await drawer.getByTestId("stock-save").click();
    await expect(page.getByText("Pilli / dinamolu FM radyo stoğa eklendi; satır teslim alındı.")).toBeVisible();

    // Listedeki satır da stoğa girmiş sayılır: ikinci kez eklenmesi önerilmez
    await page.goto("/liste");
    await expect(boughtRow(page, "radyo pilli")).toHaveCount(0);
    const history = page.getByTestId("list-history");
    await waitForHydration(history);
    await history.getByText(/^Geçmiş alışverişler/).click();
    await expect(history.getByTestId("done-item").filter({ hasText: "radyo pilli" })).toContainText("Stokta");
  });

  test("siparişe dönüşen kalem listeden stoğa eklenince sipariş de teslim alınır", async ({ page }) => {
    await addByHand(page, "iş eldiveni");
    await page.getByTestId("store-menu").last().click();
    await page.getByRole("menuitem", { name: "Sipariş verdim" }).click();
    const order = page.getByRole("dialog").filter({ hasText: "Sipariş verdim" });
    await order.getByLabel("Site / mağaza").fill("Eldiven Evi");
    await order.getByRole("button", { name: "Siparişi kaydet" }).click();
    await boughtRow(page, "iş eldiveni").getByRole("button", { name: "iş eldiveni: stoğa ekle" }).click();
    const drawer = page.getByRole("dialog").filter({ hasText: "Stoğa ekle: iş eldiveni" });
    await expect(drawer.getByTestId("catalog-picker")).toContainText("İş eldiveni");
    await drawer.getByTestId("stock-save").click();
    await expect(page.getByText("İş eldiveni stoğa eklendi; sipariş satırı da teslim alındı.")).toBeVisible();

    await page.goto("/siparisler");
    const past = page.getByText(/^Geçmiş siparişler/);
    await waitForHydration(past);
    await past.click();
    const card = page.locator("details").getByTestId("order-card").filter({ hasText: "Eldiven Evi" });
    await expect(card).toContainText("Geldi");
    await expect(card.getByTestId("receive-line")).toHaveCount(0);
  });

  test("envanterde karşılığı olmayan sipariş satırı stoğa eklenmeden teslim alınır", async ({ page }) => {
    await page.goto("/siparisler?ekle=1");
    const form = page.getByRole("dialog").filter({ hasText: "Yeni sipariş" });
    await form.getByLabel("Site / mağaza").fill("Kargo AŞ");
    await form.getByLabel("Ürün").fill("hediye paketi");
    await form.getByRole("button", { name: "Kaydet" }).click();
    const card = page.getByTestId("order-card").filter({ hasText: "Kargo AŞ" });
    await card.getByTestId("receive-line").click();
    await page.getByRole("dialog").getByRole("button", { name: "Stoğa eklemeden teslim al" }).click();
    await expect(page.getByText("Teslim alındı.", { exact: true })).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.getByText(/^Geçmiş siparişler/).click();
    await expect(card).toContainText("Geldi");
  });

  test("geçmiş siparişler bölümü boşken de görünür", async ({ page }) => {
    await page.goto("/siparisler");
    await expect(page.getByText(/^Geçmiş siparişler \(\d+\)$/)).toBeVisible();
  });
});
