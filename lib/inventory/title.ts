/** Ekranda, belgelerde ve e-postalarda görünen ürün adı (saf). */
import { normalizeTr } from "@/lib/dates";

const key = (words: readonly string[]) =>
  normalizeTr(words.join(" ").replace(/['’`´]/g, ""))
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** Marka hem marka alanında hem adın başında yazılıysa bir kez kalır: "Kuzey Kuzey Süt" → "Kuzey Süt" */
export function tidyTitle(title: string): string {
  const words = title.trim().split(/\s+/);
  for (let a = Math.min(4, words.length - 1); a > 0; a--) {
    const first = key(words.slice(0, a));
    // Marka iki yerde farklı bölünmüş olabilir: "Dr.Kuzey Dr. Kuzey Yulaf"
    for (let b = 1; first && b <= 4 && a + b <= words.length; b++) {
      if (first === key(words.slice(a, a + b))) return words.slice(a).join(" ");
    }
  }
  return words.join(" ");
}

/** Marka ve addan başlık. Eşleştirme ve saklama anahtarlarında kullanılmaz; onlar kayıtta yazanı olduğu gibi alır. */
export function productTitle(p: { brand?: string | null; name?: string | null }): string {
  return tidyTitle([p.brand, p.name].filter(Boolean).join(" "));
}
