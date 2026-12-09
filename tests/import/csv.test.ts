import { describe, expect, it } from "vitest";
import { csvEscape, detectDelimiter, parseCsv, stripBom, toCsv } from "@/lib/import/csv";
import { readCsv, readImportFile } from "@/lib/import/xlsx";

const HEADER = "Kategori;Ürün;Miktar (14 gün);Nereden;Nerede saklanır;Öncelik;Tamam;SKT;Kalan gün;Kontrol;Not";

describe("parseCsv", () => {
  it("tırnaklar, kaçışlı tırnak, ayırıcı içeren alan, satır sonları", () => {
    const rows = parseCsv('a;b;c\r\n"x;y";"he said ""hi""";3\r\n"multi\nline";;\n');
    expect(rows).toEqual([
      ["a", "b", "c"],
      ["x;y", 'he said "hi"', "3"],
      ["multi\nline", "", ""],
    ]);
  });
  it("virgül ve sekme ayırıcı", () => {
    expect(parseCsv('a,"b,c",d', ",")).toEqual([["a", "b,c", "d"]]);
    expect(parseCsv("a\tb\tc", "\t")).toEqual([["a", "b", "c"]]);
  });
  it("BOM temizlenir", () => {
    expect(stripBom("﻿abc")).toBe("abc");
    expect(parseCsv("﻿Kategori;Ürün\nSu;İçme suyu")[0][0]).toBe("Kategori");
  });
});

describe("detectDelimiter", () => {
  it("; , ve sekme", () => {
    expect(detectDelimiter("a,b,c\n1,2,3")).toBe(",");
    expect(detectDelimiter("a;b;c\n1,5;2;3")).toBe(";");
    expect(detectDelimiter("a\tb\tc\n1\t2\t3")).toBe("\t");
  });
  it("tırnak içindeki ayırıcıları saymaz", () => {
    expect(detectDelimiter('"a,b";c;d\n1;2;3')).toBe(";");
  });
});

describe("toCsv", () => {
  it("gerekince tırnaklar ve geri okunur", () => {
    const rows = [
      ["a;b", 'q"x', "plain"],
      ["1", "", "line\nbreak"],
    ];
    const text = toCsv(rows, ";");
    expect(text).toBe('"a;b";"q""x";plain\r\n1;;"line\nbreak"');
    expect(parseCsv(text, ";")).toEqual(rows);
    expect(csvEscape("x")).toBe("x");
  });
});

describe("readCsv", () => {
  const csv =
    `﻿${HEADER}\r\n` +
    `Su;İçme suyu;"6 adet (≈114 L)";Su bayii;"Yaz: balkon · Kış: merdiven altı";Kritik;TRUE;08/2027;265;6 ayda bir;"Not; noktalı virgüllü"\r\n` +
    `;Hijyen suyu;42 L;Su bayii;Banyo;Önemli;FALSE;;;;\r\n` +
    `\r\n` +
    `GIDA;;;;;;;;;;\r\n` +
    `;Pirinç;2 kg;Migros;;Önemli;✓;Ağu 2027;;;\r\n`;

  it("başlık, boş satır, bölüm başlığı ve kategori devralma", () => {
    const parsed = readCsv(csv);
    expect(parsed.format).toBe("csv");
    expect(parsed.listHeaderRow).toBe(1);
    expect(parsed.listRows.map((r) => [r.rowNumber, r.category, r.product])).toEqual([
      [2, "Su", "İçme suyu"],
      [3, "Su", "Hijyen suyu"],
      [6, "Gıda", "Pirinç"],
    ]);
    expect(parsed.listRows[0]).toMatchObject({ quantity: "6 adet (≈114 L)", done: "TRUE", skt: "08/2027", check: "6 ayda bir", note: "Not; noktalı virgüllü" });
    expect(parsed.listRows[2].categoryFromSection).toBe(true);
    expect(parsed.ignoredRows).toEqual([{ sheet: "CSV", rowNumber: 5, reason: "Bölüm başlığı", text: "GIDA" }]);
  });

  it("readImportFile: bayt dizisi, virgüllü CSV", async () => {
    const fromBytes = await readImportFile(new TextEncoder().encode(csv), "liste.csv");
    expect(fromBytes.format).toBe("csv");
    expect(fromBytes.listRows).toHaveLength(3);
    const comma = await readImportFile(csv.replace(/;/g, ","), "liste.csv");
    expect(comma.listRows).toHaveLength(3);
    expect(comma.listRows[0].note).toBe("Not, noktalı virgüllü");
  });

  it("windows-1254 kodlu CSV", async () => {
    // "Ürün" = 0xDC 72 FC 6E, "İçme" = 0xDD E7 6D 65 (windows-1254)
    const bytes = new Uint8Array([
      ...Buffer.from("Kategori;", "latin1"),
      0xdc, 0x72, 0xfc, 0x6e,
      ...Buffer.from(";Miktar\r\nSu;", "latin1"),
      0xdd, 0xe7, 0x6d, 0x65,
      ...Buffer.from(" suyu;105 L\r\n", "latin1"),
    ]);
    const parsed = await readImportFile(bytes, "eski.csv");
    expect(parsed.listRows).toHaveLength(1);
    expect(parsed.listRows[0]).toMatchObject({ product: "İçme suyu", quantity: "105 L" });
  });

  it("başlık yoksa Türkçe hata", async () => {
    await expect(readImportFile("foo;bar\n1;2", "a.csv")).rejects.toThrow(/Kategori/);
  });

  it(".xls reddedilir", async () => {
    await expect(readImportFile(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 1, 2, 3]), "a.xls")).rejects.toThrow(/xls/);
  });
});
