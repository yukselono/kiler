/**
 * Tablo dosyası okuyucu (SPEC §5.11): Google Sheets'ten indirilen `.xlsx` ya da `.csv`.
 *
 * - "Liste" sayfası: başlık satırı ilk 10 satırda "Kategori" ve "Ürün" içeren ilk satırdır
 *   (kullanıcının tablosunda 4. satır). Sütunlar başlık metnine göre eşlenir (büyük/küçük harf ve
 *   Türkçe karakter duyarsız): Kategori, Ürün, Miktar (14 gün), Nereden, Nerede saklanır, Öncelik,
 *   Tamam, SKT, Kalan gün (yok sayılır), Kontrol, Not.
 * - "Siparişler" sayfası: ürün, adet, tutar, listedeki kalem, teslim, durum, site, sipariş no,
 *   sipariş tarihi.
 * - "Lotlar" sayfası (dışa aktarma): kalem, ürün, miktar, birim, tarih türü, tarih, hassasiyet, konum,
 *   durum, not. Yalnızca adı "Lot…" ile başlayan sayfada aranır ve sipariş aramasının dışında tutulur.
 * - Boş satırlar atlanır; bölüm başlığı (yalnızca kategori hücresi dolu), toplam ve açıklama satırları
 *   `ignoredRows` içinde raporlanır. Kategori hücresi boş satırlar üstteki kategoriyi devralır.
 *
 * Çıktı ham ama tiplenmiş satırlardır (gerçek satır numaralarıyla); eşleme `planImport`'ta yapılır.
 */
import ExcelJS from "exceljs";
import { parseCsv } from "./csv";
import { unescapeCellValue, unescapeFormulaText } from "./escape";
import { canonicalCategory, cellText, normalizeForMatch, parseDone } from "./mapping";
import type { IgnoredRow, ParsedImportFile, RawListRow, RawLotRow, RawOrderRow, SheetPrimitive } from "./types";
import { assertSafeZip, ZipGuardError } from "./zip-guard";

/** Dosya okunamadığında (biçim, başlık satırı…) kullanıcıya gösterilecek Türkçe hata. */
export class ImportFileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ImportFileError";
  }
}

export interface SheetCell {
  v: SheetPrimitive;
  /** Sayı biçimi (yalnızca xlsx) */
  fmt?: string | null;
}

export interface SheetRow {
  rowNumber: number;
  /** cells[0] = A sütunu */
  cells: (SheetCell | undefined)[];
}

export interface SheetData {
  name: string;
  rows: SheetRow[];
}

/** Başlık satırı yalnızca ilk bu kadar satırda aranır. */
export const HEADER_SEARCH_ROWS = 10;

/** Bir dosyada (tüm sayfalar) okunacak en fazla dolu satır. */
export const MAX_IMPORT_ROWS = 5000;

/** Çok büyük tabloları ayrıştırmadan önce reddeder. */
function assertRowLimit(sheets: SheetData[]): SheetData[] {
  const rows = sheets.reduce((n, s) => n + s.rows.length, 0);
  if (rows > MAX_IMPORT_ROWS) {
    throw new ImportFileError(
      `Dosyada çok fazla dolu satır var (${rows.toLocaleString("tr-TR")}; en çok ${MAX_IMPORT_ROWS.toLocaleString("tr-TR")}). Gereksiz sayfaları ya da satırları silip tekrar deneyin.`,
    );
  }
  return sheets;
}

/* ------------------------------------------------------------------ */
/* exceljs → düz hücre değerleri                                       */
/* ------------------------------------------------------------------ */

