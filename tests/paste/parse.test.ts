/** Yapıştırılan notun çözülmesi (SPEC §5.20): ad, miktar, tarih. */
import { describe, expect, it } from "vitest";
import { packFromText, parsePaste, parsePasteLine } from "@/lib/paste/parse";
import { INVENTORY_NOTE } from "../fixtures/envanter-notu";

const TODAY = "2026-12-23";
const short = (s: string) => {
  const l = parsePasteLine(s, TODAY);
  return l && [l.name, l.quantity, l.unit, l.date?.iso ?? null, l.date?.precision ?? null];
};

describe("parsePaste", () => {
  it("elle tutulmuş notun bütün satırlarını eksiksiz okur", () => {
    const { lines, skipped, truncated } = parsePaste(INVENTORY_NOTE, TODAY);
    expect(skipped).toEqual([]);
    expect(truncated).toBe(false);
    expect(lines.map((l) => [l.name, l.quantity, l.unit, l.date?.iso, l.date?.precision])).toEqual([
      ["Galeta", 5, "adet", "2027-09-12", "day"],
      ["Kakaolu helva paket", 3, "adet", "2028-01-03", "day"],
      ["Haşlanmış mısır", 6, "kutu", "2028-05-17", "day"],
      ["Badem ezmesi", 1, "kutu", "2028-02-08", "day"],
      ["İnce bulgur", 2, "paket", "2028-06-21", "day"],
      ["Şehriye çorbası büyük paket", 4, "adet", "2028-04-30", "day"],
      ["Üzümlü kek", 2, "paket", "2027-12-01", "day"],
      ["Çöp poşeti", 3, "rulo", undefined, undefined],
      ["AAA pil", 8, "adet", "2034-05-31", "month"],
      ["AA pil", 16, "adet", "2033-07-31", "month"],
    ]);
  });

  it("farklı yazımlar: sıra, madde imi, ay adı, ISO, iki haneli yıl, birimsiz sayı", () => {
    expect(short("- SKT: 15.09.2027 Etimek, 4 adet")).toEqual(["Etimek", 4, "adet", "2027-09-15", "day"]);
    expect(short("3) Makarna x2")).toEqual(["Makarna", 2, "adet", null, null]);
    expect(short("3) 2 x Makarna Ekim 2027")).toEqual(["Makarna", 2, "adet", "2027-10-31", "month"]);
    expect(short("Süt 4 kutu 2027-08-15")).toEqual(["Süt", 4, "kutu", "2027-08-15", "day"]);
    expect(short("1 paket süt 15/08/27")).toEqual(["Süt", 1, "paket", "2027-08-15", "day"]);
    expect(short("Makarna 3")).toEqual(["Makarna", 3, null, null, null]);
    expect(short("Konserve 2 pkt T.E.T.T. 05.2028")).toEqual(["Konserve", 2, "paket", "2028-05-31", "month"]);
    expect(short("Pirinç 1,5 kg skt 01.02.2028")).toEqual(["Pirinç", 1.5, "kg", "2028-02-01", "day"]);
    expect(short("Tuz skt 09.2030")).toEqual(["Tuz", null, null, "2030-09-30", "month"]);
  });

  it("paket boyutu ile adet ayrılır", () => {
    expect(parsePasteLine("Su 5 L 2 adet", TODAY)).toMatchObject({ name: "Su", quantity: 2, unit: "adet", pack: { size: 5, unit: "L" } });
    expect(packFromText("YAYLA BALDO PİRİNÇ 1KG")).toEqual({ size: 1, unit: "kg" });
    expect(packFromText("SU 6X1,5L")).toEqual({ size: 9, unit: "L" });
    expect(packFromText("ETİMEK")).toBeNull();
    // İki ürünlü paket: boyutlar toplanır; birimleri farklıysa ilki
    expect(packFromText("ÖRNEK TAHİN 300 G+ PEKMEZ 380 G 2Lİ PAKET")).toEqual({ size: 680, unit: "g", combined: true });
    expect(packFromText("ÖRNEK SOS 300 G + SU 1 L")).toEqual({ size: 300, unit: "g" });
  });

  it("çoklu paket: paket sayısı ile içindeki adet karışmaz", () => {
    const line = (s: string) => {
      const l = parsePasteLine(s, TODAY)!;
      return [l.name, l.quantity, l.unit, l.pack, l.inner];
    };
    expect(line("Örnek ton 5x80grm 5’li paket 3 adet skt 24.02.2029")).toEqual(["Örnek ton", 3, "adet", { size: 400, unit: "g", whole: true }, 5]);
    expect(line("2 paket ayran 6 x 0,2 L")).toEqual(["Ayran", 2, "paket", { size: 1.2, unit: "L", whole: true }, 6]);
    expect(line("2 x mısır 3x100 g")).toEqual(["Mısır", 2, "adet", { size: 300, unit: "g", whole: true }, 3]);
    // Paket sayısı yazmıyorsa içindekiler sayılır
    expect(line("Örnek ton 5x80 g skt 02.2029")).toEqual(["Örnek ton", 5, "adet", { size: 80, unit: "g" }, null]);
    expect(line("Gofret 2 adet 4'lü avantaj paketi")).toEqual(["Gofret 4'lü avantaj paketi", 2, "adet", null, 4]);
    expect(line("Gofret 4lü paket 2 adet")).toEqual(["Gofret 4lü paket", 2, "adet", null, 4]);
    expect(line("Ihlamur 20’li poşet çay skt 05.2029")).toEqual(["Ihlamur 20’li poşet çay", null, null, null, 20]);
    expect(line("Süt 2 litre 3 adet")).toEqual(["Süt", 3, "adet", { size: 2, unit: "L" }, null]);
  });

  it("olmayan tarih yazılmaz, işaretlenir", () => {
    expect(parsePasteLine("Süt 1 kutu skt 31.02.2027", TODAY)).toMatchObject({ name: "Süt", date: null, badDate: "31.02.2027" });
    expect(parsePasteLine("Süt 1 kutu skt 01.01.2207", TODAY)).toMatchObject({ date: null, badDate: "01.01.2207" });
  });

  it("başlık ve ne miktarı ne tarihi olan satır atlanır, sessizce değil", () => {
    const r = parsePaste("Mutfak dolabı:\nRaf 1:\n\nMakarna 2 paket\n---\nTuz", TODAY);
    expect(r.lines.map((l) => l.name)).toEqual(["Makarna"]);
    expect(r.skipped).toEqual(["Mutfak dolabı:", "Raf 1:", "---", "Tuz"]);
  });
});
