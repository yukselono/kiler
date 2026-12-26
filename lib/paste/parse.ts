/**
 * Yapıştırılan envanter notunu satır satır çözer (SPEC §5.20): ad, miktar ve son tarih. Saf ve yapay zekâsız: yanlış
 * okunan bir son tarih hiç tarih olmamasından kötüdür, bu yüzden tarih ve miktar modele bırakılmaz (model yalnızca
 * satırı envanterdeki kayıtla eşleştirir, lib/ai/paste.ts).
 *
 *   "Etimek 4 adet skt 15.09.2027" · "8 adet aaa pil skt 03.2033" · "Su 5 L 2 adet Ekim 2027" · "Ton 6x75 g 4 adet"
 */
import { normalizeTr, parseDateInput } from "@/lib/dates";
import { normalizeUnit } from "@/lib/engine/units";

export const PASTE_MAX_CHARS = 10_000;
export const PASTE_MAX_ROWS = 100;

export type PasteDateType = "SKT" | "TETT" | "STT";

export interface PasteLine {
  /** Notta yazan satır */
  text: string;
  name: string;
  quantity: number | null;
  unit: string | null;
  /** Sayımla birlikte yazılan paket boyutu ("Su 5 L 2 adet" → 5 L). `whole`: içindekilerin toplamı ("6x75 g" → 450 g) */
  pack: { size: number; unit: string; whole?: true } | null;
  /** Bir paketin içinde kaç tane var: "6x75 g 4 adet" → 6, "3'lü 2 adet" → 3 */
  inner: number | null;
  date: { iso: string; precision: "day" | "month" | "year" } | null;
  dateType: PasteDateType | null;
  /** Tarihe benzeyen ama geçersiz yazı ("31.02.2027") */
  badDate: string | null;
}

export interface ParsedPaste {
  lines: PasteLine[];
  /** Ürün adı ya da hem miktarı hem tarihi olmayan satırlar */
  skipped: string[];
  /** En çok satır sınırı aşıldı */
  truncated: boolean;
}

const NOT_WORD_BEFORE = "(?<![\\p{L}\\p{N}.,])";
const NOT_WORD_AFTER = "(?![\\p{L}\\p{N}])";

const DATE_RES = [
  /(?<![\d.\/-])\d{4}-\d{1,2}-\d{1,2}(?![\d.\/-]*\d)/u,
  /(?<![\d.\/-])\d{1,2}[.\/-]\d{1,2}[.\/-](?:\d{4}|\d{2})(?![.\/-]?\d)/u,
  /(?<![\d.\/-])\d{1,2}[.\/-]\d{4}(?![.\/-]?\d)/u,
  /(?<![\p{L}\p{N}])(?:\d{1,2}\s+)?(?:ocak|oca|şubat|subat|şub|mart|mar|nisan|nis|mayıs|mayis|may|haziran|haz|temmuz|tem|ağustos|agustos|ağu|eylül|eylul|eyl|ekim|eki|kasım|kasim|kas|aralık|aralik|ara)\.?\s+\d{4}(?!\d)/iu,
];

/** Tarih işareti, sık yazım hatalarıyla ("sky", "stk") */
const MARKER_RE = new RegExp(
  `${NOT_WORD_BEFORE}(?:s\\.?k\\.?t|sky|stk|skr|t\\.?e\\.?t\\.?t|s\\.?t\\.?t|son\\s+(?:kullanma|kullanım|tüketim|tuketim)(?:\\s+tarihi)?|son\\s+tarihi?|tarihi?)${NOT_WORD_AFTER}[.:]?`,
  "giu",
);

