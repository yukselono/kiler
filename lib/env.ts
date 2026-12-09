/**
 * Ortam değişkenlerine tek yerden erişim ve doğrulama.
 *
 * Değerler her erişimde `process.env`'den okunur (getter): testler ve betikler ortamı içe aktarmadan sonra da
 * değiştirebilir. Üretim dağıtımı = `VERCEL_ENV === "production"` (önizleme dağıtımları ve `next start` değil).
 */
import { z } from "zod";

type EnvSource = Record<string, string | undefined>;

const read = (name: string) => {
  const v = process.env[name];
  return v === undefined || v.trim() === "" ? undefined : v;
};

export const env = {
  get appUrl() {
    return (read("APP_URL") ?? read("BETTER_AUTH_URL") ?? "http://localhost:3000").replace(/\/$/, "");
  },
  get emailFrom() {
    return read("EMAIL_FROM") ?? "Kiler <bildirim@example.com>";
  },
  /** Yanıtların gideceği adres (gönderen alan adında MX kaydı yoksa yanıtlar geri döner). Boşsa başlık eklenmez. */
  get emailReplyTo() {
    return read("EMAIL_REPLY_TO") ?? "";
  },
  get resendApiKey() {
    return read("RESEND_API_KEY") ?? "";
  },
  /** Resend webhook imza anahtarı (whsec_…). Boşsa webhook her isteği reddeder. */
  get resendWebhookSecret() {
    return read("RESEND_WEBHOOK_SECRET") ?? "";
  },
  get cronSecret() {
    return read("CRON_SECRET") ?? "";
  },
  /** E-posta düğmelerinin HMAC anahtarı; yoksa BETTER_AUTH_SECRET (bkz. emailActionKey). */
  get emailActionSecret() {
    return read("EMAIL_ACTION_SECRET") ?? read("BETTER_AUTH_SECRET") ?? "";
  },
  /** Günlük iş hata verirse kısa uyarı e-postasının gideceği adres. Boşsa gönderilmez. */
  get adminEmail() {
    return read("ADMIN_EMAIL") ?? "";
  },
  get offUserAgent() {
    return read("OFF_USER_AGENT") ?? "Kiler/0.1";
  },
  get defaultTz() {
    return read("DEFAULT_TZ") ?? "Europe/Istanbul";
  },
  /** Web Push (VAPID) genel anahtarı, base64url (`pnpm vapid`). Boşsa anlık bildirimler kapalı. */
  get vapidPublicKey() {
    return read("VAPID_PUBLIC_KEY") ?? "";
  },
  /** Web Push (VAPID) özel anahtarı, base64url. Asla istemciye gönderilmez. */
  get vapidPrivateKey() {
    return read("VAPID_PRIVATE_KEY") ?? "";
  },
  /** VAPID iletişim adresi: "mailto:…" ya da "https://…" (push hizmeti sorun olursa ulaşabilsin). */
  get vapidSubject() {
    return read("VAPID_SUBJECT") ?? "";
  },
  get isProduction() {
    return process.env.NODE_ENV === "production";
  },
};

/** Vercel üretim dağıtımı mı? (Önizleme, yerel `next start` ve CI derlemesi değildir.) */
export function isProductionDeployment(source: EnvSource = process.env): boolean {
  return source.VERCEL_ENV === "production";
}

/** Resend anahtarı yoksa e-postalar gönderilmez; /dev/posta'da görünür. Üretim dağıtımında asla. */
export function isDevMailbox(): boolean {
  return !env.resendApiKey && !isProductionDeployment();
}

/**
 * /dev/posta görünür mü? Yalnızca geliştirici posta kutusu etkinken ve geliştirmede (ya da üretim dışı bir
 * `next start`'ta açıkça DEV_MAILBOX=1 ile). Üretim dağıtımında DEV_MAILBOX ne olursa olsun kapalıdır.
 */
export function isDevMailboxVisible(): boolean {
  if (isProductionDeployment()) return false;
  return isDevMailbox() && (!env.isProduction || process.env.DEV_MAILBOX === "1");
}

/** Geliştirme/test için sabit anahtar: üretim dağıtımında asla kullanılmaz (bkz. emailActionKey). */
const DEV_ACTION_KEY = "kiler-yalnizca-gelistirme-anahtari";
let warnedDevKey = false;

/**
 * E-posta düğmesi belirteçlerinin HMAC anahtarı. Üretim dağıtımında anahtar yoksa hata fırlatır (düz SHA-256'ya
 * sessizce düşülmez); geliştirmede sabit bir geliştirme anahtarı kullanılır ve bir kez uyarılır.
 */
export function emailActionKey(): string {
  const key = env.emailActionSecret;
  if (key) return key;
  if (isProductionDeployment()) {
    throw new Error("EMAIL_ACTION_SECRET (ya da BETTER_AUTH_SECRET) tanımlı değil; e-posta düğmeleri imzalanamaz.");
  }
  if (!warnedDevKey && process.env.NODE_ENV !== "test") {
    warnedDevKey = true;
    console.warn("[env] EMAIL_ACTION_SECRET tanımlı değil: e-posta düğmeleri geliştirme anahtarıyla imzalanıyor.");
  }
  return DEV_ACTION_KEY;
}

