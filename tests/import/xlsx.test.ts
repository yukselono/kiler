import { readFileSync } from "node:fs";
import path from "node:path";
import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { readImportFile, readWorkbook } from "@/lib/import/xlsx";
import { SAMPLE_LIST, SAMPLE_ORDERS, sampleListRowNumbers } from "../fixtures/make-sample-sheet";

const FIXTURE = path.resolve(__dirname, "../fixtures/kiler-ornek.xlsx");

async function workbook(build: (wb: ExcelJS.Workbook) => void): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  build(wb);
  return Buffer.from((await wb.xlsx.writeBuffer()) as ArrayBuffer);
}

describe("örnek tablo (kiler-ornek.xlsx)", () => {
  it("başlık 4. satırda bulunur; satır numaraları korunur", async () => {
    const parsed = await readWorkbook(readFileSync(FIXTURE));
    expect(parsed.format).toBe("xlsx");
    expect(parsed.listSheet).toBe("Liste");
    expect(parsed.listHeaderRow).toBe(4);
    expect(parsed.ordersSheet).toBe("Siparişler");
    expect(parsed.ordersHeaderRow).toBe(2);
    expect(parsed.warnings).toEqual([]);

    const expected = sampleListRowNumbers().filter((x) => x.row.kind === "item");
    expect(parsed.listRows.map((r) => r.rowNumber)).toEqual(expected.map((x) => x.rowNumber));
    for (const { row, rowNumber } of expected) {
      if (row.kind !== "item") continue;
      const got = parsed.listRows.find((r) => r.rowNumber === rowNumber)!;
      expect(got.product).toBe(row.name);
    }
  });

  it("bölüm başlıkları, açıklama ve toplam satırı atlanır ama raporlanır", async () => {
    const parsed = await readWorkbook(readFileSync(FIXTURE));
    const headings = SAMPLE_LIST.filter((r) => r.kind === "heading").length;
    const reasons = parsed.ignoredRows.map((r) => r.reason);
    expect(reasons.filter((r) => r === "Bölüm başlığı")).toHaveLength(headings);
    expect(reasons).toContain("Açıklama satırı");
    expect(parsed.ignoredRows.find((r) => r.sheet === "Siparişler")?.reason).toBe("Toplam satırı");
  });

  it("hücre türleri: tarih + biçim, onay kutusu, sayı", async () => {
    const parsed = await readWorkbook(readFileSync(FIXTURE));
    const byName = (n: string) => parsed.listRows.find((r) => r.product === n)!;
    const konserve = byName("Hazır yemek konservesi");
    expect(konserve.skt).toBeInstanceOf(Date);
    expect((konserve.skt as Date).toISOString().slice(0, 10)).toBe("2027-03-31");
    expect(byName("Nohut konservesi").sktFormat).toBe("mm/yyyy");
    expect(byName("İçme suyu (damacana)")).toMatchObject({ skt: "08/2027", done: true, check: "6 ayda bir", category: "Su" });
    expect(byName("Kokusuz çamaşır suyu")).toMatchObject({ skt: 2027, done: "✓" });
    expect(byName("Aile buluşma noktası belirle").quantity).toBe(1);
    // Kategorisi boş satır, üstteki bölümden kategori alır
    expect(byName("Yedek şarj kablosu")).toMatchObject({ category: "Enerji", categoryFromSection: true });
  });

  it("Siparişler satırları", async () => {
    const parsed = await readWorkbook(readFileSync(FIXTURE));
    expect(parsed.orderRows).toHaveLength(SAMPLE_ORDERS.length);
    expect(parsed.orderRows[0]).toMatchObject({
      rowNumber: 3,
      title: "Erikli Su 5 L",
      quantity: 6,
      amount: 89.7,
      listItem: "İçme suyu (damacana)",
      status: "Teslim alındı",
      site: "Migros Sanal Market",
      orderNo: "MS-2026-11-0042",
    });
    expect(parsed.orderRows[0].eta).toBeInstanceOf(Date);
    expect(parsed.orderRows[3].amount).toBe("2.499,80 TL");
  });
});

describe("başlık algılama", () => {
  it("ilk 10 satırda, sütun sırası farklı olsa da", async () => {
    const buf = await workbook((wb) => {
      const ws = wb.addWorksheet("Stok");
      ws.getCell("A1").value = "Benim listem";
      ws.getRow(7).values = ["Not", "Ürün", "Tamam", "Kategori", "Miktar", "SKT", "Kalan gün"];
      ws.getRow(8).values = ["deneme", "Pil AA", true, "Enerji", "24 adet", "2031", 1500];
    });
    const parsed = await readWorkbook(buf);
    expect(parsed.listSheet).toBe("Stok");
    expect(parsed.listHeaderRow).toBe(7);
    expect(parsed.listRows).toHaveLength(1);
    expect(parsed.listRows[0]).toMatchObject({ rowNumber: 8, category: "Enerji", product: "Pil AA", quantity: "24 adet", done: true, skt: "2031", note: "deneme" });
    // Siparişler sayfası isteğe bağlıdır
    expect(parsed.ordersSheet).toBeNull();
    expect(parsed.orderRows).toEqual([]);
    expect(parsed.warnings).toEqual([]);
  });

  it("10. satırdan sonraki başlık bulunmaz", async () => {
    const buf = await workbook((wb) => {
      const ws = wb.addWorksheet("Liste");
      ws.getRow(12).values = ["Kategori", "Ürün", "Miktar"];
      ws.getRow(13).values = ["Su", "İçme suyu", "105 L"];
    });
    await expect(readWorkbook(buf)).rejects.toThrow(/Kategori/);
  });

  it("birleştirilmiş kategori hücresi alt satırlara yayılır; zengin metin ve formül", async () => {
    const buf = await workbook((wb) => {
      const ws = wb.addWorksheet("Liste");
      ws.getRow(1).values = ["Kategori", "Ürün", "Miktar (14 gün)", "Tamam", "Kalan gün"];
      ws.getCell("A2").value = "Enerji";
      ws.mergeCells("A2:A4");
      ws.getCell("B2").value = { richText: [{ text: "Kafa " }, { text: "lambası", font: { bold: true } }] };
      ws.getCell("C2").value = "3 adet";
      ws.getCell("B3").value = "Pil AA";
      ws.getCell("C3").value = { formula: "12*2", result: 24 };
      ws.getCell("B4").value = "Pil AAA";
      ws.getCell("D4").value = true;
      ws.getCell("E4").value = { formula: "1+1", result: 2 };
    });
    const parsed = await readImportFile(new Uint8Array(buf), "liste.xlsx");
    expect(parsed.listRows.map((r) => [r.category, r.product, r.quantity])).toEqual([
      ["Enerji", "Kafa lambası", "3 adet"],
      ["Enerji", "Pil AA", 24],
      ["Enerji", "Pil AAA", null],
    ]);
  });

  it("boş satırlar ve yalnızca 'Kalan gün' dolu satır veri sayılmaz", async () => {
    const buf = await workbook((wb) => {
      const ws = wb.addWorksheet("Liste");
      ws.getRow(1).values = ["Kategori", "Ürün", "Tamam", "Kalan gün"];
      ws.getRow(2).values = ["Su", "İçme suyu", true, 200];
      ws.getRow(3).values = [null, null, false, 0];
      ws.getRow(5).values = ["Gıda", "Pirinç", false];
    });
    const parsed = await readWorkbook(buf);
    expect(parsed.listRows.map((r) => r.rowNumber)).toEqual([2, 5]);
  });
});