const COUNT_WORDS: Record<string, string> = {
  adet: "adet", ad: "adet", tane: "adet", paket: "paket", pkt: "paket", pk: "paket", kutu: "kutu", şişe: "şişe", sise: "şişe",
  koli: "koli", rulo: "rulo", kavanoz: "kavanoz", poşet: "poşet", poset: "poşet", set: "set", çift: "çift", cift: "çift", tüp: "tüp", tup: "tüp",
};
const MEASURE_WORDS = ["kg", "kilo", "kilogram", "gr", "gram", "grm", "g", "litre", "ltr", "lt", "l", "ml", "mililitre"];
const alternatives = (words: string[]) => [...words].sort((a, b) => b.length - a.length).join("|");
const NUM = "(\\d+(?:[.,]\\d+)?)";
const COUNT_RE = new RegExp(`${NOT_WORD_BEFORE}${NUM}\\s*(${alternatives(Object.keys(COUNT_WORDS))})${NOT_WORD_AFTER}\\.?`, "iu");
const MEASURE_RE = new RegExp(`${NOT_WORD_BEFORE}${NUM}\\s*(${alternatives(MEASURE_WORDS)})${NOT_WORD_AFTER}`, "iu");
/** "6x75 g", "4 x 1 L": paketteki adet ve birinin boyu */
const MULTI_RE = new RegExp(`${NOT_WORD_BEFORE}(\\d{1,3})\\s*[x×]\\s*${NUM}\\s*(${alternatives(MEASURE_WORDS)})${NOT_WORD_AFTER}`, "iu");
/** "3'lü", "6’lı paket", "4lü" */
export const BUNDLE_RE = new RegExp(`${NOT_WORD_BEFORE}(\\d{1,3})\\s*['’‘\`´]?\\s*l[ıiİuü]${NOT_WORD_AFTER}(?:\\s+paket${NOT_WORD_AFTER})?`, "iu");
/** "2 x Makarna", "Makarna x2" */
const TIMES_RE = new RegExp(`${NOT_WORD_BEFORE}(?:(\\d+)\\s*[x×]\\s*(?=[\\p{L}\\d])|[x×]\\s*(\\d+)${NOT_WORD_AFTER})`, "iu");
const BARE_RE = /^(\d{1,4})\s+(?=\p{L})|(?<=\p{L}\)?[\s:]+)(\d{1,4})$/u;

const num = (s: string) => {
  const n = Number(s.replace(",", "."));
  return Number.isFinite(n) && n > 0 && n <= 100_000 ? n : null;
};

const tidy = (s: string) =>
  s
    .replace(/\s+/g, " ")
    .replace(/\(\s*\)/g, "")
    .replace(/^[\s\-–—:;,.*•|]+|[\s\-–—:;,.*•|]+$/gu, "")
    .replace(/\s+([,;:])/g, "$1")
    .trim();

function markerType(rest: string): PasteDateType | null {
  const m = rest.match(MARKER_RE);
  if (!m) return null;
  const s = normalizeTr(m[0]).replace(/[^a-z]/g, "");
  if (s === "tett") return "TETT";
  if (s === "stt" || s.startsWith("sontuketim")) return "STT";
  return /^(skt|sky|stk|skr|sonkullan)/.test(s) ? "SKT" : null;
}