/* ------------------------------------------------------------------ */
/* Doğrulama                                                           */
/* ------------------------------------------------------------------ */

const httpsUrl = z.url({ protocol: /^https$/ });
const emailOrNamed = z
  .string()
  .refine((v) => z.email().safeParse(v.match(/<([^>]+)>\s*$/)?.[1] ?? v.trim()).success, "e-posta adresi değil");

/** Üretim dağıtımında zorunlu değişkenler ve biçimleri. */
const REQUIRED_IN_PRODUCTION: Record<string, z.ZodType<string>> = {
  DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\//, "postgres:// ile başlamalı"),
  BETTER_AUTH_SECRET: z.string().min(32, "en az 32 karakter"),
  EMAIL_ACTION_SECRET: z.string().min(16, "en az 16 karakter"),
  CRON_SECRET: z.string().min(16, "en az 16 karakter"),
  RESEND_API_KEY: z.string().min(1),
  EMAIL_FROM: emailOrNamed,
};

/** Her ortamda isteğe bağlı; tanımlıysa biçimi doğrulanır. */
const OPTIONAL: Record<string, z.ZodType<string>> = {
  EMAIL_REPLY_TO: emailOrNamed,
  ADMIN_EMAIL: z.email(),
  RESEND_WEBHOOK_SECRET: z.string().regex(/^whsec_[A-Za-z0-9+/=]+$/, "whsec_<base64> biçiminde olmalı"),
  DATABASE_STATEMENT_TIMEOUT_MS: z.string().regex(/^\d+$/, "milisaniye (tam sayı)"),
  VAPID_PUBLIC_KEY: z.string().regex(/^[A-Za-z0-9_-]{86,87}=?$/, "base64url, 65 bayt (pnpm vapid)"),
  VAPID_PRIVATE_KEY: z.string().regex(/^[A-Za-z0-9_-]{42,43}=?$/, "base64url, 32 bayt (pnpm vapid)"),
  VAPID_SUBJECT: z.string().regex(/^(mailto:\S+@\S+|https:\/\/\S+)$/, "mailto: ya da https: ile başlamalı"),
};

export interface EnvReport {
  production: boolean;
  /** Tanımlı olmayan zorunlu değişkenlerin adları */
  missing: string[];
  /** Biçimi hatalı değişkenlerin adları (değerler asla raporlanmaz) */
  invalid: string[];
}

/** Ortamı doğrular; yalnızca değişken adlarını döndürür. Hiçbir zaman hata fırlatmaz. */
export function validateEnv(source: EnvSource = process.env): EnvReport {
  const production = isProductionDeployment(source);
  const missing: string[] = [];
  const invalid: string[] = [];
  const get = (name: string) => {
    const v = source[name];
    return v === undefined || v.trim() === "" ? undefined : v;
  };
  const check = (name: string, schema: z.ZodType<string>, required: boolean) => {
    const v = get(name);
    if (v === undefined) {
      if (required) missing.push(name);
      return;
    }
    if (!schema.safeParse(v).success) invalid.push(name);
  };

  if (production) {
    for (const [name, schema] of Object.entries(REQUIRED_IN_PRODUCTION)) check(name, schema, true);
    // Uygulama adresi: APP_URL ya da BETTER_AUTH_URL; tanımlı olanlar https olmalı.
    if (!get("APP_URL") && !get("BETTER_AUTH_URL")) missing.push("APP_URL");
    for (const name of ["APP_URL", "BETTER_AUTH_URL"]) check(name, httpsUrl, false);
  }
  for (const [name, schema] of Object.entries(OPTIONAL)) check(name, schema, false);
  return { production, missing, invalid };
}

/**
 * Çalışma zamanında (instrumentation `register`) bir kez çağrılır: eksik/hatalı değişken varsa adlarını tek satırda
 * yazar. `next build` sırasında (CI sahte değerlerle derler) hiçbir şey yapmaz ve asla hata fırlatmaz.
 */
export function reportEnvProblems(source: EnvSource = process.env, log: (msg: string) => void = console.error): EnvReport | null {
  if (source.NEXT_PHASE === "phase-production-build") return null;
  const report = validateEnv(source);
  if (report.missing.length || report.invalid.length) {
    const parts = [
      report.missing.length ? `eksik: ${report.missing.join(", ")}` : null,
      report.invalid.length ? `hatalı biçim: ${report.invalid.join(", ")}` : null,
    ].filter(Boolean);
    log(`[env] Ortam değişkenleri sorunlu (${report.production ? "üretim" : "geliştirme"}) — ${parts.join("; ")}. Değerler yazdırılmaz; bkz. .env.example`);
  }
  return report;
}
