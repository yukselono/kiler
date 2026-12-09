/**
 * Kağıt yedek belgeleri (pdfmake) ve aile kartı saf yardımcıları.
 */
import { describe, expect, it } from "vitest";
import { DEFAULT_IMPORTANT_NUMBERS, displayNumbers, emptyFamilyCard, isFamilyCardEmpty, quakeChecklist, telHref } from "@/lib/family-card/types";
import { buildFamilyCardDocument, buildGoBagDocument, buildInventoryDocument } from "@/lib/print/documents";
import { asciiSlug, contentDisposition } from "@/lib/print/filename";
import { renderPdf } from "@/lib/print/pdf";

const pageCount = (buf: Buffer) => (buf.toString("latin1").match(/\/Type \/Page\b/g) ?? []).length;

describe("Content-Disposition", () => {
  it("ASCII filename + UTF-8 filename*", () => {
    expect(asciiSlug("Acil Çanta — Yıldız Evi")).toBe("acil-canta-yildiz-evi");
    expect(contentDisposition("kiler-acil-çanta-Yıldız evi-2026-12-09.pdf")).toBe(
      `inline; filename="kiler-acil-canta-yildiz-evi-2026-12-09.pdf"; filename*=UTF-8''kiler-acil-%C3%A7anta-Y%C4%B1ld%C4%B1z%20evi-2026-12-09.pdf`,
    );
  });

  it("başlık enjeksiyonu yapılamaz", () => {
    const h = contentDisposition('a"\r\nSet-Cookie: x=1.pdf', "attachment");
    expect(h).not.toMatch(/[\r\n]/);
    expect(h.startsWith('attachment; filename="a-set-cookie-x-1.pdf"')).toBe(true);
  });
});

describe("envanter belgesi", () => {
  it("her konum yeni sayfada; boş konum atlanır; yazdırma tarihi", async () => {
    const doc = buildInventoryDocument({
      householdName: "Yıldız evi",
      printedOn: "2026-12-09",
      locations: [
        { name: "Kiler", rows: [{ title: "Ton balığı", quantity: 3, unit: "adet", expiry: "03.2027", dateType: "TETT", notes: null }] },
        { name: "Boş dolap", rows: [] },
        { name: "Balkon", rows: [{ title: "Su ğüşıöç", quantity: 19, unit: "L", expiry: null, dateType: null, notes: "açıldı" }] },
      ],
    });
    const text = JSON.stringify(doc.content);
    expect(text).toContain("Yazdırma tarihi: 9 Aralık 2026");
    expect(text).not.toContain("Boş dolap");
    expect(text.match(/"pageBreak":"before"/g)).toHaveLength(1);
    const pdf = await renderPdf(doc);
    expect(pdf.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(pageCount(pdf)).toBe(2);
  });
});

describe("acil çanta belgesi", () => {
  it("kategoriye göre işaret kutulu liste", async () => {
    const doc = buildGoBagDocument({
      householdName: "Ev",
      printedOn: "2026-12-09",
      planName: "Acil çanta",
      days: 3,
      computed: true,
      items: [
        { name: "İçme suyu", category: "Su", target: "9 L", inBag: "3 L", complete: false, priority: "kritik" },
        { name: "Fener", category: "Enerji", target: "1 adet", inBag: "1 adet", complete: true, priority: "onemli" },
      ],
    });
    const text = JSON.stringify(doc.content);
    expect(text).toContain("72 saatlik acil çanta");
    expect(text).toContain("varsayılan 72 saatlik hesapla");
    expect(text).toContain("İçme suyu (kritik)");
    expect(text.match(/"type":"rect"/g)?.length).toBeGreaterThanOrEqual(2);
    expect(pageCount(await renderPdf(doc))).toBe(1);
  });
});

describe("aile kartı", () => {
  const quake = { heavyHigh: [{ title: "İçme suyu", location: "Üst dolap" }], highLocations: ["Üst dolap"], bagLocations: [], hasBag: false };

  it("deprem hazırlığı: üst rafta ağır ürün varsa 'sabitle' tamamlanmış sayılmaz; gaz vanası karttan", () => {
    const card = { ...emptyFamilyCard(), gasValve: "Mutfak", checks: { anchorFurniture: true } };
    const items = quakeChecklist(card, quake);
    expect(items.map((i) => [i.id, i.done, i.auto])).toEqual([
      ["anchorFurniture", false, false],
      ["knowGasValve", true, true],
      ["bagNearExit", false, false],
    ]);
    expect(items[0].todo).toEqual(["İçme suyu — Üst dolap: alt rafa taşıyın."]);
    expect(items[2].detail).toContain("Henüz çantada ürün yok");
    expect(quakeChecklist(card, { ...quake, heavyHigh: [] })[0].done).toBe(true);
  });

  it("numaralar, tel bağlantısı, boş kart", () => {
    expect(displayNumbers(emptyFamilyCard())).toBe(DEFAULT_IMPORTANT_NUMBERS);
    expect(DEFAULT_IMPORTANT_NUMBERS[0].number).toBe("112");
    expect(displayNumbers({ importantNumbers: [{ label: "Yönetici", number: "1" }] })).toHaveLength(1);
    expect(telHref("+90 (532) 000-00-00")).toBe("tel:+905320000000");
    expect(telHref("112")).toBe("tel:112");
    expect(telHref("ab")).toBeNull();
    expect(isFamilyCardEmpty(emptyFamilyCard())).toBe(true);
    expect(isFamilyCardEmpty({ ...emptyFamilyCard(), notes: "x" })).toBe(false);
  });

  it("PDF: varsayılan numaralar ve deprem listesi", async () => {
    const doc = buildFamilyCardDocument({
      householdName: "Ev",
      printedOn: "2026-12-09",
      card: { ...emptyFamilyCard(), assemblyArea: "Merkez Parkı", contacts: [{ name: "Ali", phone: "0555", relation: "komşu" }] },
      quake,
    });
    const text = JSON.stringify(doc.content);
    expect(text).toContain("Merkez Parkı");
    expect(text).toContain("komşu");
    expect(text).toContain('"112"');
    expect(text).toContain("Doğalgaz vanasının yerini bilin");
    expect(pageCount(await renderPdf(doc))).toBeGreaterThanOrEqual(1);
  });
});
