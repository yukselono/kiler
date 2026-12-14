/**
 * Web Push gönderimi (RFC 8030): şifreli yük + VAPID ile push hizmetine tek POST. Veritabanına bağlı değildir.
 *
 * - Anahtarlar ortamdan okunur (VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT); eksik ya da geçersizse push
 *   kapalıdır (`pushConfig()` null) ve arayüz bunu söyler.
 * - Yük JSON'dur ve `MAX_PAYLOAD_BYTES` ile sınırlıdır (metin kısaltılır); TTL ve aciliyet başlıkla gönderilir.
 * - Uç nokta yalnızca bilinen push hizmetlerinden biri olabilir (sunucu rastgele adrese istek atmasın).
 */
import { env } from "@/lib/env";
import { b64urlDecode, encryptPayload, isUncompressedP256, validateVapidKeys, vapidAuthorization, type VapidKeys } from "./crypto";

export interface PushConfig {
  keys: VapidKeys;
  subject: string;
}

let cachedConfig: { source: string; config: PushConfig | null } | null = null;

/** Push yapılandırması; anahtarlar eksik/geçersizse null. Değerler asla günlüğe yazılmaz. */
export function pushConfig(): PushConfig | null {
  const publicKey = env.vapidPublicKey.trim();
  const privateKey = env.vapidPrivateKey.trim();
  const subject = env.vapidSubject.trim();
  const source = `${publicKey}|${privateKey}|${subject}`;
  if (cachedConfig?.source === source) return cachedConfig.config;
  let config: PushConfig | null = null;
  if (publicKey && privateKey && /^(mailto:\S+@\S+|https:\/\/\S+)$/.test(subject)) {
    const keys = { publicKey: publicKey.replace(/=+$/, ""), privateKey: privateKey.replace(/=+$/, "") };
    if (validateVapidKeys(keys)) config = { keys, subject };
  }
  cachedConfig = { source, config };
  return config;
}

/** İstemcinin `applicationServerKey` olarak kullandığı genel anahtar; push kapalıysa null. */
export function pushPublicKey(): string | null {
  return pushConfig()?.keys.publicKey ?? null;
}

/* ------------------------------------------------------------------ */
/* Uç nokta ve abonelik doğrulaması                                    */
/* ------------------------------------------------------------------ */

/** Bilinen push hizmetleri: Google FCM (Chrome, Edge Android, Samsung, Opera), Apple, Mozilla, Microsoft (WNS). */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^android\.googleapis\.com$/, /^([a-z0-9-]+\.)*push\.apple\.com$/, /^([a-z0-9-]+\.)*push\.services\.mozilla\.com$/, /^[a-z0-9-]+\.notify\.windows\.com$/];

export function isAllowedPushEndpoint(endpoint: string): boolean {
  try {
    const u = new URL(endpoint);
    return u.protocol === "https:" && !u.username && !u.password && (u.port === "" || u.port === "443") && PUSH_HOSTS.some((r) => r.test(u.hostname));
  } catch {
    return false;
  }
}

