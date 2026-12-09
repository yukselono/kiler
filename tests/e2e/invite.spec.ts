/** Paylaşım (SPEC §5.12): sahip e-postayla davet eder, davetli giriş yapıp katılır, rolü düzenleyici olur. */
import { devices, expect, test } from "@playwright/test";
import { E2E_EMAIL_DOMAIN, E2E_EMAIL_PREFIX, openDb, readLatestOtp, waitForHydration } from "./helpers";

/** `browser.newContext()` projenin oturum dosyasını da devralır; davetli için boş oturum. */
const NO_SESSION = { cookies: [], origins: [] };

test("davet: bağlantı → giriş → kabul → düzenleyici üye", async ({ page, browser, baseURL }) => {
  const invitee = `${E2E_EMAIL_PREFIX}davet-${Date.now()}${E2E_EMAIL_DOMAIN}`;

  await page.goto("/ayarlar/uyeler");
  await waitForHydration(page.getByLabel("E-posta adresi"));
  await page.getByLabel("E-posta adresi").fill(invitee);
  await page.getByRole("radiogroup", { name: "Rol" }).getByRole("radio", { name: /Düzenleyici/ }).click();
  await page.getByRole("button", { name: "Davet gönder" }).click();
  const link = page.getByLabel("Davet bağlantısı");
  await expect(link).toBeVisible();
  const invitePath = new URL((await link.textContent())!.trim()).pathname;
  expect(invitePath).toMatch(/^\/davet\/[A-Za-z0-9_-]{20,}$/);

  // Davetli: oturumu olmayan ayrı bir tarayıcı.
  const ctx = await browser.newContext({ ...devices["Pixel 7"], baseURL, storageState: NO_SESSION });
  const guest = await ctx.newPage();
  const { pool } = openDb();
  try {
    await guest.goto(invitePath);
    await expect(guest).toHaveURL(/\/giris\?next=%2Fdavet%2F/);
    await waitForHydration(guest.getByLabel("E-posta", { exact: true }));
    await guest.getByLabel("E-posta", { exact: true }).fill(invitee);
    await guest.getByRole("button", { name: "Giriş kodu gönder" }).click();
    await guest.getByLabel(`${invitee} adresine gelen kod`).fill(await readLatestOtp(pool, invitee));
    await guest.getByRole("button", { name: "Giriş yap" }).click();

    await expect(guest).toHaveURL(new RegExp(`${invitePath}$`));
    await expect(guest.getByText("E2E Evi").first()).toBeVisible();
    await waitForHydration(guest.getByRole("button", { name: "Daveti kabul et" }));
    await guest.getByRole("button", { name: "Daveti kabul et" }).click();
    await expect(guest).toHaveURL(/\/pano/);

    const { rows } = await pool.query<{ role: string }>(
      `select m.role from membership m join "user" u on u.id = m.user_id where u.email = $1`,
      [invitee],
    );
    expect(rows).toEqual([{ role: "editor" }]);

    // Bağlantı tek kullanımlık: aynı kişi tekrar açınca yalnızca haneye geçiş sunulur.
    await guest.goto(invitePath);
    await expect(guest.getByRole("button", { name: "Haneye git" })).toBeVisible();
  } finally {
    await pool.end();
    await ctx.close();
  }

  await page.goto("/ayarlar/uyeler");
  await expect(page.getByText(invitee)).toBeVisible();
});

test("giriş sonrası yönlendirme başka siteye gitmez", async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ baseURL, storageState: NO_SESSION });
  const guest = await ctx.newPage();
  const email = `${E2E_EMAIL_PREFIX}yonlendirme-${Date.now()}${E2E_EMAIL_DOMAIN}`;
  const { pool } = openDb();
  try {
    await guest.goto(`/giris?next=${encodeURIComponent("/\\evil.example/x")}`);
    await waitForHydration(guest.getByLabel("E-posta", { exact: true }));
    await guest.getByLabel("E-posta", { exact: true }).fill(email);
    await guest.getByRole("button", { name: "Giriş kodu gönder" }).click();
    await guest.getByLabel(`${email} adresine gelen kod`).fill(await readLatestOtp(pool, email));
    await guest.getByRole("button", { name: "Giriş yap" }).click();
    // Hanesi olmayan yeni kullanıcı /pano'dan kuruluma yönlenir; önemli olan aynı sitede kalması.
    await expect(guest).toHaveURL(/^http:\/\/localhost:\d+\/(pano|kurulum)/);
  } finally {
    await pool.end();
    await ctx.close();
  }
});
