/// <reference lib="webworker" />
/**
 * Service worker (Serwist). `app/serwist/[path]/route.ts` bunu esbuild ile paketleyip `/serwist/sw.js` olarak sunar.
 * Yalnızca üretimde kayıtlıdır (components/providers.tsx). Derleme çıktısı + public/ önceden önbelleğe alınır;
 * sayfalar ağ öncelikli, bağlantı yoksa önbellekten, önbellekte de yoksa `/cevrimdisi` gösterilir.
 *
 * Tur modu (SPEC §5.5) verisini cihazdaki depodan (IndexedDB) okur; sayfa yalnızca kabuktur ve konum adres
 * çubuğundan okunur. Bu yüzden çevrimdışıyken hiç açılmamış bir `/tur/{konum}` adresine de önbellekteki herhangi
 * bir tur sayfası verilir. Tur sayfaları ayrı ve daha uzun ömürlü bir önbellekte tutulur (bodrumda, günler sonra).
 *
 * Acil durum sayfaları (`/kesinti`, `/aile-karti`, `/tuket`) da aynı şekilde: veriyi cihazdaki depodan okurlar,
 * ayrı bir önbellekte ("kiler-acil") uzun süre tutulurlar ve panoda ön yüklenirler (components/dashboard/emergency-warmup.tsx).
 *
 * Web Push (lib/push, lib/services/push.ts): `push` olayında şifresi tarayıcıca çözülmüş JSON yük
 * ({ title, body, tag, url }) bildirim olarak gösterilir; aynı etiketli bildirim öncekinin yerine geçer.
 * `notificationclick` açık bir uygulama penceresini öne getirip adrese götürür, yoksa yeni pencere açar.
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

/** Çıkışta silinir: lib/pwa.ts. Pano ön yüklemesi de bu adı kullanır (components/dashboard/emergency-warmup.tsx). */
const EMERGENCY_CACHE = "kiler-acil";
const EMERGENCY_PATH = /^\/(?:kesinti|aile-karti|tuket)\/?$/;

async function cachedEmergencyPage(url: URL): Promise<Response | undefined> {
  const cache = await caches.open(EMERGENCY_CACHE);
  const path = url.pathname.replace(/\/$/, "");
  return (await cache.match(path, { ignoreSearch: true, ignoreVary: true })) ?? undefined;
}

const emergencyPages: RuntimeCaching = {
  matcher: ({ request, url, sameOrigin }) => sameOrigin && request.mode === "navigate" && EMERGENCY_PATH.test(url.pathname),
  handler: new NetworkFirst({
    cacheName: EMERGENCY_CACHE,
    // Kesintide mobil şebeke zayıf olur: uzun beklemek yerine cihazdaki sayfa açılır, veri zaten cihazda.
    networkTimeoutSeconds: 4,
    matchOptions: { ignoreSearch: true, ignoreVary: true },
    plugins: [
      new ExpirationPlugin({ maxEntries: 10, maxAgeSeconds: 90 * 86_400 }),
      {
        // Yönlendirme (oturum yok → giriş) ya da hata yanıtı önbelleğe yazılmasın: eski ama çalışan kopya kalsın.
        cacheWillUpdate: async ({ response }) => (response.ok && !response.redirected ? response : null),
      },
      {
        handlerDidError: async ({ request }) => (await cachedEmergencyPage(new URL(request.url))) ?? (await serwist.matchPrecache(OFFLINE_URL)),
      },
    ],
  }),
};

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  skipWaiting: true,
  clientsClaim: true,
  navigationPreload: true,
  runtimeCaching: [tourPages, emergencyPages, ...defaultCache],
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

/* ------------------------------------------------------------------ */
/* Web Push                                                            */
/* ------------------------------------------------------------------ */

interface PushPayload {
  title?: unknown;
  body?: unknown;
  tag?: unknown;
  url?: unknown;
  badge?: unknown;
}

/** Yalnızca uygulama içi yollar (açık yönlendirme olmasın). */
function safePath(url: unknown): string {
  return typeof url === "string" && url.startsWith("/") && !url.startsWith("//") ? url : "/uyarilar";
}

self.addEventListener("push", (event) => {
  let data: PushPayload = {};
  try {
    data = (event.data?.json() as PushPayload | null) ?? {};
  } catch {
    data = { body: event.data?.text() };
  }
  const title = typeof data.title === "string" && data.title ? data.title : "Kiler";
  const options: NotificationOptions & { renotify?: boolean } = {
    body: typeof data.body === "string" ? data.body : "",
    icon: "/icons/icon-192.png",
    badge: "/icons/badge-96.png",
    tag: typeof data.tag === "string" && data.tag ? data.tag : "kiler",
    // Aynı etiketle gelen yeni uyarı yine titreşim/ses ile bildirilsin
    renotify: true,
    lang: "tr",
    data: { url: safePath(data.url) },
  };
  // Uygulama simgesindeki rozet (Badging API: masaüstü ve iOS'ta ana ekrana eklenmiş uygulama; Android'de nokta)
  const nav = self.navigator as Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
  const badge =
    typeof data.badge === "number" && Number.isFinite(data.badge)
      ? (data.badge > 0 ? nav.setAppBadge?.(Math.floor(data.badge)) : nav.clearAppBadge?.())?.catch(() => undefined)
      : undefined;
  event.waitUntil(Promise.all([self.registration.showNotification(title, options), badge]));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(safePath((event.notification.data as { url?: unknown } | null)?.url), self.location.origin).href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const existing = windows.find((w) => new URL(w.url).origin === self.location.origin);
      if (existing) {
        const focused = await existing.focus();
        // Gezinme başarısız olursa (ör. denetlenmeyen pencere) en azından uygulama öne gelir.
        await focused.navigate(target).catch(() => null);
        return;
      }
      await self.clients.openWindow(target);
    })(),
  );
});
