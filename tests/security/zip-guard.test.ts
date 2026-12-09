/**
 * ZIP bombası denetimi (lib/import/zip-guard.ts) ve içe aktarmada satır sınırı.
 * Testler küçük ZIP arşivlerini elle kurar: boyutlar ve sayılar istenildiği gibi "yalan" söyletilebilir.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { crc32, deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { ImportFileError, MAX_IMPORT_ROWS, readCsv, readImportFile, readWorkbook } from "@/lib/import/xlsx";
import { assertSafeZip, inspectZip, XLSX_ZIP_LIMITS, ZipGuardError, type ZipProblem } from "@/lib/import/zip-guard";

const MB = 1024 * 1024;
const FIXTURE = path.resolve(__dirname, "../fixtures/kiler-ornek.xlsx");

interface TestEntry {
  name: string;
  data: Buffer;
  /** 0 = STORE, 8 = DEFLATE (varsayılan) */
  method?: number;
  /** Merkez dizine yazılacak (sahte) açılmış boyut */
  declaredSize?: number;
  flags?: number;
}

interface BuildOptions {
  /** EOCD'deki girdi sayısı (varsayılan: gerçek sayı) */
  declaredEntries?: number;
  /** EOCD'den önce ZIP64 konum kaydı ekle */
  zip64Locator?: boolean;
  /** Arşivin önüne eklenecek bayt (ör. kendiliğinden açılan arşiv) */
  prefix?: Buffer;
}

function u16(n: number) {
  const b = Buffer.alloc(2);
  b.writeUInt16LE(n);
  return b;
}
function u32(n: number) {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(n >>> 0);
  return b;
}

/** Elle ZIP arşivi kurar (yerel başlıklar + merkez dizin + EOCD). */
function buildZip(entries: TestEntry[], opts: BuildOptions = {}): Buffer {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  const push = (b: Buffer) => {
    parts.push(b);
    offset += b.length;
  };
  for (const e of entries) {
    const method = e.method ?? 8;
    const body = method === 8 ? deflateRawSync(e.data) : e.data;
    const name = Buffer.from(e.name, "utf8");
    const crc = crc32(e.data);
    const size = e.declaredSize ?? e.data.length;
    const flags = e.flags ?? 0;
    const local = Buffer.concat([
      u32(0x04034b50), u16(20), u16(flags), u16(method), u16(0), u16(0), u32(crc),
      u32(body.length), u32(size), u16(name.length), u16(0), name,
    ]);
    const localOffset = offset;
    push(local);
    push(body);
    central.push(
      Buffer.concat([
        u32(0x02014b50), u16(20), u16(20), u16(flags), u16(method), u16(0), u16(0), u32(crc),
        u32(body.length), u32(size), u16(name.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(localOffset), name,
      ]),
    );
  }
  const cd = Buffer.concat(central);
  const cdOffset = offset;
  push(cd);
  if (opts.zip64Locator) push(Buffer.concat([u32(0x07064b50), u32(0), Buffer.alloc(8), u32(1)]));
  const count = opts.declaredEntries ?? entries.length;
  push(Buffer.concat([u32(0x06054b50), u16(0), u16(0), u16(count), u16(count), u32(cd.length), u32(cdOffset), u16(0)]));
  const zip = Buffer.concat(parts);
  return opts.prefix ? Buffer.concat([opts.prefix, zip]) : zip;
}

function problem(fn: () => unknown): ZipProblem | "ok" {
  try {
    fn();
    return "ok";
  } catch (e) {
    if (e instanceof ZipGuardError) return e.code;
    throw e;
  }
}

const text = (s: string) => Buffer.from(s, "utf8");

describe("inspectZip / assertSafeZip", () => {
  it("küçük, düzgün arşiv geçer (DEFLATE ve STORE)", () => {
    const zip = buildZip([
      { name: "[Content_Types].xml", data: text("<Types/>".repeat(50)) },
      { name: "xl/workbook.xml", data: text("<workbook/>"), method: 0 },
    ]);
    const summary = assertSafeZip(zip);
    expect(summary.entries.map((e) => [e.name, e.method])).toEqual([
      ["[Content_Types].xml", 8],
      ["xl/workbook.xml", 0],
    ]);
    expect(summary.totalUncompressed).toBe(400 + 11);
  });

  it("gerçek .xlsx örneği geçer", () => {
    const summary = assertSafeZip(readFileSync(FIXTURE));
    expect(summary.entries.length).toBeGreaterThan(3);
    expect(summary.entries.some((e) => e.name.startsWith("xl/worksheets/"))).toBe(true);
  });

  it("ZIP olmayan girdi reddedilir", () => {
    expect(problem(() => inspectZip(text("Kategori,Ürün\nSu,Pet şişe\n")))).toBe("not_zip");
    expect(problem(() => inspectZip(new Uint8Array(10)))).toBe("not_zip");
    expect(problem(() => inspectZip(new Uint8Array(0)))).toBe("not_zip");
  });

  it("ZIP64 reddedilir", () => {
    const one = [{ name: "a.xml", data: text("<a/>") }];
    expect(problem(() => inspectZip(buildZip(one, { zip64Locator: true })))).toBe("zip64");
    expect(problem(() => inspectZip(buildZip(one, { declaredEntries: 0xffff })))).toBe("zip64");
    expect(problem(() => inspectZip(buildZip([{ name: "a.xml", data: text("<a/>"), declaredSize: 0xffffffff }])))).toBe("zip64");
  });

  it("şifreli girdi ve bilinmeyen sıkıştırma reddedilir", () => {
    expect(problem(() => inspectZip(buildZip([{ name: "a", data: text("x"), flags: 1 }])))).toBe("unsupported");
    expect(problem(() => inspectZip(buildZip([{ name: "a", data: text("x"), method: 12 }])))).toBe("unsupported");
  });

  it(`en fazla ${XLSX_ZIP_LIMITS.maxEntries} girdi`, () => {
    const entries = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `f${i}`, data: Buffer.alloc(0), method: 0 }));
    expect(problem(() => assertSafeZip(buildZip(entries(XLSX_ZIP_LIMITS.maxEntries))))).toBe("ok");
    expect(problem(() => inspectZip(buildZip(entries(XLSX_ZIP_LIMITS.maxEntries + 1))))).toBe("too_many_entries");
  });

  it("tek girdi 25 MB'ı, toplam 40 MB'ı aşamaz (bildirilen boyut)", () => {
    expect(problem(() => inspectZip(buildZip([{ name: "a", data: text("x"), declaredSize: 25 * MB + 1 }])))).toBe("entry_too_large");
    const big = (name: string) => ({ name, data: text("x"), declaredSize: 20 * MB });
    expect(problem(() => inspectZip(buildZip([big("a"), big("b"), big("c")])))).toBe("too_large");
  });

  it("toplam sıkıştırma oranı 100:1'i aşamaz", () => {
    // 2 MB sıfır ~2 KB'a sıkışır (~1000:1)
    expect(problem(() => inspectZip(buildZip([{ name: "sheet.xml", data: Buffer.alloc(2 * MB) }])))).toBe("ratio");
    // Küçük arşivde oran önemsenmez
    expect(problem(() => inspectZip(buildZip([{ name: "sheet.xml", data: Buffer.alloc(200 * 1024) }])))).toBe("ok");
  });

  it("merkez dizinde küçük gösterilip büyük açılan girdi yakalanır", () => {
    const liar = buildZip([{ name: "sheet.xml", data: Buffer.alloc(1 * MB), declaredSize: 1000 }]);
    // Bildirilen boyutlar zararsız görünür…
    expect(problem(() => inspectZip(liar))).toBe("ok");
    // …ama gerçekten açınca bildirilenden büyük çıkar
    expect(problem(() => assertSafeZip(liar))).toBe("too_large");
  });

  it("bildirilenden küçük açılan ya da bozuk girdi reddedilir", () => {
    expect(problem(() => assertSafeZip(buildZip([{ name: "a", data: text("abc"), declaredSize: 10 }])))).toBe("corrupt");
    expect(problem(() => assertSafeZip(buildZip([{ name: "a", data: text("abc"), method: 0, declaredSize: 10 }])))).toBe("corrupt");
  });

  it("girdi sayısı tutmayan ya da önüne veri eklenmiş arşiv reddedilir", () => {
    const two = [
      { name: "a", data: text("a") },
      { name: "b", data: text("b") },
    ];
    expect(problem(() => inspectZip(buildZip(two, { declaredEntries: 1 })))).toBe("corrupt");
    expect(problem(() => inspectZip(buildZip(two, { declaredEntries: 3 })))).toBe("corrupt");
    expect(problem(() => inspectZip(buildZip(two, { prefix: Buffer.alloc(64) })))).toBe("corrupt");
  });
});

