/**
 * İstemci IP'sinin özeti: istek sınırı anahtarlarında IP'nin kendisi yerine kullanılır (sayaç tablosunda düz IP
 * tutulmasın). Vercel `x-real-ip` ve `x-forwarded-for` başlıklarını kendisi yazar.
 */
import { createHash } from "node:crypto";

export function clientIpKey(h: Headers): string {
  const ip = h.get("x-real-ip")?.trim() || h.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  return createHash("sha256").update(`kiler-ip:${ip}`, "utf8").digest("base64url").slice(0, 22);
}
