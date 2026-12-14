/**
 * Herkese açık site: arama motorlarına açık sayfalar, taranmaması gereken yollar ve site haritası.
 * `app/robots.ts` ve `app/sitemap.ts` buradan okur. Yeni bir uygulama sayfası eklenirse `APP_ROUTES`'a da eklenmeli
 * (tests/public/public-site.test.ts `app/(app)` altındaki her klasörün listede olduğunu denetler).
 */

/** Girişsiz açılabilen, dizine eklenebilir sayfalar. */
export const PUBLIC_PATHS = ["/", "/giris", "/gizlilik"] as const;

/** Giriş gerektiren uygulama sayfaları (`app/(app)/*`). */
export const APP_ROUTES = [
  "/pano",
  "/envanter",
  "/tur",
  "/liste",
  "/siparisler",
  "/plan",
  "/uyarilar",
  "/ayarlar",
  "/kesinti",
  "/tuket",
  "/aile-karti",
  "/tarifler",
  "/tatbikat",
  "/ara",
  "/hareketler",
  "/deprem",
] as const;

/**
 * Taranmaması gereken yollar: API, kişiye özel bağlantılar (davet, konum QR'ı), geliştirici sayfaları, service worker,
 * çevrimdışı yedek sayfa, kurulum sihirbazı ve uygulama sayfaları.
 */
export const DISALLOWED_PATHS = ["/api", "/davet", "/q", "/dev", "/serwist", "/cevrimdisi", "/kurulum", ...APP_ROUTES] as const;

/** Mutlak adres: `appUrl` sondaki eğik çizgi olmadan verilir (lib/env `env.appUrl`). */
export function absoluteUrl(appUrl: string, path: string): string {
  const base = appUrl.replace(/\/+$/, "");
  return path === "/" ? `${base}/` : `${base}${path.startsWith("/") ? path : `/${path}`}`;
}

export interface SitemapEntry {
  url: string;
  changeFrequency: "monthly" | "yearly";
  priority: number;
}

/** Site haritası satırları (son değişiklik tarihi yazılmaz: derlemede statik üretilsin). */
export function sitemapEntries(appUrl: string): SitemapEntry[] {
  return PUBLIC_PATHS.map((path) => ({
    url: absoluteUrl(appUrl, path),
    changeFrequency: path === "/gizlilik" ? "yearly" : "monthly",
    priority: path === "/" ? 1 : 0.5,
  }));
}
