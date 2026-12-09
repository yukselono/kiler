/**
 * Dışa aktarma (SPEC §5.11): `.xlsx` (Liste + Lotlar + Siparişler) ve `.csv` (yalnızca Liste).
 *
 * "Liste" sayfası içe aktarmayla aynı sütun düzenindedir (başlık satırları 1–3, başlık 4. satırda),
 * böylece dosya tablo yedeği olarak kullanılıp Kiler'e geri içe aktarılabilir.
 *
 * CSV: UTF-8 + BOM, ayırıcı `;` (Türkçe Excel'in liste ayırıcısı; ondalık virgülle çakışmaz),
 * CRLF satır sonu, yalnızca başlık + veri satırları (başlık satırları yok), "Tamam" TRUE/FALSE
 * (Google Sheets'in onay kutusu CSV çıktısıyla aynı). `=`, `+`, `-`, `@`, sekme ya da satır başıyla başlayan
 * metin hücrelerinin başına `'` eklenir (formül enjeksiyonu). Bu modül veritabanına erişmez.
 */
import ExcelJS from "exceljs";
import { diffDays, formatDateTr, formatLotDate, parseIso } from "@/lib/dates";
import { datePrecisionLabel, dateTypeLabel, lotStatusLabel, orderStatusLabel, priorityLabel } from "@/lib/i18n/tr";
import { toCsv } from "@/lib/import/csv";
import { formatCheckInterval, formatStorageHint } from "@/lib/import/mapping";
import { formatQuantityText } from "@/lib/import/parseQuantity";
import type { ExportData } from "./types";

export type { ExportData, ExportListItem, ExportLot, ExportOrder, ExportOrderLine } from "./types";

export const LIST_SHEET = "Liste";
export const LOTS_SHEET = "Lotlar";
export const ORDERS_SHEET = "Siparişler";
/** Liste sayfasında başlık satırı (kullanıcının tablosundaki gibi) */
export const LIST_HEADER_ROW = 4;

export function listHeaders(planDays: number | null): string[] {
  return [
    "Kategori",
    "Ürün",
    planDays ? `Miktar (${planDays} gün)` : "Miktar",
    "Nereden",
    "Nerede saklanır",
    "Öncelik",
    "Tamam",
    "SKT",
    "Kalan gün",
    "Kontrol",
    "Not",
  ];
}

export const LOT_HEADERS = ["Kalem", "Ürün", "Miktar", "Birim", "Tarih türü", "Tarih", "Hassasiyet", "Konum", "Durum", "Not"];
export const ORDER_HEADERS = ["Ürün", "Adet", "Tutar", "Listedeki kalem", "Teslim", "Durum", "Site", "Sipariş no", "Sipariş tarihi"];

export type ListCell = string | number | boolean;

/** Liste satırları (xlsx ve csv ortak): içe aktarmanın beklediği sütun sırasıyla. */
export function buildListRows(data: ExportData): ListCell[][] {
  return data.items.map((item) => [
    item.category,
    item.name,
    item.target ? formatQuantityText(item.target.quantity, item.target.unit) : "",
    item.source ?? "",
    formatStorageHint(item.storageHint),
    priorityLabel[item.priority] ?? item.priority,
    item.inStock,
    item.earliestExpiry ? formatLotDate(item.earliestExpiry.iso, item.earliestExpiry.precision) : "",
    item.earliestExpiry ? diffDays(data.today, item.earliestExpiry.iso) : "",
    formatCheckInterval(item.checkIntervalDays),
    item.note ?? "",
  ]);
}

function isoToExcelDate(iso: string | null): Date | null {
  if (!iso) return null;
  const { y, m, d } = parseIso(iso);
  return new Date(Date.UTC(y, m - 1, d));
}

const HEADER_FILL: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE8EEF4" } };

function styleHeader(row: ExcelJS.Row) {
  row.font = { bold: true };
  row.eachCell((cell) => {
    cell.fill = HEADER_FILL;
    cell.border = { bottom: { style: "thin", color: { argb: "FF9AA5B1" } } };
  });
}

function setWidths(ws: ExcelJS.Worksheet, widths: number[]) {
  widths.forEach((w, i) => (ws.getColumn(i + 1).width = w));
}

