/**
 * Ürün bağlantısından doldurma (SPEC §5.22): yapıştırılan metinden adres, sayfadan okunan ürün ve forma uygulanması.
 * Saf ve istemci/sunucu ortak; sayfayı lib/ai/link.ts okur.
 */
import { isCountUnit } from "@/lib/engine/units";
import type { ReceiptCategory } from "@/lib/receipt/lines";
import { applyCandidate, type LookupCandidate } from "@/lib/receipt/lookup";

/** Claude'un sayfa açma aracının kabul ettiği en uzun adres */
export const LINK_MAX_LENGTH = 250;

/** Kimin, nereden tıkladığını taşıyan parametreler: ürünü tanımlamaz, dışarı gönderilmez ve saklanmaz */
const TRACKING = /^(utm_.*|srsltid|gclid|gbraid|wbraid|gad_.*|fbclid|igshid|yclid|msclkid|dclid|mc_[ce]id|adjust_.*|_gl|ref|referrer|affid|aff_.*)$/i;

/** Yapıştırılan metindeki ilk web adresi ("Şu ürüne bak: https://…" da olur), izleme parametreleri atılmış; yoksa null. */
export function productUrlFrom(text: string): string | null {
  const found = /https?:\/\/[^\s<>"']+/i.exec(text)?.[0] ?? /(?:^|\s)((?:[a-z0-9-]+\.)+[a-z]{2,}\/[^\s<>"']+)/i.exec(text)?.[1];
  if (!found) return null;
  let u: URL;
  try {
    u = new URL(/^https?:/i.test(found) ? found : `https://${found}`);
  } catch {
    return null;
  }
  // Marketin herkese açık sayfası olmalı: IP, yerel ad, özel kapı ve parolalı adres kabul edilmez
  if (u.username || u.password || u.port || !/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/i.test(u.hostname) || /\.(local|internal|localhost)$/i.test(u.hostname)) return null;
  for (const key of [...u.searchParams.keys()]) if (TRACKING.test(key)) u.searchParams.delete(key);
  u.hash = "";
  if (u.href.length > LINK_MAX_LENGTH) u.search = "";
  return u.href.length <= LINK_MAX_LENGTH ? u.href : null;
}

export interface LinkProduct extends Omit<LookupCandidate, "size" | "sizeUnit"> {
  size: LookupCandidate["size"] | null;
  sizeUnit: LookupCandidate["sizeUnit"] | null;
  category: ReceiptCategory;
  /** Hanenin uyan katalog kalemi; yoksa null */
  catalogItemId: string | null;
  /** Bilgi başka sayfadan geldiyse o sayfanın adresi; null: yapıştırılan sayfanın kendisi */
  foundOn: string | null;
}

export interface LinkFill {
  name: string;
  brand: string | null;
  packSize: number | null;
  packUnit: string | null;
  kcalPerPack: number | null;
  quantity: number;
  unit: string;
}

/**
 * Sayfadaki ürün → form alanları. `current`: düzenlenen kaydın miktarı. Paketin içinde birden çok kap varsa (6 × 75 g)
 * ve kayıt paketi sayıyorsa miktar kaplara çevrilir; miktar zaten kaplara bölünüyorsa ya da ölçüyle (g, L) girildiyse kalır.
 */
export function fillFromLink(p: LinkProduct, current: { quantity: number; unit: string } | null): LinkFill {
  const line = { text: p.name, name: p.name, brand: p.brand, count: 1, packSize: null, packUnit: null, totalPrice: null, category: p.category };
  const sized = p.size !== null && p.sizeUnit !== null ? applyCandidate(line, { ...p, size: p.size, sizeUnit: p.sizeUnit }) : null;
  const one = sized ?? { quantity: p.units, unit: p.units > 1 ? p.kind : "adet", product: { packSize: null, packUnit: null, kcalPerPack: null } };
  const product = {
    name: p.name,
    brand: p.brand,
    packSize: one.product.packSize,
    packUnit: one.product.packUnit,
    // Çay, tuz gibi kalorisiz ürün: form alanı boş kalır
    kcalPerPack: one.product.kcalPerPack || null,
  };
  if (!current) return { ...product, quantity: one.quantity, unit: one.unit };
  const splits = one.quantity > 1 && isCountUnit(current.unit) && current.quantity > 0 && current.quantity % one.quantity !== 0;
  return { ...product, ...(splits ? { quantity: current.quantity * one.quantity, unit: one.unit } : { quantity: current.quantity, unit: current.unit }) };
}
