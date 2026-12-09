/**
 * Geçici bir kullanıcıyla e-posta koduyla oturum açar, örnek bir hane oluşturur ve oturumu
 * `tests/e2e/.auth/user.json` dosyasına yazar. Diğer testler bu oturumla çalışır.
 */
import { expect, test as setup } from "@playwright/test";
import { eq } from "drizzle-orm";
import { user } from "@/lib/db/schema";
import { todayInTz } from "@/lib/dates";
import { onboardingSchema } from "@/lib/schemas";
import { createHousehold } from "@/lib/services/household";
import { STORAGE_STATE } from "../../playwright.config";
import { E2E_EMAIL_DOMAIN, E2E_EMAIL_PREFIX, openDb, readLatestOtp } from "./helpers";

setup("oturum aç ve örnek hane oluştur", async ({ request, baseURL }) => {
  const email = `${E2E_EMAIL_PREFIX}${Date.now()}${E2E_EMAIL_DOMAIN}`;
  const headers = { origin: baseURL! };

  const send = await request.post("/api/auth/email-otp/send-verification-otp", { data: { email, type: "sign-in" }, headers });
  expect(send.ok(), await send.text()).toBeTruthy();

  const { pool, db } = openDb();
  try {
    const otp = await readLatestOtp(pool, email);
    const signIn = await request.post("/api/auth/sign-in/email-otp", { data: { email, otp }, headers });
    expect(signIn.ok(), await signIn.text()).toBeTruthy();

    const [u] = await db.select({ id: user.id }).from(user).where(eq(user.email, email));
    expect(u, "kullanıcı oluşturulmadı").toBeTruthy();

    const today = todayInTz("Europe/Istanbul");
    await createHousehold(
      db,
      u.id,
      onboardingSchema.parse({
        name: "E2E Evi",
        city: "İstanbul",
        people: [
          { key: "a", nickname: "Yetişkin", birthDate: "1988-05-01", sex: "female" },
          { key: "b", nickname: "Çocuk", birthDate: "2019-03-01", sex: "male" },
        ],
        pets: [],
        home: { floor: "mid", hasBoosterPump: false, heating: "combi", cooking: "gas", balcony: "closed", hasCar: false },
        locations: [{ name: "Mutfak dolabı" }, { name: "Merdiven altı", heated: false }, { name: "Kapalı balkon dolabı", heated: false }],
        plan: { days: 14 },
        createBagPlan: true,
      }),
      today,
    );
  } finally {
    await pool.end();
  }

  await request.storageState({ path: STORAGE_STATE });
});
