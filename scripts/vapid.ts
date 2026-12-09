/**
 * Web Push (VAPID) anahtar çifti üretir ve yazdırır: `pnpm vapid`.
 *
 * Çıktıyı Vercel'de (Project → Settings → Environment Variables) ve yerelde `.env.local` içinde ortam değişkeni
 * olarak tanımlayın. Özel anahtarı depoya işlemeyin ve paylaşmayın. Anahtarı değiştirirseniz mevcut cihaz
 * abonelikleri çalışmaz; kullanıcıların Ayarlar → Bildirimler'den anlık bildirimi yeniden açması gerekir.
 */
import { generateVapidKeys, validateVapidKeys } from "@/lib/push/crypto";

const keys = generateVapidKeys();
if (!validateVapidKeys(keys)) {
  console.error("Anahtar çifti doğrulanamadı; tekrar deneyin.");
  process.exit(1);
}

console.log(
  [
    "# Web Push (VAPID) — Vercel ortam değişkenlerine ve .env.local'a ekleyin. ÖZEL ANAHTARI PAYLAŞMAYIN.",
    `VAPID_PUBLIC_KEY=${keys.publicKey}`,
    `VAPID_PRIVATE_KEY=${keys.privateKey}`,
    "# Push hizmetlerinin size ulaşabileceği adres (mailto: ya da https:)",
    "VAPID_SUBJECT=mailto:siz@alanadi.com",
  ].join("\n"),
);
