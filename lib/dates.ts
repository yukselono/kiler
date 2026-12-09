/**
 * Tarih yardımcıları. Tüm "gün" değerleri 'YYYY-MM-DD' dizgisidir (saat dilimi yok);
 * aritmetik UTC üzerinden yapılır, böylece sonuç saat dilimine bağlı olmaz.
 */
import type { DatePrecision } from "@/lib/engine/types";

export const MONTHS_SHORT_TR = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];
export const MONTHS_LONG_TR = [
  "Ocak",
  "Şubat",
  "Mart",
  "Nisan",
  "Mayıs",
  "Haziran",
  "Temmuz",
  "Ağustos",
  "Eylül",
  "Ekim",
  "Kasım",
  "Aralık",
];
export const WEEKDAYS_TR = ["Pazar", "Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi"];

export const DEFAULT_TZ = "Europe/Istanbul";
const DAY_MS = 86_400_000;

const pad2 = (n: number) => String(n).padStart(2, "0");

export function isoDate(y: number, m: number, d: number): string {
  return `${String(y).padStart(4, "0")}-${pad2(m)}-${pad2(d)}`;
}

export function parseIso(iso: string): { y: number; m: number; d: number } {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return { y, m, d };
}

export function isValidIso(iso: string | null | undefined): iso is string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const { y, m, d } = parseIso(iso);
  return m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m);
}

export function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function endOfMonthIso(y: number, m: number): string {
  return isoDate(y, m, daysInMonth(y, m));
}

function toUtcMs(iso: string): number {
  const { y, m, d } = parseIso(iso);
  return Date.UTC(y, m - 1, d);
}

function fromUtcMs(ms: number): string {
  const dt = new Date(ms);
  return isoDate(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

export function addDays(iso: string, n: number): string {
  return fromUtcMs(toUtcMs(iso) + n * DAY_MS);
}

/** Ay ekler; gün taşarsa ayın son gününe sabitlenir. */
export function addMonths(iso: string, n: number): string {
  const { y, m, d } = parseIso(iso);
  const total = y * 12 + (m - 1) + n;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  return isoDate(ny, nm, Math.min(d, daysInMonth(ny, nm)));
}

/** `to - from` gün cinsinden (to sonra ise pozitif). */
export function diffDays(from: string, to: string): number {
  return Math.round((toUtcMs(to) - toUtcMs(from)) / DAY_MS);
}

export function minIso(a: string, b: string): string {
  return a <= b ? a : b;
}

export function maxIso(a: string, b: string): string {
  return a >= b ? a : b;
}

export function monthKey(iso: string): string {
  return iso.slice(0, 7);
}

/** Haftanın günü: 0 = Pazar */
export function weekday(iso: string): number {
  return new Date(toUtcMs(iso)).getUTCDay();
}

/** Tam ay olarak yaş (doğum günü geçmediyse eksik ay sayılmaz). */
export function ageInMonths(birthIso: string, todayIso: string): number {
  const b = parseIso(birthIso);
  const t = parseIso(todayIso);
  let months = (t.y - b.y) * 12 + (t.m - b.m);
  if (t.d < b.d) months -= 1;
  return Math.max(0, months);
}

export function ageInYears(birthIso: string, todayIso: string): number {
  return Math.floor(ageInMonths(birthIso, todayIso) / 12);
}

/* ------------------------------------------------------------------ */
/* Saat dilimleri                                                      */
/* ------------------------------------------------------------------ */

function zonedParts(date: Date, tz: string) {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const parts = Object.fromEntries(fmt.formatToParts(date).map((p) => [p.type, p.value]));
  return {
    y: Number(parts.year),
    m: Number(parts.month),
    d: Number(parts.day),
    hour: Number(parts.hour),
    minute: Number(parts.minute),
    second: Number(parts.second),
  };
}

/** Verilen anın o saat dilimindeki takvim günü. */
export function todayInTz(tz: string = DEFAULT_TZ, now: Date = new Date()): string {
  const p = zonedParts(now, tz);
  return isoDate(p.y, p.m, p.d);
}

/** Verilen anın o saat dilimindeki saati (0–23). */
export function hourInTz(now: Date, tz: string = DEFAULT_TZ): number {
  return zonedParts(now, tz).hour;
}

/** Saat diliminin o andaki UTC farkı (dakika). Türkiye: +180. */
export function tzOffsetMinutes(date: Date, tz: string = DEFAULT_TZ): number {
  const p = zonedParts(date, tz);
  const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.hour, p.minute, p.second);
  return Math.round((asUtc - date.getTime()) / 60_000);
}

/** Yerel takvim günü + saat → UTC anı. */
export function zonedTimeToUtc(iso: string, hour: number, minute = 0, tz: string = DEFAULT_TZ): Date {
  const { y, m, d } = parseIso(iso);
  const guess = Date.UTC(y, m - 1, d, hour, minute);
  const offset = tzOffsetMinutes(new Date(guess), tz);
  const first = guess - offset * 60_000;
  const offset2 = tzOffsetMinutes(new Date(first), tz);
  return new Date(guess - offset2 * 60_000);
}

/* ------------------------------------------------------------------ */
/* Kullanıcı girdisi ve gösterim                                       */
/* ------------------------------------------------------------------ */

const MONTH_NAME_INDEX: Record<string, number> = (() => {
  const map: Record<string, number> = {};
  const norm = (s: string) => normalizeTr(s);
  MONTHS_LONG_TR.forEach((name, i) => (map[norm(name)] = i + 1));
  MONTHS_SHORT_TR.forEach((name, i) => (map[norm(name)] = i + 1));
  // Sık görülen ek kısaltmalar
  Object.assign(map, { ags: 8, agust: 8, eylul: 9, kasim: 11, sub: 2, nisn: 4 });
  return map;
})();

/** Türkçe karakterleri sadeleştirip küçük harfe çevirir (arama ve eşleştirme için). */
export function normalizeTr(s: string): string {
  return s
    .replace(/İ/g, "i")
    .replace(/I/g, "ı")
    .toLocaleLowerCase("tr-TR")
    .replace(/ç/g, "c")
    .replace(/ğ/g, "g")
    .replace(/ı/g, "i")
    .replace(/ö/g, "o")
    .replace(/ş/g, "s")
    .replace(/ü/g, "u")
    .replace(/â/g, "a")
    .replace(/î/g, "i")
    .replace(/û/g, "u")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .trim();
}

function fullYear(y: number): number {
  if (y < 100) return 2000 + y;
  return y;
}

function validYear(y: number) {
  return y >= 1900 && y <= 2200;
}

/**
 * Ambalajdaki tarih girdisini çözümler.
 * - "08/2027", "8.2027", "2027-08", "08/27", "Ağu 2027" → ayın son günü, hassasiyet `month`
 * - "15.08.2027", "15/08/2027", "2027-08-15" → hassasiyet `day`
 * - "2027" → yılın son günü, hassasiyet `year`
 */
export function parseDateInput(raw: string | null | undefined): { iso: string; precision: DatePrecision } | null {
  if (raw == null) return null;
  const input = String(raw).trim();
  if (!input) return null;

  let m: RegExpMatchArray | null;

  // YYYY-MM-DD (ISO, saatli olabilir)
  if ((m = input.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/))) {
    const iso = isoDate(+m[1], +m[2], +m[3]);
    return isValidIso(iso) ? { iso, precision: "day" } : null;
  }
  // DD.MM.YYYY, DD/MM/YYYY, DD-MM-YYYY (yıl 2 ya da 4 hane)
  if ((m = input.match(/^(\d{1,2})[./\- ](\d{1,2})[./\- ](\d{2}|\d{4})$/))) {
    const iso = isoDate(fullYear(+m[3]), +m[2], +m[1]);
    return isValidIso(iso) ? { iso, precision: "day" } : null;
  }
  // YYYY-MM
  if ((m = input.match(/^(\d{4})[-/.](\d{1,2})$/))) {
    const y = +m[1];
    const mo = +m[2];
    if (!validYear(y) || mo < 1 || mo > 12) return null;
    return { iso: endOfMonthIso(y, mo), precision: "month" };
  }
  // MM/YYYY, MM.YYYY, MM-YYYY, MM/YY
  if ((m = input.match(/^(\d{1,2})[./\- ](\d{2}|\d{4})$/))) {
    const mo = +m[1];
    const y = fullYear(+m[2]);
    if (!validYear(y) || mo < 1 || mo > 12) return null;
    return { iso: endOfMonthIso(y, mo), precision: "month" };
  }
  // YYYY
  if ((m = input.match(/^(\d{4})$/))) {
    const y = +m[1];
    if (!validYear(y)) return null;
    return { iso: isoDate(y, 12, 31), precision: "year" };
  }
  // "Ağu 2027", "Ağustos 2027", "15 Ağu 2027"
  if ((m = input.match(/^(?:(\d{1,2})\s+)?([A-Za-zÇçĞğİıÖöŞşÜü.]+)\s*[./-]?\s*(\d{2}|\d{4})$/))) {
    const monthName = normalizeTr(m[2].replace(/\./g, ""));
    const mo = MONTH_NAME_INDEX[monthName] ?? MONTH_NAME_INDEX[monthName.slice(0, 3)];
    const y = fullYear(+m[3]);
    if (!mo || !validYear(y)) return null;
    if (m[1]) {
      const iso = isoDate(y, mo, +m[1]);
      return isValidIso(iso) ? { iso, precision: "day" } : null;
    }
    return { iso: endOfMonthIso(y, mo), precision: "month" };
  }
  return null;
}

