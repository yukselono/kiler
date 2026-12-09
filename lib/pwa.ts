/**
 * Cihazdaki kişisel önbellekleri siler (paylaşılan cihazda çıkıştan sonra başkası çevrimdışı görmesin).
 * Service worker'ın sayfa, API ve tur önbellekleri silinir; uygulama dosyaları (önceden önbelleğe alınan derleme
 * çıktısı, yazı tipleri, görseller) kişisel veri içermediği için kalır.
 */
const KEEP = /^serwist-precache|^static-|^next-static-|^google-fonts|^next-image/;

export async function clearPersonalCaches(): Promise<void> {
  if (typeof caches === "undefined") return;
  const names = await caches.keys();
  await Promise.all(names.filter((n) => !KEEP.test(n)).map((n) => caches.delete(n)));
}
