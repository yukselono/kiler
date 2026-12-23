/** Panodaki tarih çizelgesinin ölçeği (saf): bugünden başlayan ortak eksen, çubuk konumları ve ay işaretleri. */
import { addMonths, diffDays, MONTHS_SHORT_TR, parseIso } from "@/lib/dates";

const MIN_MONTHS = 6;
/** Daha uzak tarihler (2036'da dolan pil) ekseni sıkıştırmasın: çubuk sağ kenarda kesilir, tarih yazıyla durur */
const MAX_MONTHS = 36;

export interface TimelineScale {
  months: number;
  /** Günün eksendeki yeri, 0–100 (dışarıda kalan kenara yapışır) */
  at: (iso: string) => number;
  ticks: { at: number; label: string }[];
}

export function timelineScale(today: string, expiries: readonly string[]): TimelineScale {
  const last = expiries.reduce((a, b) => (a > b ? a : b), today);
  const months = Math.min(MAX_MONTHS, Math.max(MIN_MONTHS, Math.ceil(diffDays(today, last) / 30.4)));
  const total = diffDays(today, addMonths(today, months));
  const at = (iso: string) => Math.round(Math.min(100, Math.max(0, (diffDays(today, iso) / total) * 100)) * 10) / 10;
  const step = months <= 8 ? 1 : months <= 18 ? 3 : 6;
  const first = `${today.slice(0, 7)}-01`;
  const ticks: TimelineScale["ticks"] = [];
  for (let i = 1; i <= months; i++) {
    const iso = addMonths(first, i);
    const { y, m } = parseIso(iso);
    if ((m - 1) % step) continue;
    const x = at(iso);
    // "Bugün" yazısına ve sağ kenara binmesin
    if (x < 20 || x > 94) continue;
    ticks.push({ at: x, label: m === 1 ? String(y) : MONTHS_SHORT_TR[m - 1] });
  }
  return { months, at, ticks };
}
