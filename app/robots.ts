import type { MetadataRoute } from "next";
import { env } from "@/lib/env";
import { absoluteUrl, DISALLOWED_PATHS, PUBLIC_PATHS } from "@/lib/public-site";

/**
 * robots.txt: tanıtım, giriş ve gizlilik sayfaları taranabilir; API, kişiye özel bağlantılar (davet, QR) ve giriş
 * gerektiren uygulama sayfaları taranmaz. Adres derleme anındaki APP_URL'den gelir (statik üretilir).
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: [...PUBLIC_PATHS], disallow: [...DISALLOWED_PATHS] },
    sitemap: absoluteUrl(env.appUrl, "/sitemap.xml"),
  };
}
