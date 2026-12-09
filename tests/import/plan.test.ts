import { readFileSync } from "node:fs";
import path from "node:path";
import ExcelJS from "exceljs";
import { beforeAll, describe, expect, it } from "vitest";
import { loadCatalogSeed, toCatalogRow } from "@/lib/catalog/seed";
import { planImport } from "@/lib/import/plan";
import type { CatalogEntry, ImportPlan, ParsedImportFile, RawListRow } from "@/lib/import/types";
import { readWorkbook } from "@/lib/import/xlsx";
import { SAMPLE_ORDERS, SAMPLE_ORDERS_TOTAL, sampleListRowNumbers } from "../fixtures/make-sample-sheet";

const FIXTURE = path.resolve(__dirname, "../fixtures/kiler-ornek.xlsx");
const catalog: CatalogEntry[] = loadCatalogSeed().map((it, i) => toCatalogRow(it, i));

let parsed: ParsedImportFile;
let plan: ImportPlan;

beforeAll(async () => {
  parsed = await readWorkbook(readFileSync(FIXTURE));
  plan = planImport({
    listRows: parsed.listRows,
    orderRows: parsed.orderRows,
    catalog,
    ignoredRows: parsed.ignoredRows,
    warnings: parsed.warnings,
  });
});

const rowByName = (name: string) => {
  const r = plan.rows.find((x) => x.name === name);
  if (!r) throw new Error(`row not found: ${name}`);
  return r;
};
const itemBySlug = (slug: string) => {
  const i = plan.items.find((x) => x.slug === slug);
  if (!i) throw new Error(`item not found: ${slug}`);
  return i;
};

function listRow(partial: Partial<RawListRow> & { rowNumber: number; product: string }): RawListRow {
  return {
    category: null,
    quantity: null,
    source: null,
    storage: null,
    priority: null,
    done: null,
    skt: null,
    check: null,
    note: null,
    ...partial,
  };
}

describe("AC-IMP-01: her satır eşleşir ya da yeni kalem olur, hiçbiri sessizce düşmez", () => {
  it("sayılar tutar", () => {
    const s = plan.summary;
    expect(s.listRows).toBe(parsed.listRows.length);
    expect(s.matched + s.created + s.skipped).toBe(s.listRows);
    expect(plan.rows.map((r) => r.rowNumber)).toEqual(parsed.listRows.map((r) => r.rowNumber));
    expect(s.ignoredRows).toBe(parsed.ignoredRows.length);
  });

  it("ürün adı olan her satır eşleşir ya da yeni kalemdir; atlananların nedeni vardır", () => {
    for (const r of plan.rows) {
      if (r.name) expect(["match", "create"]).toContain(r.action);
      else expect(r).toMatchObject({ action: "skip", reason: "Ürün adı boş" });
      if (r.action !== "skip") {
        expect(r.itemKey).toBeTruthy();
        expect(plan.items.some((i) => i.key === r.itemKey && i.rows.includes(r.rowNumber))).toBe(true);
      }
    }
  });

  it("tablodaki boş olmayan her satır ya planda ya da atlananlar listesinde (nedeniyle)", async () => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(readFileSync(FIXTURE) as unknown as ArrayBuffer);
    const ws = wb.getWorksheet("Liste")!;
    const nonEmpty: number[] = [];
    ws.eachRow((row, n) => {
      if (n <= 4) return;
      let has = false;
      row.eachCell((cell) => {
        if (cell.isMerged && cell.master.address !== cell.address) return;
        const v = cell.value;
        if (v !== null && v !== undefined && v !== "" && v !== false) has = true;
      });
      if (has) nonEmpty.push(n);
    });
    const accounted = new Set([...plan.rows.map((r) => r.rowNumber), ...plan.ignored.filter((r) => r.sheet === "Liste").map((r) => r.rowNumber)]);
    expect(nonEmpty.length).toBeGreaterThan(100);
    for (const n of nonEmpty) expect(accounted.has(n), `satır ${n}`).toBe(true);
    for (const ig of plan.ignored) expect(ig.reason).toBeTruthy();
  });

  it("örnek tablodaki beklenen eşleşmeler (yazım farkları dahil)", () => {
    const byRow = new Map(plan.rows.map((r) => [r.rowNumber, r]));
    const misses: string[] = [];
    for (const { row, rowNumber } of sampleListRowNumbers()) {
      if (row.kind !== "item") continue;
      const p = byRow.get(rowNumber)!;
      const got = p.action === "skip" ? "skip" : p.action === "create" ? "new" : p.slug;
      if (got !== row.expect) misses.push(`${rowNumber} ${row.name}: beklenen ${row.expect}, gelen ${got}`);
    }
    expect(misses).toEqual([]);
    expect(plan.summary.newItems).toBe(sampleListRowNumbers().filter((x) => x.row.kind === "item" && x.row.expect === "new").length);
  });
});

