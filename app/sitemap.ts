import type { MetadataRoute } from "next";
import { env } from "@/lib/env";
import { sitemapEntries } from "@/lib/public-site";

/** Site haritası: yalnızca herkese açık sayfalar. Tarih yazılmadığı için derlemede statik üretilir. */
export default function sitemap(): MetadataRoute.Sitemap {
  return sitemapEntries(env.appUrl);
}
