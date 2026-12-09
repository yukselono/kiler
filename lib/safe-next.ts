const BASE = "http://kiler.invalid";

/**
 * Girişten sonra gidilecek yol. Yalnızca bu sitedeki bir yol kabul edilir; `//site`, `/\site` ya da sekme/satır sonu
 * içeren değerler tarayıcıda başka bir siteye çözülebildiği için (açık yönlendirme) varsayılana düşer.
 */
export function safeNextPath(next: string | null | undefined, fallback = "/pano"): string {
  if (!next || !next.startsWith("/")) return fallback;
  try {
    const url = new URL(next, BASE);
    if (url.origin !== BASE) return fallback;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return fallback;
  }
}
