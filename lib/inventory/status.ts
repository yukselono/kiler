/**
 * Lot tarih durumu (saf): arayüzde rozet rengi ve filtreler için.
 */
import { addDays, diffDays, isValidIso, minIso } from "@/lib/dates";
import type { DateType, LotStatus } from "@/lib/engine/types";

export type DateStatus = "expired" | "soon" | "ok" | "none" | "opened";

export interface LotDateLike {
  dateType: DateType;
  expiresOn: string | null;
  status: LotStatus;
  openedOn: string | null;
  useWithinDaysAfterOpen: number | null;
}

/** Açılmış lotta "açıldıktan sonra X gün içinde tüket" sınırı da hesaba katılır. */
export function effectiveExpiry(l: LotDateLike): string | null {
  let exp = isValidIso(l.expiresOn) ? l.expiresOn : null;
  if (l.status === "opened" && l.openedOn && l.useWithinDaysAfterOpen != null) {
    const openedLimit = addDays(l.openedOn, l.useWithinDaysAfterOpen);
    exp = exp ? minIso(exp, openedLimit) : openedLimit;
  }
  return exp;
}

export function daysLeft(l: LotDateLike, today: string): number | null {
  const exp = effectiveExpiry(l);
  return exp ? diffDays(today, exp) : null;
}

export function dateStatus(l: LotDateLike, today: string, soonDays = 30): DateStatus {
  const d = daysLeft(l, today);
  if (d === null) return "none";
  if (d < 0) return "expired";
  if (d <= soonDays) return "soon";
  return "ok";
}

export const dateStatusLabel: Record<DateStatus, string> = {
  expired: "Tarihi geçti",
  soon: "Yakında doluyor",
  ok: "Tarihi uygun",
  none: "Tarih yok",
  opened: "Açıldı",
};

/** Tarih gerektiren lot mu? (Gıda/ilaç/pil gibi; tarih türü 'none' olan kalemler hariç) */
export function needsDate(dateType: DateType, itemDefault: string): boolean {
  if (dateType === "none") return itemDefault !== "none";
  return dateType !== "check";
}

/** Kalan süre, listede taranacak kısalıkta: "bugün", "9 gün", "7 ay", "3 yıl", "4 gün geçti". Ay ve yıl aşağı yuvarlanır. */
export function remainingText(days: number): string {
  if (days < 0) return `${-days} gün geçti`;
  if (days === 0) return "bugün";
  if (days <= 90) return `${days} gün`;
  if (days < 730) return `${Math.floor(days / 30)} ay`;
  return `${Math.floor(days / 365)} yıl`;
}