function primitiveOf(v: unknown): SheetPrimitive {
  if (v == null) return null;
  if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") return v;
  if (v instanceof Date) return isNaN(v.getTime()) ? null : v;
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    if (Array.isArray(o.richText)) return (o.richText as { text?: string }[]).map((t) => t.text ?? "").join("");
    if ("formula" in o || "sharedFormula" in o) {
      const r = o.result;
      if (r == null || (typeof r === "object" && !(r instanceof Date))) return null;
      return primitiveOf(r);
    }
    if ("hyperlink" in o) return primitiveOf(o.text);
    if ("error" in o) return null;
    if ("text" in o) return primitiveOf(o.text);
  }
  return null;
}

/** exceljs hücresi → düz değer. Birleştirilmiş hücrelerin ana hücre dışındakileri boş sayılır. */
export function excelCellValue(cell: ExcelJS.Cell): SheetPrimitive {
  if (cell.isMerged && cell.master && cell.master.address !== cell.address) return null;
  return primitiveOf(cell.value);
}

function worksheetToSheet(ws: ExcelJS.Worksheet): SheetData {
  const rows: SheetRow[] = [];
  ws.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    const cells: (SheetCell | undefined)[] = [];
    row.eachCell({ includeEmpty: false }, (cell, col) => {
      const v = unescapeCellValue(excelCellValue(cell));
      if (v === null || v === "") return;
      cells[col - 1] = { v, fmt: typeof cell.numFmt === "string" ? cell.numFmt : null };
    });
    if (cells.length) rows.push({ rowNumber, cells });
  });
  return { name: ws.name, rows };
}

function matrixToSheet(name: string, matrix: string[][]): SheetData {
  const rows: SheetRow[] = [];
  matrix.forEach((r, i) => {
    const cells: (SheetCell | undefined)[] = r.map((raw) => {
      const v = unescapeFormulaText(raw);
      return v.trim() === "" ? undefined : { v };
    });
    if (cells.some(Boolean)) rows.push({ rowNumber: i + 1, cells });
  });
  return { name, rows };
}

/* ------------------------------------------------------------------ */
/* Başlık algılama                                                     */
/* ------------------------------------------------------------------ */

type ListKey = "category" | "product" | "quantity" | "source" | "storage" | "priority" | "done" | "skt" | "remaining" | "check" | "note";
type OrderKey = "title" | "quantity" | "amount" | "listItem" | "eta" | "status" | "site" | "orderNo" | "orderedOn";

const LIST_COLUMNS: { key: ListKey; test: (h: string) => boolean }[] = [
  { key: "category", test: (h) => h.startsWith("kategori") || h === "grup" || h === "bolum" },
  { key: "product", test: (h) => h === "urun" || h.startsWith("urun ") || h === "urunler" || h === "kalem" || h === "malzeme" },
  { key: "quantity", test: (h) => h.startsWith("miktar") || h.startsWith("hedef") || h === "adet" },
  { key: "source", test: (h) => h.startsWith("nereden") || h.includes("magaza") || h === "kaynak" || h === "site" },
  { key: "storage", test: (h) => h.includes("sakla") || h === "konum" || h === "yer" || h === "nerede" || h.startsWith("nerede ") },
  { key: "priority", test: (h) => h.startsWith("oncelik") },
  { key: "done", test: (h) => h.startsWith("tamam") || h === "var mi" || h === "alindi" || h === "stokta" || h === "durum" },
  { key: "remaining", test: (h) => h.startsWith("kalan") },
  {
    key: "skt",
    test: (h) => h === "skt" || h.startsWith("skt ") || h.includes("son kullanma") || h === "tett" || h === "stt" || h.includes("tarih"),
  },
  { key: "check", test: (h) => h.startsWith("kontrol") },
  { key: "note", test: (h) => h === "not" || h === "notlar" || h.startsWith("not ") || h === "aciklama" },
];

