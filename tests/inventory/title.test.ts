import { describe, expect, it } from "vitest";
import { productTitle, tidyTitle } from "@/lib/inventory/title";

describe("ürün başlığı", () => {
  it("yinelenen markayı bir kez yazar, gerçek adı bozmaz", () => {
    expect(tidyTitle("Tane Tane Yulaf Barı")).toBe("Tane Yulaf Barı");
    expect(tidyTitle("Kuzey Çiftlik KUZEY ÇİFTLİK Bal")).toBe("KUZEY ÇİFTLİK Bal");
    expect(tidyTitle("İçme suyu")).toBe("İçme suyu");
    expect(tidyTitle("Bal")).toBe("Bal");
  });

  it("marka adın başında farklı bölünmüş ya da kesme işaretli yazılsa da tanınır", () => {
    expect(productTitle({ brand: "Dr.Kuzey", name: "Dr. Kuzey Yulaf" })).toBe("Dr. Kuzey Yulaf");
    expect(productTitle({ brand: "Ada's", name: "Adas Hurma Ezmesi" })).toBe("Adas Hurma Ezmesi");
    expect(productTitle({ brand: "Kuzey", name: "Süt" })).toBe("Kuzey Süt");
    expect(productTitle({ brand: null, name: "Süt" })).toBe("Süt");
    // Başka bir sözcüğün başı marka sayılmaz
    expect(productTitle({ brand: "Ada", name: "Adana Kebap" })).toBe("Ada Adana Kebap");
  });
});
