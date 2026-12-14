/**
 * Panodaki "+" menüsü ve stoğa giren ürünün alışveriş listesinde işaretlenmesi (SPEC §5.6) — "E2E Evi" ile.
 * Fotoğraf okuma yapay zekâya gönderilmez: /api/urun-oku yanıtı testte verilir.
 */
import path from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { waitForHydration } from "./helpers";

async function openMenu(page: Page) {
  await page.goto("/pano");
  const button = page.getByTestId("quick-add");
  await waitForHydration(button);
  await button.click();
  const menu = page.getByTestId("quick-add-menu");
  await expect(menu.getByText("Ne yapmak istiyorsunuz?")).toBeVisible();
  return menu;
}

/** Menüden listeye gidip elle bir satır ekler. */
async function addToList(page: Page, title: string, quantity: number) {
  const menu = await openMenu(page);
  await menu.getByRole("link", { name: /Alışveriş listesine ekle/ }).click();
  const dialog = page.getByRole("dialog").filter({ hasText: "Listeye ekle" });
  await expect(dialog).toBeVisible();
  await expect(page).toHaveURL(/\/liste$/);
  await dialog.getByLabel("Ne alınacak?").fill(title);
  await dialog.getByLabel("Miktar").fill(String(quantity));
  await dialog.getByRole("button", { name: "Ekle", exact: true }).click();
  await expect(openRow(page, title)).toBeVisible();
}

const openRow = (page: Page, title: string) => page.getByTestId("list-item").filter({ hasText: title });
const navLink = (page: Page, name: string) => page.getByRole("navigation").getByRole("link", { name, exact: true });

test.describe("Hızlı ekleme menüsü", () => {
  test("seçenekler ilgili formu bir kez açar", async ({ page }) => {
    let menu = await openMenu(page);
    await menu.getByRole("link", { name: /Sipariş ekle/ }).click();
    await expect(page.getByRole("dialog").filter({ hasText: "Yeni sipariş" })).toBeVisible();
    await expect(page).toHaveURL(/\/siparisler$/);
    await page.reload();
    await waitForHydration(page.getByRole("button", { name: "Sipariş ekle" }).first());
    await expect(page.getByRole("dialog")).toHaveCount(0);

    menu = await openMenu(page);
    await menu.getByTestId("quick-barkod").click();
    await expect(menu.getByText("Nereye koyuyorsunuz?")).toBeVisible();
    await menu.getByRole("button", { name: "Geri" }).click();
    await expect(menu.getByText("Ne yapmak istiyorsunuz?")).toBeVisible();
    await menu.getByTestId("quick-barkod").click();
    await menu.getByTestId("quick-location").filter({ hasText: "Merdiven altı" }).click();
    await expect(page.getByTestId("add-product").getByTestId("ean-input")).toBeVisible();
    await expect(page.getByTestId("add-product")).toContainText("Merdiven altı");
    await expect(page).toHaveURL(/\/tur\/[0-9a-f-]+$/);
  });

  test("fotoğraftan eklenen ürün listede işaretlenir; Geri al satırı açar", async ({ page }) => {
    await addToList(page, "ton balığı", 1);

    const menu = await openMenu(page);
    const photo = menu.getByTestId("quick-foto");
    test.skip((await photo.count()) === 0, "Fotoğraf okuma kapalı (ANTHROPIC_API_KEY yok).");
    await page.route("**/api/urun-oku", (route) =>
      route.fulfill({
        json: {
          reading: {
            isProduct: true,
            name: "Zeytinyağlı Ton Balığı",
            brand: "Dardanel",
            barcode: null,
            packSize: 160,
            packUnit: "g",
            kcalPerPack: 300,
            date: null,
            catalogItemId: null,
            note: null,
          },
          remaining: 10,
        },
      }),
    );
    await photo.click();
    await menu.getByTestId("quick-location").filter({ hasText: "Mutfak dolabı" }).click();
    const add = page.getByTestId("add-product");
    await add.getByTestId("photo-input").setInputFiles(path.join(process.cwd(), "app/apple-icon.png"));
    await add.getByTestId("photo-read").click();
    await expect(add.getByTestId("product-name-input")).toHaveValue("Zeytinyağlı Ton Balığı");
    await add.getByTestId("catalog-search").fill("konserve");
    await add.getByTestId("catalog-option").filter({ hasText: "Protein konservesi" }).first().click();
    await add.getByTestId("add-save").click();
    await expect(add).toBeHidden();

    const toast = page.getByText("Alışveriş listesinde işaretlendi: ton balığı.");
    await expect(toast).toBeVisible();
    await navLink(page, "Liste").click();
    await expect(page.getByRole("checkbox", { name: "ton balığı alınmadı olarak işaretle" })).toBeVisible();
    await expect(openRow(page, "ton balığı")).toHaveCount(0);

    await page.locator("[data-sonner-toast]").filter({ hasText: "ton balığı" }).getByRole("button", { name: "Geri al" }).click();
    await expect(openRow(page, "ton balığı")).toBeVisible();
  });

  test("barkodla eklenen miktar azsa satır kalan miktarla açık kalır", async ({ page }) => {
    await addToList(page, "Pil AA", 6);
    const menu = await openMenu(page);
    await menu.getByTestId("quick-barkod").click();
    await menu.getByTestId("quick-location").filter({ hasText: "Mutfak dolabı" }).click();
    const add = page.getByTestId("add-product");
    await add.getByRole("button", { name: /Barkodsuz ekle/ }).click();
    await add.getByTestId("catalog-search").fill("pil");
    await add.getByTestId("catalog-option").filter({ hasText: "Pil AA" }).first().click();
    const added = Number((await add.getByTestId("add-qty").innerText()).match(/\d+/)![0]);
    expect(added).toBeLessThan(6);
    await add.getByTestId("add-save").click();
    await expect(page.getByText(`Listede kalan: Pil AA (${6 - added} adet).`)).toBeVisible();
    await navLink(page, "Liste").click();
    await expect(openRow(page, "Pil AA")).toContainText(`${6 - added} adet`);
  });

  test("envanter başlıklarında kategori simgesi var", async ({ page }) => {
    await page.goto("/envanter");
    const headings = page.locator("main div.sticky > h2");
    await expect(headings.first()).toBeVisible();
    expect(await headings.locator("svg").count()).toBe(await headings.count());
  });
});