/** `.xlsx` dosyası: Liste + Lotlar + Siparişler. */
export async function buildExportWorkbook(data: ExportData): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Kiler";
  const stamp = isoToExcelDate(data.today) ?? new Date(0);
  wb.created = stamp;
  wb.modified = stamp;

  /* ---- Liste ---- */
  const headers = listHeaders(data.planDays);
  const list = wb.addWorksheet(LIST_SHEET, { views: [{ state: "frozen", ySplit: LIST_HEADER_ROW }] });
  list.getCell("A1").value = "Kiler — Ev acil durum stoğu";
  list.getCell("A1").font = { bold: true, size: 14 };
  const planText = data.planName ? `${data.planName}${data.planDays && !data.planName.includes(String(data.planDays)) ? ` (${data.planDays} gün)` : ""}` : null;
  list.getCell("A2").value = [data.householdName, planText].filter(Boolean).join(" · ");
  list.getCell("A3").value = `Dışa aktarma: ${formatDateTr(data.today)} · Bu dosya Kiler'e yeniden içe aktarılabilir.`;
  list.getCell("A3").font = { italic: true, color: { argb: "FF5F6B7A" } };
  const headerRow = list.getRow(LIST_HEADER_ROW);
  headerRow.values = headers;
  styleHeader(headerRow);
  const rows = buildListRows(data);
  rows.forEach((values, i) => {
    const row = list.getRow(LIST_HEADER_ROW + 1 + i);
    row.values = values;
  });
  list.autoFilter = { from: { row: LIST_HEADER_ROW, column: 1 }, to: { row: LIST_HEADER_ROW, column: headers.length } };
  setWidths(list, [14, 40, 18, 16, 30, 12, 8, 12, 10, 14, 40]);
  list.getColumn(7).alignment = { horizontal: "center" };

  /* ---- Lotlar ---- */
  const lots = wb.addWorksheet(LOTS_SHEET, { views: [{ state: "frozen", ySplit: 1 }] });
  styleHeader(lots.addRow(LOT_HEADERS));
  for (const l of data.lots) {
    lots.addRow([
      l.itemName,
      l.productName ?? "",
      l.quantity,
      l.unit,
      dateTypeLabel[l.dateType] ?? l.dateType,
      l.expiresOn ? formatLotDate(l.expiresOn, l.precision) : "",
      l.expiresOn && l.precision ? datePrecisionLabel[l.precision] : "",
      l.location ?? "",
      lotStatusLabel[l.status] ?? l.status,
      l.note ?? "",
    ]);
  }
  lots.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: LOT_HEADERS.length } };
  setWidths(lots, [36, 24, 10, 8, 10, 12, 11, 20, 12, 40]);

  /* ---- Siparişler ---- */
  const ords = wb.addWorksheet(ORDERS_SHEET, { views: [{ state: "frozen", ySplit: 1 }] });
  styleHeader(ords.addRow(ORDER_HEADERS));
  for (const o of data.orders) {
    for (const line of o.lines) {
      ords.addRow([
        line.title,
        line.quantity,
        line.amount,
        line.itemName ?? "",
        isoToExcelDate(line.eta),
        orderStatusLabel[o.status] ?? o.status,
        o.site,
        o.orderNo ?? "",
        isoToExcelDate(o.orderedOn),
      ]);
    }
  }
  ords.getColumn(3).numFmt = "#,##0.00";
  ords.getColumn(5).numFmt = "dd.mm.yyyy";
  ords.getColumn(9).numFmt = "dd.mm.yyyy";
  ords.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: ORDER_HEADERS.length } };
  setWidths(ords, [36, 8, 12, 30, 12, 14, 16, 18, 14]);

  const out = await wb.xlsx.writeBuffer();
  return Buffer.from(out as ArrayBuffer);
}

/** Hesap tablosunun formül olarak yorumlayabileceği başlangıç karakterleri (CSV formül enjeksiyonu, OWASP). */
const FORMULA_START = /^[=+\-@\t\r]/;

/**
 * Metin hücresini CSV için zararsızlaştırır: `=`, `+`, `-`, `@`, sekme ya da satır başıyla başlıyorsa başına `'`
 * eklenir; Excel / Sheets / LibreOffice hücreyi formül değil metin olarak açar. Sayılar (ör. negatif "Kalan gün")
 * olduğu gibi kalır.
 */
export function neutralizeCsvFormula(text: string): string {
  return FORMULA_START.test(text) ? `'${text}` : text;
}

export function csvCell(v: ListCell): string {
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  if (typeof v === "number") return String(v);
  return neutralizeCsvFormula(v);
}

/** `.csv`: yalnızca Liste sayfası; UTF-8 BOM, `;` ayırıcı, CRLF. Metin hücreleri formül enjeksiyonuna karşı korunur. */
export function buildExportCsv(data: ExportData): string {
  const rows = [listHeaders(data.planDays).map(neutralizeCsvFormula), ...buildListRows(data).map((r) => r.map(csvCell))];
  return `\uFEFF${toCsv(rows, ";")}\r\n`;
}
