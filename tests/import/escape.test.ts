/** Dışa aktarmadaki formül enjeksiyonu kaçışı (baştaki ') içe aktarırken geri alınır. */
import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { unescapeCellValue, unescapeFormulaText } from "@/lib/import/escape";
import { parseMoney } from "@/lib/import/mapping";
import { readCsv, readWorkbook } from "@/lib/import/xlsx";

describe("formül kaçışının geri alınması", () => {
  it("yalnızca ' + (= + - @ sekme CR) baştaki tırnak kalkar", () => {
    expect(unescapeFormulaText("'=TOPLA(A1:A3)")).toBe("=TOPLA(A1:A3)");
    expect(unescapeFormulaText("'+90 555")).toBe("+90 555");
    expect(unescapeFormulaText("'-5")).toBe("-5");
    expect(unescapeFormulaText("'@kiler")).toBe("@kiler");
    expect(unescapeFormulaText("'\tsekme")).toBe("\tsekme");
    expect(unescapeFormulaText("'\rcr")).toBe("\rcr");
    // Diğerleri olduğu gibi
    expect(unescapeFormulaText("'Ahmet'in kutusu")).toBe("'Ahmet'in kutusu");
    expect(unescapeFormulaText("'")).toBe("'");
    expect(unescapeFormulaText("''=x")).toBe("''=x");
    expect(unescapeFormulaText("-5")).toBe("-5");
    expect(unescapeFormulaText("=1+1")).toBe("=1+1");
    expect(unescapeCellValue(-5)).toBe(-5);
    expect(unescapeCellValue(null)).toBeNull();
  });

  it("CSV: kaçışlı hücreler geri çözülür; '-5 sayı olarak -5", () => {
    const csv = ["Ürün;Adet;Tutar;Site", "'=HYPERLINK(\"x\");1;'-5;'@Migros", "Su;2;'-12,50;Migros"].join("\r\n");
    const parsed = readCsv(csv);
    expect(parsed.orderRows).toHaveLength(2);
    const [a, b] = parsed.orderRows;
    expect(a.title).toBe('=HYPERLINK("x")');
    expect(a.amount).toBe("-5");
    expect(parseMoney(a.amount)).toBe(-5);
    expect(a.site).toBe("@Migros");
    expect(parseMoney(b.amount)).toBe(-12.5);
  });

  it("XLSX: metin hücresindeki kaçış geri çözülür, sayı hücreleri değişmez", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Siparişler");
    ws.addRow(["Ürün", "Adet", "Tutar", "Site"]);
    ws.addRow(["'+Pil", 2, "'-5", "Migros"]);
    ws.addRow(["Su", 1, -7, "Migros"]);
    const buf = await wb.xlsx.writeBuffer();
    const parsed = await readWorkbook(new Uint8Array(buf as ArrayBuffer));
    const [a, b] = parsed.orderRows;
    expect(a.title).toBe("+Pil");
    expect(parseMoney(a.amount)).toBe(-5);
    expect(b.amount).toBe(-7);
  });
});