describe("içe aktarmada ZIP denetimi ve satır sınırı", () => {
  it("ZIP bombası exceljs'e verilmeden Türkçe hatayla reddedilir", async () => {
    const bomb = buildZip([{ name: "xl/worksheets/sheet1.xml", data: Buffer.alloc(2 * MB) }]);
    await expect(readWorkbook(bomb)).rejects.toThrow(ImportFileError);
    await expect(readImportFile(bomb, "liste.xlsx")).rejects.toThrow(/çok büyük/);
    const liar = buildZip([{ name: "xl/worksheets/sheet1.xml", data: Buffer.alloc(MB), declaredSize: 10 }]);
    await expect(readImportFile(liar, "liste.xlsx")).rejects.toThrow(/çok büyük/);
  });

  it("bozuk ZIP geçersiz .xlsx sayılır", async () => {
    const broken = buildZip([{ name: "a", data: text("abc") }], { declaredEntries: 2 });
    await expect(readImportFile(broken, "liste.xlsx")).rejects.toThrow("geçerli bir .xlsx çalışma kitabı değil");
  });

  it(`en fazla ${MAX_IMPORT_ROWS} dolu satır`, () => {
    const csv = (rows: number) =>
      ["Kategori,Ürün,Miktar", ...Array.from({ length: rows - 1 }, (_, i) => `Su,Pet şişe ${i},1`)].join("\n");
    expect(readCsv(csv(MAX_IMPORT_ROWS)).listRows).toHaveLength(MAX_IMPORT_ROWS - 1);
    expect(() => readCsv(csv(MAX_IMPORT_ROWS + 1))).toThrow(ImportFileError);
    expect(() => readCsv(csv(MAX_IMPORT_ROWS + 1))).toThrow(/çok fazla dolu satır/);
    // Boş satırlar sayılmaz
    expect(readCsv(`${csv(10)}${"\n,,".repeat(MAX_IMPORT_ROWS)}`).listRows).toHaveLength(9);
  });
});
