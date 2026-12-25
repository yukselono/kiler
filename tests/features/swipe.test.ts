import { describe, expect, it } from "vitest";
import { groupRows } from "@/lib/inventory/order";
import { commitDistance, startsAtEdge, swipeAxis, swipeOffset, swipeResult, turnDistance } from "@/lib/swipe";

const both = { right: true, left: true };

describe("Satır kaydırma", () => {
  it("dikey hareket sayfayı kaydırır, yatay hareket satırı", () => {
    expect(swipeAxis(4, 5)).toBe("none");
    expect(swipeAxis(6, 30)).toBe("scroll");
    expect(swipeAxis(20, 18)).toBe("scroll");
    expect(swipeAxis(-30, 6)).toBe("swipe");
  });
  it("ekran kenarında başlayan dokunuş sayılmaz (iOS geri hareketi)", () => {
    expect(startsAtEdge(10, 390)).toBe(true);
    expect(startsAtEdge(380, 390)).toBe(true);
    expect(startsAtEdge(60, 390)).toBe(false);
  });
  it("eşik satır genişliğine göre, 110–180 px arasında", () => {
    expect(commitDistance(200)).toBe(110);
    expect(commitDistance(358)).toBeCloseTo(136, 0);
    expect(commitDistance(1200)).toBe(180);
  });
  it("eşiği geçince ya da hızlı fırlatınca işlem olur; geri çekince olmaz", () => {
    expect(swipeResult(150, 0, 358, both)).toBe("right");
    expect(swipeResult(-150, 0, 358, both)).toBe("left");
    expect(swipeResult(90, 0, 358, both)).toBeNull();
    expect(swipeResult(-90, -1, 358, both)).toBe("left");
    expect(swipeResult(40, 1, 358, both)).toBeNull();
    expect(swipeResult(150, -1, 358, both)).toBeNull();
  });
  it("ürün sayfası daha kısa yolda çevrilir", () => {
    expect([turnDistance(240), turnDistance(358), turnDistance(1200)]).toEqual([72, 89.5, 120]);
    expect(swipeResult(-90, 0, 358, both, turnDistance(358))).toBe("left");
    expect(swipeResult(-80, 0, 358, both, turnDistance(358))).toBeNull();
  });
  it("işlemi olmayan yöne satır yalnızca esner", () => {
    const only = { right: true, left: false };
    expect(swipeResult(-300, -2, 358, only)).toBeNull();
    expect(swipeOffset(-300, only)).toBe(-24);
    expect(swipeOffset(80, only)).toBe(80);
  });
});

describe("Envanter sırası (liste ve ürün sayfasında aynı)", () => {
  const row = (id: string, category: string, daysLeft: number | null, place: string | null = null) => ({ id, item: { category }, location: place ? { name: place } : null, daysLeft });
  const rows = [row("su", "Su", null, "Kiler"), row("makarna", "Gıda", 300, "Mutfak"), row("ton", "Gıda", 20), row("tuz", "Gıda", null, "Kiler")];
  const ids = (g: [string, { id: string }[]][]) => g.map(([k, items]) => [k, items.map((i) => i.id)]);

  it("kategoriler katalog sırasında, içinde tarihi en yakın üstte, tarihsiz sonda", () => {
    expect(ids(groupRows(rows))).toEqual([["Su", ["su"]], ["Gıda", ["ton", "makarna", "tuz"]]]);
  });
  it("konum görünümünde konumların kendi sırası; boş konum ve konumsuz kayıt", () => {
    expect(ids(groupRows(rows, "konum", ["Mutfak", "Balkon", "Kiler"]))).toEqual([["Mutfak", ["makarna"]], ["Kiler", ["su", "tuz"]], ["Konum yok", ["ton"]]]);
  });
});