describe("AC-IMP-02: alan eşlemeleri", () => {
  it("İçme suyu satırı", () => {
    const r = rowByName("İçme suyu (damacana)");
    expect(r).toMatchObject({
      action: "match",
      slug: "icme-suyu",
      priority: "kritik",
      preferredSource: "Su bayii",
      storageHint: { summer: "merdiven altı", winter: "merdiven altı" },
      checkIntervalDays: 180,
      done: true,
    });
    expect(r.quantity.target).toEqual({ quantity: 114, unit: "L", estimated: false });
    expect(r.lot).toMatchObject({ quantity: 114, unit: "L", expiresOn: "2027-08-31", precision: "month", dateType: "TETT", placeholder: false, needsCheck: false });
    expect(itemBySlug("icme-suyu")).toMatchObject({ target: { quantity: 114, unit: "L" }, checkIntervalDays: 180, priority: "kritik" });
  });

  it("6 ayda bir → 180, Yılda bir → 365, Ayda bir → 30, SKT'ye göre → null", () => {
    expect(rowByName("Kafa lambası").checkIntervalDays).toBe(180);
    expect(rowByName("İlk yardım çantası").checkIntervalDays).toBe(365);
    expect(rowByName("CO dedektörü (karbonmonoksit)").checkIntervalDays).toBe(30);
    expect(rowByName("Powerbank 20.000 mAh").checkIntervalDays).toBe(90);
    const ton = rowByName("Ton balığı");
    expect(ton.checkIntervalDays).toBeNull();
    expect(ton.warnings.join(" ")).not.toMatch(/Kontrol/);
  });

  it("öncelik etiketleri, Doktora sor", () => {
    expect(rowByName("Kavanoz mama (meyve püresi)").priority).toBe("doktora");
    expect(rowByName("Kokusuz çamaşır suyu").priority).toBe("iyi");
    expect(rowByName("Hijyen suyu (bidonlarda)").priority).toBe("onemli");
  });

  it("SKT: tarih hücresi, ay/yıl metni, okunamayan metin nota", () => {
    expect(rowByName("Hazır yemek konservesi").lot).toMatchObject({ expiresOn: "2027-03-31", precision: "day", dateType: "TETT" });
    expect(rowByName("Nohut konservesi").lot).toMatchObject({ expiresOn: "2027-09-30", precision: "month" });
    expect(rowByName("Makarna").lot).toMatchObject({ expiresOn: "2028-12-31", precision: "year" });
    expect(rowByName("Kokusuz çamaşır suyu").lot).toMatchObject({ expiresOn: "2027-12-31", precision: "year", dateType: "SKT", quantity: 1000, unit: "ml" });
    const serum = rowByName("Serum fizyolojik");
    expect(serum.note).toContain("SKT (tablo): kutuda yazıyor");
    expect(serum.lot).toMatchObject({ expiresOn: null, quantity: 20, unit: "adet" });
  });

  it("Tamam işaretli, miktar birime çevrilemiyor → yer tutucu lot (kontrol et)", () => {
    const r = rowByName("Koli bandı");
    expect(r.lot).toMatchObject({ quantity: 1, unit: "set", placeholder: true, needsCheck: true });
    expect(r.quantity.note).toBe("2 adet");
    expect(itemBySlug("koli-bandi-naylon").note).toContain("Miktar (tablo): 2 adet");
  });

  it("Tamam işaretsiz ve SKT yok → lot yok", () => {
    expect(rowByName("Sardalya").lot).toBeNull();
    expect(rowByName("Uyku tulumu 3,5 TOG").lot).toBeNull();
  });

  it("birden çok satır tek kaleme: hedefler toplanır, her satır kendi lotunu alır", () => {
    const item = itemBySlug("kuru-gida");
    expect(item.rows).toHaveLength(3);
    expect(item.target).toMatchObject({ quantity: 24500, unit: "kcal" });
    expect(item.target!.note).toBe("Tablo: Pirinç 2 kg + Bulgur 2 kg + Makarna 3 paket");
    expect(item.note).toContain("Pirinç: Hava almayan kapta");
    const lots = plan.rows.filter((r) => r.itemKey === item.key).map((r) => r.lot);
    expect(lots.map((l) => [l?.quantity, l?.note])).toEqual([
      [7000, "Pirinç · Tablodaki miktar: 2 kg"],
      [7000, "Bulgur · Tablodaki miktar: 2 kg"],
      [10500, "Makarna · Tablodaki miktar: 3 paket"],
    ]);
    // En yüksek öncelik kullanılır
    expect(itemBySlug("hazir-yemek-konservesi").priority).toBe("kritik");
  });

  it("yeni kalemler: hane slug'ı, birim tahmini, kategori, tarih türü", () => {
    const cay = plan.items.find((i) => i.slug === "h-cay-ve-kahve")!;
    expect(cay).toMatchObject({ kind: "new", scope: "household", category: "Gıda", unit: "paket", dateTypeDefault: "TETT", target: { quantity: 1, unit: "paket" } });
    const serum = plan.items.find((i) => i.slug === "h-serum-fizyolojik")!;
    expect(serum).toMatchObject({ unit: "adet", category: "Sağlık", priority: "iyi", defaultPriority: "iyi" });
    const komsu = plan.items.find((i) => i.slug === "h-komsularla-acil-durum-plani-konus")!;
    expect(komsu).toMatchObject({ category: "Yapılacak", target: { quantity: 1, unit: "adet" } });
  });
});

