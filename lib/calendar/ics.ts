/**
 * iCalendar (RFC 5545) üretici — saf. Yalnızca gün boyu (all-day) etkinlikler: `DTSTART;VALUE=DATE`.
 *
 * - Metin değerlerinde `\`, `;`, `,` ve satır sonu kaçışlanır (§3.3.11).
 * - 75 sekizliden (octet) uzun satırlar CRLF + boşlukla katlanır (§3.1); UTF-8 karakterleri bölünmez.
 * - Satır sonları CRLF'tir.
 * - UID'ler kalıcıdır (aynı lot/kontrol hep aynı UID): takvim uygulamaları etkinliği günceller, çoğaltmaz.
 */

export interface IcsEvent {
  /** Kalıcı benzersiz kimlik (ör. "lot-expiry-<uuid>@kiler.example") */
  uid: string;
  /** Gün (YYYY-MM-DD); bitiş ertesi gün (gün boyu etkinlik) */
  date: string;
  summary: string;
  description?: string;
  url?: string;
  categories?: string[];
  /** "FREQ=YEARLY" gibi tekrar kuralı */
  rrule?: string;
}

export interface IcsCalendar {
  name: string;
  description?: string;
  /** Takvim uygulamalarına ipucu (X-WR-TIMEZONE); gün boyu etkinlikler saat diliminden bağımsızdır */
  timezone?: string;
  events: IcsEvent[];
  /** DTSTAMP için üretim anı */
  now: Date;
}

const CRLF = "\r\n";
const MAX_OCTETS = 75;

/** TEXT değeri kaçışı (RFC 5545 §3.3.11). CR atılır, LF → `\n`. */
export function escapeText(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r\n?/g, "\n").replace(/\n/g, "\\n");
}

const encoder = new TextEncoder();

/**
 * Satır katlama (§3.1): her fiziksel satır en fazla 75 sekizli; devam satırları tek boşlukla başlar
 * (boşluk da sayılır). Çok baytlı UTF-8 karakterleri ortadan bölünmez.
 */
export function foldLine(line: string): string {
  if (encoder.encode(line).length <= MAX_OCTETS) return line;
  const parts: string[] = [];
  let current = "";
  let size = 0;
  let limit = MAX_OCTETS;
  for (const ch of line) {
    const n = encoder.encode(ch).length;
    if (size + n > limit) {
      parts.push(current);
      current = "";
      size = 0;
      limit = MAX_OCTETS - 1; // devam satırının başındaki boşluk
    }
    current += ch;
    size += n;
  }
  parts.push(current);
  return parts.join(`${CRLF} `);
}

/** "2026-12-09" → "20261209" */
export function icsDate(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) throw new Error(`Geçersiz tarih: ${iso}`);
  return iso.replace(/-/g, "");
}

/** UTC zaman damgası: "20261209T081500Z" */
export function icsTimestamp(d: Date): string {
  return d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function nextDay(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}

/** UID ve URL gibi değerlerde satır sonu ve kontrol karakterleri olmasın. */
function clean(value: string): string {
  return value.replace(/[\u0000-\u001f\u007f]/g, "");
}

export function buildIcs(cal: IcsCalendar): string {
  const stamp = icsTimestamp(cal.now);
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Kiler//Acil Durum Stoku//TR",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeText(cal.name)}`,
  ];
  if (cal.description) lines.push(`X-WR-CALDESC:${escapeText(cal.description)}`);
  if (cal.timezone) lines.push(`X-WR-TIMEZONE:${clean(cal.timezone)}`);
  lines.push("REFRESH-INTERVAL;VALUE=DURATION:PT6H", "X-PUBLISHED-TTL:PT6H");
  for (const e of cal.events) {
    lines.push(
      "BEGIN:VEVENT",
      `UID:${clean(e.uid)}`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${icsDate(e.date)}`,
      `DTEND;VALUE=DATE:${icsDate(nextDay(e.date))}`,
    );
    if (e.rrule) lines.push(`RRULE:${clean(e.rrule)}`);
    lines.push(`SUMMARY:${escapeText(e.summary)}`);
    if (e.description) lines.push(`DESCRIPTION:${escapeText(e.description)}`);
    if (e.url) lines.push(`URL:${clean(e.url)}`);
    if (e.categories?.length) lines.push(`CATEGORIES:${e.categories.map(escapeText).join(",")}`);
    lines.push("TRANSP:TRANSPARENT", "END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(foldLine).join(CRLF) + CRLF;
}