/** Abonelik anahtarları biçimce geçerli mi (p256dh 65 bayt P-256, auth 16 bayt)? */
export function isValidSubscriptionKeys(p256dh: string, auth: string): boolean {
  try {
    return isUncompressedP256(b64urlDecode(p256dh)) && b64urlDecode(auth).length === 16;
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* Yük                                                                 */
/* ------------------------------------------------------------------ */

/** Service worker'ın okuduğu yük (app/sw.ts). */
export interface PushMessage {
  title: string;
  body: string;
  /** Aynı etiketli bildirim öncekinin yerine geçer (tekilleştirme) */
  tag: string;
  /** Tıklanınca açılacak uygulama içi yol ("/uyarilar") */
  url: string;
  /** Uygulama simgesindeki rozet: hanenin açık önemli (anlık) uyarı sayısı; verilmezse rozete dokunulmaz */
  badge?: number;
}

/** Şifrelenmeden önceki en büyük JSON boyutu (bayt). Push hizmetleri ~4 KB kabul eder; pay bırakılır. */
export const MAX_PAYLOAD_BYTES = 3000;
/** Push hizmetinin teslim edilemeyen mesajı tutacağı süre (saniye): bir gün sonra anlamı kalmaz. */
export const PUSH_TTL_SECONDS = 24 * 3600;

const byteLength = (s: string) => Buffer.byteLength(s, "utf8");

function truncate(s: string, max: number): string {
  const chars = [...s];
  return chars.length <= max ? s : `${chars.slice(0, Math.max(0, max - 1)).join("")}…`;
}

/** Yükü JSON'a çevirir; sınırı aşarsa önce gövdeyi, sonra başlığı kısaltır. Yalnızca uygulama içi yollar. */
export function encodePushMessage(msg: PushMessage, maxBytes = MAX_PAYLOAD_BYTES): string {
  const url = msg.url.startsWith("/") && !msg.url.startsWith("//") ? msg.url : "/";
  let title = truncate(msg.title, 120);
  let body = truncate(msg.body, 1000);
  const tag = truncate(msg.tag, 64);
  const badge = typeof msg.badge === "number" && Number.isInteger(msg.badge) && msg.badge >= 0 ? Math.min(msg.badge, 999) : undefined;
  const encode = () => JSON.stringify({ title, body, tag, url, ...(badge === undefined ? {} : { badge }) });
  let json = encode();
  while (byteLength(json) > maxBytes && body.length > 1) {
    body = truncate(body, Math.floor([...body].length * 0.8));
    json = encode();
  }
  while (byteLength(json) > maxBytes && title.length > 1) {
    title = truncate(title, Math.floor([...title].length * 0.8));
    json = encode();
  }
  return json;
}

/* ------------------------------------------------------------------ */
/* Gönderim                                                            */
/* ------------------------------------------------------------------ */

export interface PushTarget {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export type PushOutcome =
  /** 2xx: push hizmeti kabul etti */
  | { ok: true; status: number }
  /** 404/410 (ya da hiç çalışamayacak abonelik: izin verilmeyen uç nokta, bozuk anahtar) → silinmeli */
  | { ok: false; gone: true; status: number | null }
  /** Diğer hata (geçici olabilir) → hata sayacı artar */
  | { ok: false; gone: false; status: number | null; error: string };

export interface SendPushOptions {
  config?: PushConfig | null;
  fetchImpl?: typeof fetch;
  ttlSeconds?: number;
  urgency?: "very-low" | "low" | "normal" | "high";
  /** Push hizmetinde bekleyen aynı konulu mesajın yerine geçer (en çok 32 karakter, base64url alfabesi) */
  topic?: string;
  timeoutMs?: number;
  now?: Date;
}

export async function sendPush(target: PushTarget, message: PushMessage, opts: SendPushOptions = {}): Promise<PushOutcome> {
  const config = opts.config === undefined ? pushConfig() : opts.config;
  if (!config) return { ok: false, gone: false, status: null, error: "push_disabled" };
  if (!isAllowedPushEndpoint(target.endpoint)) return { ok: false, gone: true, status: null };
  let body: Buffer;
  try {
    body = encryptPayload(Buffer.from(encodePushMessage(message)), b64urlDecode(target.p256dh), b64urlDecode(target.auth)).body;
  } catch {
    // Anahtarları bozuk abonelik hiçbir zaman çalışmaz.
    return { ok: false, gone: true, status: null };
  }
  const headers: Record<string, string> = {
    TTL: String(opts.ttlSeconds ?? PUSH_TTL_SECONDS),
    "Content-Encoding": "aes128gcm",
    "Content-Type": "application/octet-stream",
    Urgency: opts.urgency ?? "normal",
    Authorization: vapidAuthorization(target.endpoint, config.subject, config.keys, opts.now),
  };
  if (opts.topic && /^[A-Za-z0-9_-]{1,32}$/.test(opts.topic)) headers.Topic = opts.topic;
  const doFetch = opts.fetchImpl ?? fetch;
  try {
    const res = await doFetch(target.endpoint, {
      method: "POST",
      headers,
      body: new Uint8Array(body),
      signal: AbortSignal.timeout(opts.timeoutMs ?? 10_000),
      redirect: "error",
    });
    if (res.status >= 200 && res.status < 300) return { ok: true, status: res.status };
    if (res.status === 404 || res.status === 410) return { ok: false, gone: true, status: res.status };
    return { ok: false, gone: false, status: res.status, error: `http_${res.status}` };
  } catch (err) {
    const name = err instanceof Error ? err.name : "";
    return { ok: false, gone: false, status: null, error: name === "TimeoutError" || name === "AbortError" ? "timeout" : "network" };
  }
}