describe("AC-IMP-03: siparişler", () => {
  it("(site, sipariş no) ile gruplanır; no yoksa (site, tarih); iptal satırları ayrı İptal siparişi olur", () => {
    expect(plan.orders.map((o) => [o.site, o.orderNo, o.orderedOn, o.status, o.lines.length])).toEqual([
      ["Migros", "MS-2026-11-0042", "2026-11-02", "delivered", 3],
      ["Hepsiburada", "HB-7741029", "2026-11-20", "shipped", 3],
      ["Hepsiburada", "HB-7741029", "2026-11-20", "cancelled", 1],
      ["Bauhaus", "BH-559102", "2026-12-01", "placed", 3],
      ["Eczane", null, "2026-11-25", "delivered", 3],
    ]);
    expect(plan.summary.orders).toBe(5);
    expect(plan.summary.lines).toBe(SAMPLE_ORDERS.length);
    expect(plan.orders[1].note).toBe("İptal edilen satırlar ayrı kayıtta: Duracell AAA 12'li");
    expect(plan.orders[2].note).toBe("Hepsiburada HB-7741029 siparişinin iptal edilen satırları");
  });

  it("tutar toplamı tablodaki toplama eşit", () => {
    expect(plan.summary.ordersTotal).toBe(SAMPLE_ORDERS_TOTAL);
    for (const o of plan.orders) {
      const sum = Math.round(o.lines.reduce((s, l) => s + (l.amount ?? 0), 0) * 100) / 100;
      expect(o.total).toBe(sum);
    }
    expect(plan.orders[1].total).toBe(5546.7);
    expect(plan.orders[2].total).toBe(349.9);
  });

  it("durumlar ve satır eşleşmeleri", () => {
    expect(plan.orders[1].lines.map((l) => l.status)).toEqual(["shipped", "shipped", "shipped"]);
    expect(plan.orders[2].lines[0]).toMatchObject({ title: "Duracell AAA 12'li", status: "cancelled", catalogSlug: "pil-aaa", receivedOn: null });
    const migros = plan.orders[0];
    expect(migros.lines[0]).toMatchObject({ title: "Erikli Su 5 L", quantity: 6, amount: 89.7, eta: "2026-11-03", receivedOn: "2026-11-03", catalogSlug: "icme-suyu", matchedVia: "list" });
    const bauhaus = plan.orders[3];
    expect(bauhaus.lines[0]).toMatchObject({ quantity: 6, catalogSlug: "kamp-ocagi-kartus" });
    expect(bauhaus.lines[2]).toMatchObject({ title: "Yangın Battaniyesi 120x120", catalogSlug: "yangin-battaniyesi", matchedVia: "title", receivedOn: null });
    for (const o of plan.orders) for (const l of o.lines) expect(l.catalogSlug).not.toBeNull();
  });
});

