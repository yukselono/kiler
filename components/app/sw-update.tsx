"use client";

/**
 * Yeni sürüm bildirimi. app/sw.ts `skipWaiting` + `clientsClaim` ile çalışır: yeni service worker beklemeden
 * etkinleşir ve açık sayfaların denetimini alır (ayrıca "SKIP_WAITING" iletisi gerekmez). Ama açık sayfa eski
 * JavaScript'le çalışmayı sürdürür; eski sayfadan yeni sunucu işlemleri çağrılınca hata alınabilir. Bu yüzden
 * denetim el değiştirince (ilk kurulum hariç) "Kiler güncellendi" bildirimi ve "Yenile" düğmesi gösterilir.
 * Sayfa kendiliğinden yenilenmez: yarım kalmış bir form kaybolmasın.
 *
 * Ana ekrandan açılan uygulama günlerce açık kalabilir; tarayıcı yalnızca tam sayfa yüklemelerinde güncelleme
 * aradığı için sekme öne geldiğinde saatte en çok bir kez güncelleme denetlenir.
 */
import { useEffect } from "react";
import { toast } from "sonner";

const UPDATE_CHECK_MS = 60 * 60 * 1000;

export function SwUpdateNotice() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const sw = navigator.serviceWorker;
    // Sayfa açılırken bir service worker denetliyorsa sonraki değişim bir güncellemedir; denetlemiyorsa ilk kurulumdur.
    let hadController = sw.controller !== null;

    const onControllerChange = () => {
      if (!hadController) {
        hadController = true;
        return;
      }
      toast("Kiler güncellendi", {
        id: "kiler-surum",
        description: "Yeni sürümü kullanmak için sayfayı yenileyin.",
        duration: Number.POSITIVE_INFINITY,
        action: { label: "Yenile", onClick: () => window.location.reload() },
      });
    };

    let lastCheck = Date.now();
    const onVisible = () => {
      if (document.visibilityState !== "visible" || Date.now() - lastCheck < UPDATE_CHECK_MS) return;
      lastCheck = Date.now();
      sw.getRegistration()
        .then((reg) => reg?.update())
        .catch(() => {
          // çevrimdışı ya da kayıt yok: bir sonraki sefere
        });
    };

    sw.addEventListener("controllerchange", onControllerChange);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      sw.removeEventListener("controllerchange", onControllerChange);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
  return null;
}
