/** iOS'ta klavyeden sonra kısa kalan pencerenin taklidi: alt menü ekranın dibine iner, pencere düzelince geri döner. */
import { expect, test } from "@playwright/test";

test("ana ekrandan açılan uygulamada alt menü klavyeden sonra dipte kalır", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "standalone", { value: true });
  });
  await page.goto("/pano");
  const nav = page.locator(".kiler-main-nav");
  const full = page.viewportSize()!;
  const bottom = async () => {
    const box = await nav.boundingBox();
    return Math.round(box!.y + box!.height);
  };
  await expect.poll(bottom).toBe(full.height);

  await page.setViewportSize({ width: full.width, height: full.height - 300 });
  await expect.poll(bottom).toBe(full.height);

  // Kısa pencerede tam sayfa açılan Kesinti'nin alt çubuğu da dipte durur
  await page.goto("/kesinti");
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--alt-kenar"))).toBe("-300px");

  await page.goto("/pano");
  await page.setViewportSize(full);
  await expect.poll(bottom).toBe(full.height);
});
