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
      return p.lot?.lotId ? { href: `/envanter/${p.lot.lotId}`, label: "Lota git" } : { href: null, label: null };
    case "order":
    case "order_line":
      return { href: "/siparisler", label: "Siparişler" };
    case "person":
      return { href: "/plan", label: "Hedefleri gör" };
    case "household":
      return { href: "/ayarlar/konumlar", label: "Konumlar" };
    default:
      return { href: null, label: null };
  }
}

/** Uyarı mesajı (kurallar yükte `message` saklar). */
export function alertMessage(a: Pick<AlertRow, "payload">): string | null {
  const m = (a.payload ?? {}).message;
  return typeof m === "string" && m ? m : null;
}
