/**
 * Senkron bildirimlerinde kullanılan Türkçe metinler (çakışma alanları, reddedilen değişiklikler).
 */

/** Lot alanlarının gündelik adları (çakışma bildirimi için; tarih ve hassasiyeti tek "tarih" sayılır). */
export const lotFieldLabel: Record<string, string> = {
  quantity: "miktar",
  unit: "birim",
  expiresOn: "tarih",
  datePrecision: "tarih",
  dateType: "tarih türü",
  locationId: "konum",
  status: "durum",
  needsCheck: "kontrol işareti",
  note: "not",
  productId: "ürün",
  catalogItemId: "kalem",
  openedOn: "açılış tarihi",
  useWithinDaysAfterOpen: "açıldıktan sonra kullanım süresi",
  acquiredOn: "alış tarihi",
  price: "fiyat",
};

/** "miktar", "miktar ve tarih", "miktar, konum ve tarih" */
export function joinTr(parts: readonly string[]): string {
  if (parts.length <= 1) return parts[0] ?? "";
  return `${parts.slice(0, -1).join(", ")} ve ${parts[parts.length - 1]}`;
}

/** Alan adlarını tekilleştirilmiş Türkçe listeye çevirir. */
export function conflictFieldsText(fields: readonly string[]): string {
  const labels: string[] = [];
  for (const f of fields) {
    const label = lotFieldLabel[f] ?? f;
    if (!labels.includes(label)) labels.push(label);
  }
  return joinTr(labels);
}

/** "Ton balığı: miktar ve tarih başka biri tarafından da değiştirilmişti; sizin girdiğiniz değer kaydedildi." */
export function conflictMessage(title: string, fields: readonly string[]): string {
  return `${title}: ${conflictFieldsText(fields)} başka biri tarafından da değiştirilmişti; sizin girdiğiniz değer kaydedildi.`;
}

/** İlk harfi Türkçe kurallarla büyütür ("işaret" → "İşaret"). */
export function capitalizeTr(text: string): string {
  return text ? text.charAt(0).toLocaleUpperCase("tr-TR") + text.slice(1) : text;
}

/** Başlıksız çakışma açıklaması (senkron günlüğü için): "Miktar ve tarih başka biri tarafından da değiştirilmişti; …" */
export function conflictDetail(fields: readonly string[]): string {
  const text = conflictFieldsText(fields) || "kayıt";
  return `${capitalizeTr(text)} başka biri tarafından da değiştirilmişti; sizin girdiğiniz değer kaydedildi.`;
}