const ORDER_COLUMNS: { key: OrderKey; test: (h: string) => boolean }[] = [
  { key: "listItem", test: (h) => h.includes("listedeki") || h.startsWith("kalem") || h.startsWith("liste") },
  { key: "orderNo", test: (h) => h.startsWith("siparis no") || h.includes("siparis numara") || h === "no" || h === "siparis" },
  { key: "orderedOn", test: (h) => (h.includes("siparis") && h.includes("tarih")) || h === "tarih" },
  { key: "eta", test: (h) => h.startsWith("teslim") || h.includes("tahmini") || h === "eta" },
  { key: "title", test: (h) => h === "urun" || h.startsWith("urun") || h === "aciklama" || h === "baslik" },
  { key: "quantity", test: (h) => h === "adet" || h.startsWith("adet") || h === "miktar" },
  { key: "amount", test: (h) => h.startsWith("tutar") || h.includes("fiyat") || h === "toplam" || h === "tl" || h === "ucret" },
  { key: "status", test: (h) => h.startsWith("durum") },
  { key: "site", test: (h) => h === "site" || h.startsWith("site") || h.includes("magaza") || h === "satici" },
];

function headerTexts(row: SheetRow): string[] {
  return row.cells.map((c) => (c ? normalizeForMatch(cellText(c.v) ?? "") : ""));
}

function mapColumns<K extends string>(texts: string[], columns: { key: K; test: (h: string) => boolean }[]): Partial<Record<K, number>> {
  const out: Partial<Record<K, number>> = {};
  texts.forEach((h, col) => {
    if (!h) return;
    for (const c of columns) {
      if (out[c.key] !== undefined) continue;
      if (c.test(h)) {
        out[c.key] = col;
        break;
      }
    }
  });
  return out;
}

export interface HeaderMatch<K extends string> {
  rowNumber: number;
  columns: Partial<Record<K, number>>;
}

/** "Liste" başlık satırı: ilk 10 satırda "Kategori" ve "Ürün" içeren ilk satır. */
export function findListHeader(sheet: SheetData): HeaderMatch<ListKey> | null {
  for (const row of sheet.rows) {
    if (row.rowNumber > HEADER_SEARCH_ROWS) break;
    const texts = headerTexts(row);
    if (!texts.some((h) => h.startsWith("kategori")) || !texts.some((h) => h === "urun" || h.startsWith("urun"))) continue;
    const columns = mapColumns(texts, LIST_COLUMNS);
    if (columns.category !== undefined && columns.product !== undefined) return { rowNumber: row.rowNumber, columns };
  }
  return null;
}

