"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useEffectEvent } from "react";

/**
 * Adresteki tek seferlik başlatma parametresi (`/liste?ekle=1`): `onStart` bir kez çağrılır ve parametre adresten
 * silinir; böylece sayfa yenilenince ya da geri dönülünce form kendiliğinden yeniden açılmaz. Sayfa daha önce açılıp
 * gizlenmiş olsa da (Activity durumu korur) her yeni bağlantıda çalışır.
 */
export function useStartParam(name: string, onStart: (value: string) => void) {
  const value = useSearchParams().get(name);
  const pathname = usePathname();
  const start = useEffectEvent(onStart);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (!value || !params.has(name)) return;
    params.delete(name);
    const rest = params.toString();
    window.history.replaceState(null, "", rest ? `${pathname}?${rest}` : pathname);
    start(value);
  }, [name, value, pathname]);
}
