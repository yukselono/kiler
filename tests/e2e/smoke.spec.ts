/** Ana ekranlar açılıyor mu (mobil görünüm)? */
import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { eq } from "drizzle-orm";
import { addDays, todayInTz } from "@/lib/dates";
import * as schema from "@/lib/db/schema";
import { openDb, waitForHydration } from "./helpers";
import { splashFile, splashScreens } from "@/lib/splash";

test("pano, plan ve liste açılır", async ({ page }) => {
  await page.goto("/pano");
  await expect(page.getByText("Hazırlık").first()).toBeVisible();

  await page.goto("/plan");
  // Satıra dokununca gerekçe açılır
  const row = page.getByTestId("plan-critical").getByTestId("target-row").first().getByRole("button").first();
  await waitForHydration(row);
  await row.click();
  await expect(page.getByTestId("target-reason").first()).toBeVisible();
  // Kategoriler kapalı gelir; filtreli bağlantıda (bildirim, e-posta) açık
  const category = page.getByTestId("plan-category").first();
  await expect(category).not.toHaveAttribute("open");
  await page.goto("/plan?goster=kritik");
  await expect(category).toHaveAttribute("open");

  await page.goto("/liste");
  await expect(page.getByRole("heading", { name: "Alışveriş listesi" })).toBeVisible();
});

test("manifest ve service worker sunulur", async ({ request }) => {
  const manifest = await request.get("/manifest.webmanifest");
  expect(manifest.ok()).toBeTruthy();
  const m = await manifest.json();
  expect(m.short_name).toBe("Kiler");
  // Ana ekran kısayolları: her birinin kendi simgesi var
  expect(m.shortcuts.map((x: { url: string }) => x.url)).toEqual(["/ara", "/tur", "/envanter/fis", "/kesinti", "/deprem", "/liste", "/envanter"]);
  for (const s of m.shortcuts as { icons: { src: string }[] }[]) {
    const icon = await request.get(s.icons[0].src);
    expect(icon.ok(), s.icons[0].src).toBeTruthy();
    expect(icon.headers()["content-type"]).toContain("image/png");
  }
  // iPhone açılış logosu: her ekran boyu için gerçek boyutta görsel; çevrimdışı önbelleğe girmez
  const html = await (await request.get("/giris")).text();
  expect(html).toContain('name="apple-mobile-web-app-capable"');
  for (const [w, h, dpr] of splashScreens)
    for (const theme of ["light", "dark"] as const) {
      const file = splashFile(w, h, dpr, theme);
      expect(html).toContain(file);
      const png = await (await request.get(file)).body();
      expect([png.readUInt32BE(16), png.readUInt32BE(20)], file).toEqual([w * dpr, h * dpr]);
    }
  const sw = await request.get("/serwist/sw.js");
  expect(await sw.text()).not.toContain("/splash/");
  expect(sw.ok()).toBeTruthy();
  expect(sw.headers()["content-type"]).toContain("javascript");
});

test("panoda tarih çizelgesi: tüketmeye başlanacak ürün görünür ve yenisi listeye eklenir", async ({ page }) => {
  // 300 gün sonra dolan 19 paket: ayda 2 ile yetişir ama başlama zamanı gelmiştir
  const expiresOn = addDays(todayInTz(), 300);
  await page.goto("/envanter/yeni?kalem=kedi-mamasi-kuru&miktar=19");
  await page.getByTestId("lot-save").click();
  await page.waitForURL(/\/envanter\/[0-9a-f-]{36}/);
  const { pool, db } = openDb();
  try {
    await db
      .update(schema.lot)
      .set({ status: "active", quantity: 19, unit: "adet", dateType: "TETT", expiresOn, datePrecision: "day" })
      .where(eq(schema.lot.id, page.url().match(/[0-9a-f-]{36}/)![0]));
  } finally {
    await pool.end();
  }
  await page.goto("/pano");
  const card = page.getByTestId("date-timeline").locator("..");
  await expect(card.getByRole("heading", { name: "Tüketin ve yenileyin" })).toBeVisible();
  const add = card.getByRole("button", { name: /Yenisini listeye ekle: .*mama/i }).first();
  const more = card.getByText(/ürün daha$/);
  if ((await more.count()) && !(await add.isVisible())) await more.click();
  await waitForHydration(add);
  await add.click();
  await expect(page.getByText(/Alışveriş listesine eklendi|Zaten listede/).first()).toBeVisible();
});