export function parsePasteLine(raw: string, today: string): PasteLine | null {
  const text = raw.replace(/\s+/g, " ").trim().slice(0, 200);
  // Madde imi ve sıra numarası ("- ", "• ", "3) ")
  let rest = text.replace(/^(?:[-–—*•·▪☐☑✓]\s*|\d{1,3}\)\s*)+/u, "");
  if (!/\p{L}/u.test(rest)) return null;

  let date: PasteLine["date"] = null;
  let badDate: string | null = null;
  for (const re of DATE_RES) {
    const m = rest.match(re);
    if (!m) continue;
    const parsed = parseDateInput(m[0]);
    const year = Number(parsed?.iso.slice(0, 4));
    const thisYear = Number(today.slice(0, 4));
    if (parsed && year >= thisYear - 10 && year <= thisYear + 40) date = parsed;
    else badDate = m[0];
    rest = `${rest.slice(0, m.index)} ${rest.slice(m.index! + m[0].length)}`;
    break;
  }
  // Bölüm başlığı: "Raf 1:"
  if (!date && !badDate && /:\s*$/.test(rest)) return null;

  // "Tarihi" gibi genel sözcükler ancak satırda tarih varsa işarettir
  const dateType = date || badDate ? markerType(rest) : null;
  if (date || badDate) rest = rest.replace(MARKER_RE, " ");

  let quantity: number | null = null;
  let unit: string | null = null;
  let pack: PasteLine["pack"] = null;
  const cut = (m: RegExpMatchArray) => {
    rest = `${rest.slice(0, m.index)} ${rest.slice(m.index! + m[0].length)}`;
  };
  const multi = rest.match(MULTI_RE);
  const pieceSize = multi ? num(multi[2]) : null;
  let inner: number | null = null;
  if (multi && pieceSize !== null && Number(multi[1]) > 0) {
    inner = Number(multi[1]);
    pack = { size: Math.round(inner * pieceSize * 1000) / 1000, unit: normalizeUnit(multi[3]), whole: true };
    cut(multi);
  }
  const bundle = rest.match(BUNDLE_RE);
  // "6x75 g 6'lı paket": aynı bilgi iki kez yazılmış
  if (bundle && inner === Number(bundle[1])) cut(bundle);
  else if (bundle && inner === null && Number(bundle[1]) > 1) inner = Number(bundle[1]);
  const times = rest.match(TIMES_RE);
  const count = times ? null : rest.match(COUNT_RE);
  if (times) {
    quantity = num(times[1] ?? times[2]);
    unit = "adet";
    cut(times);
  } else if (count) {
    quantity = num(count[1]);
    unit = COUNT_WORDS[count[2].toLocaleLowerCase("tr")] ?? "adet";
    cut(count);
  }
  if (pack && inner !== null && quantity === null) {
    // Ayrıca adet yazmıyor: "Ton 6x75 g" altı kutudur
    quantity = inner;
    unit = "adet";
    pack = { size: Math.round((pack.size / inner) * 1000) / 1000, unit: pack.unit };
    inner = null;
  }
  const measure = pack ? null : rest.match(MEASURE_RE);
  if (measure) {
    const size = num(measure[1]);
    const measureUnit = normalizeUnit(measure[2]);
    if (size !== null) {
      if (quantity !== null) pack = { size, unit: measureUnit };
      else {
        quantity = size;
        unit = measureUnit;
      }
      cut(measure);
    }
  }
  if (quantity === null) {
    const bare = tidy(rest).match(BARE_RE);
    if (bare) {
      quantity = num(bare[1] ?? bare[2]);
      rest = tidy(rest).replace(BARE_RE, " ");
    }
  }

  const name = tidy(rest)
    .slice(0, 120)
    .replace(/(?<![\p{L}\p{N}])a{2,3}(?=\s+pil)/giu, (s) => s.toUpperCase());
  if (!/\p{L}{2}/u.test(name) || (quantity === null && !date && !badDate)) return null;
  return { text, name: name[0].toLocaleUpperCase("tr") + name.slice(1), quantity, unit: quantity === null ? null : unit, pack, inner, date, dateType, badDate };
}

export function parsePaste(input: string, today: string): ParsedPaste {
  const lines: PasteLine[] = [];
  const skipped: string[] = [];
  let truncated = false;
  for (const raw of input.slice(0, PASTE_MAX_CHARS).split(/\r?\n|\u2028/)) {
    if (!raw.trim()) continue;
    const line = parsePasteLine(raw, today);
    if (!line) skipped.push(raw.trim().slice(0, 120));
    else if (lines.length < PASTE_MAX_ROWS) lines.push(line);
    else truncated = true;
  }
  return { lines, skipped, truncated: truncated || input.length > PASTE_MAX_CHARS };
}

/**
 * Paket boyutu yazan metin: "BALDO PİRİNÇ 1KG" → 1 kg, "SU 6X1,5L" → 9 L. İki ürünlü pakette boyutlar toplanır
 * ("TAHİN 470 G + PEKMEZ 600 G 2'Lİ" → 1070 g, `combined`).
 */
export function packFromText(text: string | null): { size: number; unit: string; combined?: true } | null {
  if (!text) return null;
  const m = text.match(new RegExp(`(?<![\\p{L}\\d.,])(?:(\\d+)\\s*[x×]\\s*)?${NUM}\\s*(${alternatives(MEASURE_WORDS)})${NOT_WORD_AFTER}`, "iu"));
  const size = m ? num(m[2]) : null;
  if (!m || size === null) return null;
  const pack = { size: size * (m[1] ? Number(m[1]) : 1), unit: normalizeUnit(m[3]) };
  const more = text.slice(m.index! + m[0].length).match(new RegExp(`^\\s*\\+[\\p{L}\\s.]*?(?<![\\p{L}\\d.,])${NUM}\\s*(${alternatives(MEASURE_WORDS)})${NOT_WORD_AFTER}`, "iu"));
  const second = more ? num(more[1]) : null;
  return more && second !== null && normalizeUnit(more[2]) === pack.unit ? { ...pack, size: pack.size + second, combined: true } : pack;
}