/** Ay/yıl seçiciden gelen değer: ayın son günü. */
export function monthYearToIso(year: number, month: number): string {
  return endOfMonthIso(year, month);
}

/** Lot tarihini hassasiyetine göre gösterir: "15 Ağu 2027" · "Ağu 2027" · "2027". */
export function formatLotDate(iso: string | null | undefined, precision?: DatePrecision | null): string {
  if (!iso) return "Tarih yok";
  const { y, m, d } = parseIso(iso);
  switch (precision ?? "day") {
    case "year":
      return String(y);
    case "month":
      return `${MONTHS_SHORT_TR[m - 1]} ${y}`;
    default:
      return `${d} ${MONTHS_SHORT_TR[m - 1]} ${y}`;
  }
}

/** "23 Ara 2026" */
export function formatDateTr(iso: string | null | undefined): string {
  return iso ? formatLotDate(iso, "day") : "—";
}

/** "Ağustos 2027" */
export function formatMonthLong(key: string): string {
  const { y, m } = parseIso(`${key}-01`);
  return `${MONTHS_LONG_TR[m - 1]} ${y}`;
}

/** Kalan gün metni: "bugün", "3 gün kaldı", "5 gün geçti" */
export function formatDaysLeft(days: number): string {
  if (days === 0) return "bugün doluyor";
  if (days > 0) return `${days} gün kaldı`;
  return `${-days} gün geçti`;
}

/** 'MM-DD' biçimindeki yıllık tarihi verilen yıla uygular. */
export function annualDate(mmdd: string, year: number): string {
  const [mm, dd] = mmdd.split("-").map(Number);
  return isoDate(year, mm, Math.min(dd, daysInMonth(year, mm)));
}