describe("seçenekler ve önizleme düzeltmeleri", () => {
  it("gıda tarih türü STT seçilebilir", () => {
    const p = planImport({ listRows: parsed.listRows, catalog, options: { foodDateType: "STT" } });
    expect(p.rows.find((r) => r.name === "Hazır yemek konservesi")!.lot!.dateType).toBe("STT");
    expect(p.rows.find((r) => r.name === "Ateş düşürücü (çocuk şurubu)")!.lot!.dateType).toBe("SKT");
  });

  it("satır atla, yeni kalem zorla, elle katalog seç", () => {
    const rows = [
      listRow({ rowNumber: 5, product: "Pil AA", category: "Enerji", quantity: "24 adet" }),
      listRow({ rowNumber: 6, product: "Kafa lambası", category: "Enerji", quantity: "3 adet" }),
      listRow({ rowNumber: 7, product: "Bizim fener", category: "Enerji", quantity: "2 adet", done: true }),
    ];
    const p = planImport({
      listRows: rows,
      catalog,
      options: { overrides: { 5: { action: "skip" }, 6: { action: "create" }, 7: { catalogSlug: "alan-lambasi" } } },
    });
    expect(p.rows.map((r) => [r.action, r.slug])).toEqual([
      ["skip", null],
      ["create", "h-kafa-lambasi"],
      ["match", "alan-lambasi"],
    ]);
    expect(p.rows[0].reason).toBe("Önizlemede atlandı");
    expect(p.rows[2].match).toMatchObject({ slug: "alan-lambasi", manual: true, score: 1 });
    expect(p.summary).toMatchObject({ matched: 1, created: 1, skipped: 1, lots: 1 });
  });

  it("SKT var, Tamam yok → kontrol edilecek lot; anlaşılamayan kontrol metni nota", () => {
    const p = planImport({
      listRows: [listRow({ rowNumber: 9, product: "Ton balığı", category: "Gıda", quantity: "8 adet", skt: "06/2028", check: "ara sıra" })],
      catalog,
    });
    const r = p.rows[0];
    expect(r.lot).toMatchObject({ quantity: 1, placeholder: true, needsCheck: true, expiresOn: "2028-06-30", dateType: "TETT" });
    expect(r.note).toBe("Kontrol: ara sıra");
    expect(r.warnings.some((w) => w.includes("Kontrol sıklığı anlaşılamadı"))).toBe(true);
  });

  it("aynı girdi aynı planı üretir", () => {
    const again = planImport({ listRows: parsed.listRows, orderRows: parsed.orderRows, catalog, ignoredRows: parsed.ignoredRows, warnings: parsed.warnings });
    expect(again).toEqual(plan);
  });
});