/** "Siparişler" başlık satırı: ilk 10 satırda "Ürün" ve en az iki sipariş sütunu olan ilk satır. */
export function findOrdersHeader(sheet: SheetData): HeaderMatch<OrderKey> | null {
  for (const row of sheet.rows) {
    if (row.rowNumber > HEADER_SEARCH_ROWS) break;
    const texts = headerTexts(row);
    if (texts.some((h) => h.startsWith("kategori"))) continue;
    const columns = mapColumns(texts, ORDER_COLUMNS);
    const others = (["quantity", "amount", "listItem", "eta", "status", "site", "orderNo", "orderedOn"] as const).filter(
      (k) => columns[k] !== undefined,
    ).length;
    if (columns.title !== undefined && others >= 2) return { rowNumber: row.rowNumber, columns };
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Satırlar                                                            */
/* ------------------------------------------------------------------ */

function rowSummary(row: SheetRow): string {
  return row.cells
    .map((c) => (c ? cellText(c.v) : null))
    .filter((t): t is string => Boolean(t))
    .join(" | ")
    .slice(0, 200);
}

const TOTAL_RE = /^(genel |ara )?toplam\b|^total\b|^sum\b/;

function readListRows(sheet: SheetData, header: HeaderMatch<ListKey>, ignored: IgnoredRow[]): RawListRow[] {
  const cols = header.columns;
  const mapped = new Set(Object.values(cols) as number[]);
  const out: RawListRow[] = [];
  let currentCategory: string | null = null;

  for (const row of sheet.rows) {
    if (row.rowNumber <= header.rowNumber) continue;
    const cell = (key: ListKey): SheetCell | undefined => {
      const i = cols[key];
      return i === undefined ? undefined : row.cells[i];
    };
    const text = (key: ListKey) => cellText(cell(key)?.v ?? null);
    const category = text("category");
    const product = text("product");
    const doneRaw = cell("done")?.v ?? null;
    // İşaretsiz onay kutusu (FALSE) boş sayılır: Google Sheets her satıra kutu koyar
    const others: ListKey[] = ["quantity", "source", "storage", "priority", "skt", "check", "note"];
    const othersNonEmpty = others.some((k) => text(k) !== null) || parseDone(doneRaw);
    const unmapped = row.cells.some((c, i) => c && !mapped.has(i) && cellText(c.v) !== null);

    if (!category && !product && !othersNonEmpty) {
      if (unmapped) ignored.push({ sheet: sheet.name, rowNumber: row.rowNumber, reason: "Sütunlar dışında içerik", text: rowSummary(row) });
      continue;
    }
    if (!product && !othersNonEmpty && category) {
      const isNote = category.length > 40 || /[:.!?]\s*$/.test(category) || category.includes(": ");
      if (!isNote) currentCategory = canonicalCategory(category) ?? category;
      ignored.push({ sheet: sheet.name, rowNumber: row.rowNumber, reason: isNote ? "Açıklama satırı" : "Bölüm başlığı", text: category });
      continue;
    }
    if (product && !category && !othersNonEmpty && canonicalCategory(product)) {
      currentCategory = canonicalCategory(product);
      ignored.push({ sheet: sheet.name, rowNumber: row.rowNumber, reason: "Bölüm başlığı", text: product });
      continue;
    }
    const productNorm = product ? normalizeForMatch(product) : "";
    if (product && TOTAL_RE.test(productNorm) && !category) {
      ignored.push({ sheet: sheet.name, rowNumber: row.rowNumber, reason: "Toplam satırı", text: rowSummary(row) });
      continue;
    }
    if (productNorm === "urun" && category && normalizeForMatch(category).startsWith("kategori")) {
      ignored.push({ sheet: sheet.name, rowNumber: row.rowNumber, reason: "Tekrarlanan başlık satırı", text: rowSummary(row) });
      continue;
    }

    const quantityCell = cell("quantity")?.v ?? null;
    out.push({
      rowNumber: row.rowNumber,
      category: category ?? currentCategory,
      categoryFromSection: !category && currentCategory !== null ? true : undefined,
      product,
      quantity: typeof quantityCell === "number" ? quantityCell : cellText(quantityCell),
      source: text("source"),
      storage: text("storage"),
      priority: text("priority"),
      done: doneRaw,
      skt: cell("skt")?.v ?? null,
      sktFormat: cell("skt")?.fmt ?? null,
      check: text("check"),
      note: text("note"),
    });
    if (category) currentCategory = canonicalCategory(category) ?? category;
  }
  return out;
}

function orderNoText(v: SheetPrimitive): string | null {
  if (typeof v === "number") return String(v);
  return cellText(v);
}

function readOrderRows(sheet: SheetData, header: HeaderMatch<OrderKey>, ignored: IgnoredRow[]): RawOrderRow[] {
  const cols = header.columns;
  const out: RawOrderRow[] = [];
  for (const row of sheet.rows) {
    if (row.rowNumber <= header.rowNumber) continue;
    const v = (key: OrderKey): SheetPrimitive => {
      const i = cols[key];
      return i === undefined ? null : (row.cells[i]?.v ?? null);
    };
    const title = cellText(v("title"));
    const listItem = cellText(v("listItem"));
    const site = cellText(v("site"));
    const orderNo = orderNoText(v("orderNo"));
    const amount = v("amount");
    const values = (Object.keys(cols) as OrderKey[]).map((k) => v(k)).filter((x) => cellText(x) !== null);
    if (!values.length) {
      if (row.cells.some((c) => c && cellText(c.v) !== null)) {
        ignored.push({ sheet: sheet.name, rowNumber: row.rowNumber, reason: "Sütunlar dışında içerik", text: rowSummary(row) });
      }
      continue;
    }
    const texts = row.cells.map((c) => (c ? normalizeForMatch(cellText(c.v) ?? "") : ""));
    const labelledTotal = (title && TOTAL_RE.test(normalizeForMatch(title))) || texts.some((t) => t === "toplam" || t === "genel toplam" || t === "total");
    const unlabelledTotal = !title && !listItem && !site && !orderNo && cellText(amount) !== null && cellText(v("quantity")) === null;
    if ((labelledTotal && !orderNo) || unlabelledTotal) {
      ignored.push({ sheet: sheet.name, rowNumber: row.rowNumber, reason: "Toplam satırı", text: rowSummary(row) });
      continue;
    }
    out.push({
      rowNumber: row.rowNumber,
      title,
      quantity: v("quantity"),
      amount,
      listItem,
      eta: v("eta"),
      status: cellText(v("status")),
      site,
      orderNo,
      orderedOn: v("orderedOn"),
    });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* "Lotlar" sayfası (dışa aktarılan dosyayı geri yükleme)              */
/* ------------------------------------------------------------------ */

type LotKey = "item" | "product" | "quantity" | "unit" | "dateType" | "date" | "precision" | "location" | "status" | "note";

const LOT_COLUMNS: { key: LotKey; test: (h: string) => boolean }[] = [
  { key: "item", test: (h) => h === "kalem" || h.startsWith("kalem ") || h === "katalog kalemi" },
  { key: "product", test: (h) => h === "urun" || h.startsWith("urun") || h === "marka" },
  { key: "quantity", test: (h) => h.startsWith("miktar") || h === "adet" },
  { key: "unit", test: (h) => h === "birim" },
  { key: "dateType", test: (h) => h.startsWith("tarih tur") || h === "tur" },
  { key: "date", test: (h) => h === "tarih" || h === "skt" || h.includes("son kullanma") || h === "tett" || h === "stt" },
  { key: "precision", test: (h) => h.startsWith("hassasiyet") },
  { key: "location", test: (h) => h === "konum" || h.startsWith("konum") || h === "yer" },
  { key: "status", test: (h) => h.startsWith("durum") },
  { key: "note", test: (h) => h === "not" || h === "notlar" || h.startsWith("not ") || h === "aciklama" },
];

/** "Lotlar" başlık satırı: ilk 10 satırda "Kalem" ve "Miktar" ile en az bir lot sütunu (birim, tarih, durum, konum). */
export function findLotsHeader(sheet: SheetData): HeaderMatch<LotKey> | null {
  for (const row of sheet.rows) {
    if (row.rowNumber > HEADER_SEARCH_ROWS) break;
    const texts = headerTexts(row);
    if (texts.some((h) => h.startsWith("kategori"))) continue;
    const columns = mapColumns(texts, LOT_COLUMNS);
    const others = (["unit", "date", "status", "location"] as const).filter((k) => columns[k] !== undefined).length;
    if (columns.item !== undefined && columns.quantity !== undefined && others >= 1) return { rowNumber: row.rowNumber, columns };
  }
  return null;
}

function findLotsSheet(sheets: SheetData[], listSheet: SheetData | null): { sheet: SheetData; header: HeaderMatch<LotKey> } | null {
  for (const s of sheets) {
    if (s === listSheet || !normalizeForMatch(s.name).startsWith("lot")) continue;
    const header = findLotsHeader(s);
    if (header) return { sheet: s, header };
  }
  return null;
}

function readLotRows(sheet: SheetData, header: HeaderMatch<LotKey>, ignored: IgnoredRow[]): RawLotRow[] {
  const cols = header.columns;
  const out: RawLotRow[] = [];
  for (const row of sheet.rows) {
    if (row.rowNumber <= header.rowNumber) continue;
    const cell = (key: LotKey): SheetCell | undefined => {
      const i = cols[key];
      return i === undefined ? undefined : row.cells[i];
    };
    const text = (key: LotKey) => cellText(cell(key)?.v ?? null);
    const item = text("item");
    const values = (Object.keys(cols) as LotKey[]).filter((k) => text(k) !== null);
    if (!values.length) {
      if (row.cells.some((c) => c && cellText(c.v) !== null)) {
        ignored.push({ sheet: sheet.name, rowNumber: row.rowNumber, reason: "Sütunlar dışında içerik", text: rowSummary(row) });
      }
      continue;
    }
    if (item && TOTAL_RE.test(normalizeForMatch(item))) {
      ignored.push({ sheet: sheet.name, rowNumber: row.rowNumber, reason: "Toplam satırı", text: rowSummary(row) });
      continue;
    }
    const quantity = cell("quantity")?.v ?? null;
    out.push({
      rowNumber: row.rowNumber,
      item,
      product: text("product"),
      quantity: typeof quantity === "number" ? quantity : cellText(quantity),
      unit: text("unit"),
      dateType: text("dateType"),
      date: cell("date")?.v ?? null,
      dateFormat: cell("date")?.fmt ?? null,
      precision: text("precision"),
      location: text("location"),
      status: text("status"),
      note: text("note"),
    });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Sayfaları ayrıştırma                                                */
/* ------------------------------------------------------------------ */

/** Sayfa listesinden Liste ve Siparişler satırlarını çıkarır (xlsx ve csv ortak yolu). */
export function parseSheets(sheets: SheetData[], format: "xlsx" | "csv"): ParsedImportFile {
  const ignoredRows: IgnoredRow[] = [];
  const warnings: string[] = [];
  const byName = (pred: (n: string) => boolean) => sheets.filter((s) => pred(normalizeForMatch(s.name)));

  let listSheet: SheetData | null = null;
  let listHeader: HeaderMatch<ListKey> | null = null;
  for (const s of [...byName((n) => n === "liste"), ...sheets]) {
    const h = findListHeader(s);
    if (h) {
      listSheet = s;
      listHeader = h;
      break;
    }
  }

  // "Lotlar" sayfası sipariş başlığına da benzer (Kalem, Ürün, Miktar, Tarih, Durum): önce o ayrılır
  const lots = findLotsSheet(sheets, listSheet);

  let ordersSheet: SheetData | null = null;
  let ordersHeader: HeaderMatch<OrderKey> | null = null;
  for (const s of [...byName((n) => n.startsWith("siparis")), ...sheets]) {
    if (s === listSheet || s === lots?.sheet) continue;
    const h = findOrdersHeader(s);
    if (h) {
      ordersSheet = s;
      ordersHeader = h;
      break;
    }
  }

  if (!listSheet && !ordersSheet && !lots) {
    throw new ImportFileError(
      "Tabloda içe aktarılacak sayfa bulunamadı. \"Liste\" sayfasının ilk 10 satırında \"Kategori\" ve \"Ürün\" başlıkları olmalı.",
    );
  }
  if (!listSheet) warnings.push("\"Liste\" sayfası bulunamadı; yalnızca siparişler içe aktarılacak.");
  else if (listHeader && listHeader.columns.quantity === undefined) warnings.push("\"Miktar\" sütunu bulunamadı; hedef miktarlar içe aktarılmayacak.");
  if (format === "xlsx" && !ordersSheet && sheets.some((s) => normalizeForMatch(s.name).startsWith("siparis"))) {
    warnings.push("\"Siparişler\" sayfasında başlık satırı bulunamadı (ürün, adet, tutar…); siparişler atlandı.");
  }

  const listRows = listSheet && listHeader ? readListRows(listSheet, listHeader, ignoredRows) : [];
  const orderRows = ordersSheet && ordersHeader ? readOrderRows(ordersSheet, ordersHeader, ignoredRows) : [];
  const lotRows = lots ? readLotRows(lots.sheet, lots.header, ignoredRows) : [];
  return {
    format,
    listSheet: listSheet?.name ?? null,
    ordersSheet: ordersSheet?.name ?? null,
    listHeaderRow: listHeader?.rowNumber ?? null,
    ordersHeaderRow: ordersHeader?.rowNumber ?? null,
    listRows,
    orderRows,
    lotsSheet: lots?.sheet.name ?? null,
    lotRows,
    ignoredRows,
    warnings,
  };
}

/* ------------------------------------------------------------------ */
/* Giriş noktaları                                                     */
/* ------------------------------------------------------------------ */

function toUint8(data: ArrayBuffer | Uint8Array): Uint8Array {
  return data instanceof Uint8Array ? data : new Uint8Array(data);
}

/** `.xlsx` çalışma kitabını okur (Buffer / ArrayBuffer / Uint8Array). */
export async function readWorkbook(data: ArrayBuffer | Uint8Array): Promise<ParsedImportFile> {
  const bytes = toUint8(data);
  // ZIP bombası: exceljs arşivi sınırsız açar; önce merkez dizin ve gerçek açılmış boyutlar denetlenir.
  try {
    assertSafeZip(bytes);
  } catch (err) {
    if (!(err instanceof ZipGuardError)) throw err;
    if (["too_many_entries", "too_large", "entry_too_large", "ratio"].includes(err.code)) {
      throw new ImportFileError(
        "Dosya açıldığında çok büyük (en çok 40 MB veri ve 2000 parça). Gereksiz sayfaları silip tekrar deneyin ya da .csv olarak indirin.",
      );
    }
    throw new ImportFileError("Dosya okunamadı: geçerli bir .xlsx çalışma kitabı değil.");
  }
  const wb = new ExcelJS.Workbook();
  try {
    // exceljs tipleri ArrayBuffer benzeri bir "Buffer" bekler; çalışma anında Node Buffer'ı kabul eder
    await wb.xlsx.load(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength) as unknown as ArrayBuffer);
  } catch {
    throw new ImportFileError("Dosya okunamadı: geçerli bir .xlsx çalışma kitabı değil.");
  }
  return parseSheets(assertRowLimit(wb.worksheets.map(worksheetToSheet)), "xlsx");
}

/** CSV metnini okur (ayırıcı otomatik: `,` `;` sekme). Liste ya da Siparişler tablosu olabilir. */
export function readCsv(text: string, sheetName = "CSV"): ParsedImportFile {
  return parseSheets(assertRowLimit([matrixToSheet(sheetName, parseCsv(text))]), "csv");
}

function decodeText(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    // Eski Türkçe Excel CSV'leri
    return new TextDecoder("windows-1254").decode(bytes);
  }
}

/**
 * Yüklenen dosyayı biçimine göre okur: zip imzası → xlsx, aksi halde CSV metni
 * (UTF-8, değilse Windows-1254). Metin verilirse doğrudan CSV sayılır.
 */
export async function readImportFile(data: ArrayBuffer | Uint8Array | string, fileName?: string): Promise<ParsedImportFile> {
  if (typeof data === "string") return readCsv(data);
  const bytes = toUint8(data);
  if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) {
    return readWorkbook(bytes);
  }
  if (bytes.length >= 4 && bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0) {
    throw new ImportFileError("Eski .xls biçimi desteklenmiyor; dosyayı .xlsx ya da .csv olarak kaydedin.");
  }
  if (fileName && /\.xlsx$/i.test(fileName)) throw new ImportFileError("Dosya okunamadı: geçerli bir .xlsx çalışma kitabı değil.");
  return readCsv(decodeText(bytes));
}
