/// <reference lib="webworker" />
/**
 * Service worker (Serwist). `app/serwist/[path]/route.ts` bunu esbuild ile paketleyip `/serwist/sw.js` olarak sunar.
 * Yalnızca üretimde kayıtlıdır (components/providers.tsx). Derleme çıktısı + public/ önceden önbelleğe alınır;
 * sayfalar ağ öncelikli, bağlantı yoksa önbellekten, önbellekte de yoksa `/cevrimdisi` gösterilir.
 *
 * Tur modu (SPEC §5.5) verisini cihazdaki depodan (IndexedDB) okur; sayfa yalnızca kabuktur ve konum adres
 * çubuğundan okunur. Bu yüzden çevrimdışıyken hiç açılmamış bir `/tur/{konum}` adresine de önbellekteki herhangi
 * bir tur sayfası verilir. Tur sayfaları ayrı ve daha uzun ömürlü bir önbellekte tutulur (bodrumda, günler sonra).
 */
import { defaultCache } from "@serwist/turbopack/worker";
import {
  ExpirationPlugin,
  NetworkFirst,
  type PrecacheEntry,
  type RuntimeCaching,
  Serwist,
  type SerwistGlobalConfig,
} from "serwist";

declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  }
}

declare const self: ServiceWorkerGlobalScope;

const OFFLINE_URL = "/cevrimdisi";
/** Çıkışta silinir: lib/pwa.ts */
const TOUR_CACHE = "kiler-tur";
const TOUR_PATH = /^\/tur(?:\/[^/]+)?\/?$/;

async function cachedTourShell(): Promise<Response | undefined> {
  const cache = await caches.open(TOUR_CACHE);
  const home = await cache.match("/tur", { ignoreSearch: true, ignoreVary: true });
  if (home) return home;
  const [any] = await cache.keys();
  return any ? cache.match(any, { ignoreVary: true }) : undefined;
}

const tourPages: RuntimeCaching = {
  matcher: ({ request, url, sameOrigin }) => sameOrigin && request.mode === "navigate" && TOUR_PATH.test(url.pathname),
  handler: new NetworkFirst({
    cacheName: TOUR_CACHE,
    // Zayıf bağlantıda (bodrum, otopark) uzun beklemek yerine cihazdaki kabukla açılır; veri zaten cihazda.
    networkTimeoutSeconds: 5,
    plugins: [
      new ExpirationPlugin({ maxEntries: 40, maxAgeSeconds: 30 * 86_400 }),
      {
        // Kendi hata eklentisi olan stratejiye Serwist `/cevrimdisi` yedeğini eklemez; burada ikisi birlikte.
        handlerDidError: async () => (await cachedTourShell()) ?? (await serwist.matchPrecache(OFFLINE_URL)),
      },
    ],
  }),
};

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  skipWaiting: true,
  clientsClaim: true,
  navigationPreload: true,
  runtimeCaching: [tourPages, ...defaultCache],
  fallbacks: {
    entries: [
      {
        url: OFFLINE_URL,
        matcher({ request }) {
          return request.destination === "document";
        },
      },
    ],
  },
});

serwist.addEventListeners();
