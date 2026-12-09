/**
 * CSV dışa aktarımında formül enjeksiyonu (OWASP): `=`, `+`, `-`, `@`, sekme ve satır başıyla başlayan metin
 * hücrelerine `'` eklenir; sayılar ve sıradan metin değişmez.
 */
import { describe, expect, it } from "vitest";
import type { ExportData } from "@/lib/export/types";
import { buildExportCsv, buildExportWorkbook, csvCell, LIST_SHEET, neutralizeCsvFormula } from "@/lib/export/xlsx";
import { parseCsv, stripBom } from "@/lib/import/csv";

describe("neutralizeCsvFormula / csvCell", () => {
  it.each([
    ["=HYPERLINK(\"http://kotu.example\",\"tıkla\")", "'=HYPERLINK(\"http://kotu.example\",\"tıkla\")"],
    ["+90 555", "'+90 555"],
    ["-2+3", "'-2+3"],
    ["@SUM(A1:A2)", "'@SUM(A1:A2)"],
    ["\t=1+1", "'\t=1+1"],
    ["\r=1+1", "'\r=1+1"],
  ])("%j → %j", (input, expected) => {
    expect(neutralizeCsvFormula(input)).toBe(expected);
    expect(csvCell(input)).toBe(expected);
  });

  it("sıradan metin, sayılar ve mantıksal değerler değişmez", () => {
    expect(csvCell("Su (5 L)")).toBe("Su (5 L)");
    expect(csvCell("a=b")).toBe("a=b");
    expect(csvCell("")).toBe("");
    expect(csvCell(-5)).toBe("-5");
    expect(csvCell(12.5)).toBe("12.5");
    expect(csvCell(true)).toBe("TRUE");
    expect(csvCell(false)).toBe("FALSE");
  });
});

const data: ExportData = {
  householdName: "Evimiz",
  planName: "Ev — 14 gün",
  planDays: 14,
  today: "2026-12-09",
  items: [
    {
      slug: "su",
      name: "=cmd|' /C calc'!A0",
      category: "Su",
      unit: "L",
      target: { quantity: 42, unit: "L", isOverride: false },
      source: "@Market",
      storageHint: null,
      priority: "kritik",
      inStock: true,
      earliestExpiry: { iso: "2026-12-01", precision: "day" },
      checkIntervalDays: null,
      note: "-dikkat; +uyarı",
    },
  ],
  lots: [],
  orders: [],
};

describe("buildExportCsv", () => {
  it("kötü niyetli hücreler metin olarak kalır; negatif 'Kalan gün' sayı olarak kalır", () => {
    const csv = buildExportCsv(data);
    const rows = parseCsv(stripBom(csv), ";");
    const row = rows[1];
    expect(row[1]).toBe("'=cmd|' /C calc'!A0");
    expect(row[3]).toBe("'@Market");
    expect(row[8]).toBe("-8");
    expect(row[10]).toBe("'-dikkat; +uyarı");
    for (const cell of rows.flat()) expect(cell).not.toMatch(/^[=+@\t\r]/);
  });

  it("Excel dosyasında hücreler formül değil metin olarak yazılır (içe aktarılabilir Liste değişmedi)", async () => {
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await buildExportWorkbook(data)) as unknown as ArrayBuffer);
    const cell = wb.getWorksheet(LIST_SHEET)!.getRow(5).getCell(2);
    expect(cell.type).toBe(ExcelJS.ValueType.String);
    expect(cell.value).toBe("=cmd|' /C calc'!A0");
  });
});
