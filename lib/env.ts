/** Ortam değişkenlerine tek yerden erişim. */
export const env = {
  appUrl: (process.env.APP_URL ?? process.env.BETTER_AUTH_URL ?? "http://localhost:3000").replace(/\/$/, ""),
  emailFrom: process.env.EMAIL_FROM ?? "Kiler <bildirim@example.com>",
  resendApiKey: process.env.RESEND_API_KEY ?? "",
  cronSecret: process.env.CRON_SECRET ?? "",
  emailActionSecret: process.env.EMAIL_ACTION_SECRET ?? process.env.BETTER_AUTH_SECRET ?? "",
  offUserAgent: process.env.OFF_USER_AGENT ?? "Kiler/0.1",
  defaultTz: process.env.DEFAULT_TZ ?? "Europe/Istanbul",
  isProduction: process.env.NODE_ENV === "production",
};

/** Resend anahtarı yoksa e-postalar gönderilmez; /dev/posta'da görünür. */
export function isDevMailbox(): boolean {
  return !env.resendApiKey;
}

/**
 * /dev/posta görünür mü? Yalnızca Resend anahtarı yokken ve geliştirmede (ya da açıkça DEV_MAILBOX=1 ile).
 * Üretimde anahtarsız bir dağıtımda bile giriş kodları herkese açık bir sayfada görünmemeli.
 */
export function isDevMailboxVisible(): boolean {
  return isDevMailbox() && (!env.isProduction || process.env.DEV_MAILBOX === "1");
}
