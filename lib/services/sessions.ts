/**
 * Etkin oturumlar (Ayarlar → Hesap ve gizlilik): cihaz/tarayıcı, açılış ve son etkinlik zamanı.
 *
 * Liste doğrudan veritabanından okunur: Better Auth'un `listSessions` uç noktası "taze oturum" (varsayılan
 * 1 gün) ister; 30 günlük oturumlarda sayfa çoğu zaman açılamazdı. Oturum belirteci (token) asla istemciye
 * gönderilmez; kapatma işlemi sunucuda kimlikten belirteci bulup Better Auth'a verir.
 *
 * Next.js'e bağlı değildir (testler PGlite ile çalıştırır).
 */
import { and, desc, eq, gt } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { session } from "@/lib/db/schema";

export interface UserAgentInfo {
  browser: string | null;
  os: string | null;
  device: "mobile" | "tablet" | "desktop" | null;
}

/**
 * Kullanıcı aracısından (User-Agent) kaba cihaz bilgisi. Kesin değildir; yalnızca oturumları ayırt etmek için.
 * Sıra önemlidir: Edge/Opera/Samsung, Chrome'u; Chrome, Safari'yi içerir.
 */
export function describeUserAgent(ua: string | null | undefined): UserAgentInfo {
  const s = (ua ?? "").trim();
  if (!s) return { browser: null, os: null, device: null };

  let browser: string | null = null;
  if (/\bEdg(?:e|A|iOS)?\//.test(s)) browser = "Edge";
  else if (/\bOPR\/|\bOpera\b/.test(s)) browser = "Opera";
  else if (/\bSamsungBrowser\//.test(s)) browser = "Samsung Internet";
  else if (/\bYaBrowser\//.test(s)) browser = "Yandex";
  else if (/\bFirefox\/|\bFxiOS\//.test(s)) browser = "Firefox";
  else if (/\bCriOS\/|\bChrome\/|\bChromium\//.test(s)) browser = "Chrome";
  else if (/\bVersion\/[\d.]+.*Safari\//.test(s) || /AppleWebKit.*Mobile\//.test(s)) browser = "Safari";

  let os: string | null = null;
  if (/\biPad\b/.test(s)) os = "iPadOS";
  else if (/\biPhone\b|\biPod\b/.test(s)) os = "iOS";
  else if (/\bAndroid\b/.test(s)) os = "Android";
  else if (/\bCrOS\b/.test(s)) os = "ChromeOS";
  else if (/\bWindows\b/.test(s)) os = "Windows";
  else if (/\bMac OS X\b|\bMacintosh\b/.test(s)) os = "macOS";
  else if (/\bLinux\b/.test(s)) os = "Linux";

  let device: UserAgentInfo["device"] = "desktop";
  if (/\biPad\b|\bTablet\b/.test(s) || (/\bAndroid\b/.test(s) && !/\bMobile\b/.test(s))) device = "tablet";
  else if (/\bMobile\b|\biPhone\b|\biPod\b/.test(s)) device = "mobile";

  return { browser, os, device };
}

/** "Chrome · Android" gibi kısa etiket. */
export function userAgentLabel(ua: string | null | undefined): string {
  const { browser, os } = describeUserAgent(ua);
  if (browser && os) return `${browser} · ${os}`;
  return browser ?? os ?? "Bilinmeyen cihaz";
}

export interface ActiveSession {
  id: string;
  label: string;
  device: UserAgentInfo["device"];
  createdAt: Date;
  /** Better Auth oturumu en çok günde bir yeniler: yaklaşık son etkinlik */
  lastActiveAt: Date;
  expiresAt: Date;
  current: boolean;
}

/** Kullanıcının süresi dolmamış oturumları; geçerli oturum en üstte, diğerleri son etkinliğe göre. */
export async function listActiveSessions(
  db: Db,
  userId: string,
  currentSessionId: string | null,
  now: Date = new Date(),
): Promise<ActiveSession[]> {
  const rows = await db
    .select({
      id: session.id,
      userAgent: session.userAgent,
      createdAt: session.createdAt,
      updatedAt: session.updatedAt,
      expiresAt: session.expiresAt,
    })
    .from(session)
    .where(and(eq(session.userId, userId), gt(session.expiresAt, now)))
    .orderBy(desc(session.updatedAt));
  const list = rows.map((r) => ({
    id: r.id,
    label: userAgentLabel(r.userAgent),
    device: describeUserAgent(r.userAgent).device,
    createdAt: r.createdAt,
    lastActiveAt: r.updatedAt,
    expiresAt: r.expiresAt,
    current: r.id === currentSessionId,
  }));
  return [...list.filter((s) => s.current), ...list.filter((s) => !s.current)];
}

/** Kullanıcının oturumunun belirteci (yalnızca sunucuda, kapatma için); başkasının oturumuysa null. */
export async function sessionTokenFor(db: Db, userId: string, sessionId: string): Promise<string | null> {
  const [row] = await db
    .select({ token: session.token })
    .from(session)
    .where(and(eq(session.id, sessionId), eq(session.userId, userId)));
  return row?.token ?? null;
}
