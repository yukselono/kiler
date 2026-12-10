/**
 * Vercel Web Analytics'e giden sayfa adreslerini ayıklar (çerezsiz, anonim sayfa görüntüleme sayımı).
 *
 * Sorgu dizesi ve `#` kısmı hiç gönderilmez (arama terimleri, `next=` gibi değerler). Gizli ya da kişisel bilgi
 * taşıyabilen yol parçaları şablonla değiştirilir: davet ve QR etiket belirteçleri, ürün kimlikleri ve kullanıcının
 * verdiği saklama yeri adları. Yeni bir dinamik sayfa eklenirse buraya da eklenmeli (bkz. tests/lib/analytics.test.ts).
 */

/** [ilk yol parçası, yerine yazılacak şablon, olduğu gibi kalacak statik alt sayfalar] */
const DYNAMIC_ROUTES: ReadonlyArray<readonly [string, string, readonly string[]]> = [
  ["davet", "[token]", []],
  ["q", "[token]", []],
  ["envanter", "[id]", ["yeni"]],
  ["tur", "[konum]", []],
];

/** Adresi ayıklanmış hâliyle döndürür; çözümlenemiyorsa `null` (olay gönderilmez). */
export function redactAnalyticsUrl(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  const parts = url.pathname.split("/");
  for (const [first, placeholder, keep] of DYNAMIC_ROUTES) {
    if (parts[1] === first && parts[2] && !keep.includes(parts[2])) {
      parts[2] = placeholder;
      break;
    }
  }
  return `${url.origin}${parts.join("/")}`;
}
