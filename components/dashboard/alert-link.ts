/**
 * Uyarının ilgili sayfası (pano ve /uyarilar ortak). Saf: sunucu ve istemci bileşenleri kullanabilir.
 */
import type { AlertRow } from "@/lib/db/schema";

export function alertLink(a: Pick<AlertRow, "subjectType" | "subjectId" | "payload">): { href: string | null; label: string | null } {
  const p = (a.payload ?? {}) as Record<string, unknown> & { planId?: string; lot?: { lotId?: string } | null };
  switch (a.subjectType) {
    case "lot":
      return { href: `/envanter/${a.subjectId}`, label: "Lota git" };
    case "target":
      return { href: p.planId ? `/plan?plan=${p.planId}` : "/plan", label: "Plana git" };
    case "check":
      if (p.kind === "drill") return { href: "/tatbikat", label: "Tatbikatı başlat" };
      return p.lot?.lotId ? { href: `/envanter/${p.lot.lotId}`, label: "Lota git" } : { href: null, label: null };
    case "order":
    case "order_line":
      return { href: "/siparisler", label: "Siparişler" };
    case "person":
      return { href: "/plan", label: "Hedefleri gör" };
    case "quake":
      return { href: `/deprem?d=${encodeURIComponent(a.subjectId)}`, label: "Deprem sonrası kontrol" };
    case "household":
      // Fırtına uyarısı: kesintiye hazırlık
      return p.weather === "storm" ? { href: "/kesinti", label: "Kesinti modu" } : { href: "/ayarlar/konumlar", label: "Konumlar" };
    default:
      return { href: null, label: null };
  }
}

/** Hava uyarısının türü (FROST/HEAT/STORM_FORECAST yükündeki `weather`), değilse null. */
export function alertWeather(a: Pick<AlertRow, "payload">): "frost" | "heat" | "storm" | null {
  const w = (a.payload ?? {}).weather;
  return w === "frost" || w === "heat" || w === "storm" ? w : null;
}

/** Uyarı mesajı (kurallar yükte `message` saklar). */
export function alertMessage(a: Pick<AlertRow, "payload">): string | null {
  const m = (a.payload ?? {}).message;
  return typeof m === "string" && m ? m : null;
}