test("ürün sayfasından tüketim hızı değişir, tahmine döner; bildirim üzerinde beklenince de kapanır", async ({ page }) => {
  await page.goto("/envanter/yeni?kalem=tuz&miktar=2");
  await page.getByTestId("lot-save").click();
  await page.waitForURL(/\/envanter\/[0-9a-f-]{36}/);
  const { pool, db } = openDb();
  try {
    await db
      .update(schema.lot)
      .set({ quantity: 2, unit: "paket", dateType: "TETT", expiresOn: addDays(todayInTz(), 900), datePrecision: "day" })
      .where(eq(schema.lot.id, page.url().match(/[0-9a-f-]{36}/)![0]));
  } finally {
    await pool.end();
  }
  await page.reload();
  const card = page.getByTestId("use-pace");
  await expect(card.getByText("Evinize göre tahmin")).toBeVisible();
  const start = await card.getByText(/^Kullanmaya başlama/).textContent();
  const edit = card.getByRole("button", { name: "Değiştir" });
  await waitForHydration(edit);
  await edit.click();
  await page.getByLabel("Ayda tüketilen (paket)").fill("0");
  await page.getByRole("button", { name: "Kaydet" }).click();
  await expect(page.getByText("Sıfırdan büyük bir sayı girin.")).toBeVisible();
  await page.getByLabel("Ayda tüketilen (paket)").fill("1,5");
  await page.getByRole("button", { name: "Kaydet" }).click();
  await expect(card.getByText("Ayda 1,5 paket")).toBeVisible();
  await expect(card.getByText("Sizin girdiğiniz hız")).toBeVisible();
  await expect(card.getByText(start!)).toBeHidden();

  await edit.click();
  await page.getByRole("button", { name: "Tahmine dön" }).click();
  await expect(card.getByText(start!)).toBeVisible();
  const done = page.locator("[data-sonner-toast]").filter({ hasText: "Tahmine dönüldü." });
  await done.hover();
  await expect(done).toBeHidden({ timeout: 15_000 });
});

test("QR etiketleri ve kağıt yedekler PDF olarak iner", async ({ page }) => {
  for (const url of ["/api/labels", "/api/yazdir?tur=envanter", "/api/yazdir?tur=canta", "/api/yazdir?tur=aile-karti"]) {
    const res = await page.request.get(url);
    expect(res.status(), url).toBe(200);
    expect(res.headers()["content-type"], url).toBe("application/pdf");
    expect((await res.body()).subarray(0, 5).toString("latin1"), url).toBe("%PDF-");
  }
});

test("derlemenin dışında kalan paketler Vercel'de de yüklenir", () => {
  test.skip(!process.env.CI, "Yalnızca derlenmiş uygulamada");
  // Vercel `require` ile ES modülü yüklemez, yerel Node 24 yükler: PDF kütüphanesi bu yüzden yalnızca canlıda bozuktu.
  const script = `
    const fs = require("node:fs"), root = process.cwd() + "/.next/node_modules/";
    const names = fs.readdirSync(root).flatMap((n) => (n[0] === "@" ? fs.readdirSync(root + n).map((m) => n + "/" + m) : [n]));
    const failed = names.filter((n) => { try { require(root + n); } catch (e) { return e.code === "ERR_REQUIRE_ESM"; } });
    console.log(JSON.stringify({ count: names.length, failed }));`;
  const out = JSON.parse(execFileSync(process.execPath, ["--no-experimental-require-module", "-e", script], { encoding: "utf8" }));
  expect(out.count).toBeGreaterThan(0);
  expect(out.failed).toEqual([]);
});
