/**
 * Ad doğrulama (kullanıcı, hane, konum adları) — saf, istemci ve sunucu ortak.
 *
 * Adlar başka üyelere ve davet e-postalarında görünür: denetim karakterleri ve yön değiştiren Unicode
 * karakterleri atılır, boşluklar tek boşluğa indirilir; bağlantıya benzeyen ya da HTML açısı içeren adlar
 * reddedilir (oltalama ve sahte bağlantıya karşı).
 */
import { z } from "zod";

/** Kullanıcının görünen adı için en fazla uzunluk. */
export const USER_NAME_MAX = 60;

// C0/C1 denetim karakterleri ve görünmez yön/biçim karakterleri (LRM/RLM, LRE…RLO, LRI…PDI, BOM, sıfır genişlikli boşluk)
const CONTROL_RE = /[\u0000-\u001f\u007f-\u009f\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;
const URL_RE = /http|www\.|:\/\/|[<>]/i;

/** Denetim karakterlerini atar, boşlukları teke indirir, baştaki/sondaki boşluğu kırpar. */
export function normalizeName(raw: string): string {
  return raw.replace(CONTROL_RE, "").replace(/\s+/g, " ").trim();
}

/** Ad bağlantı (http, www., ://) ya da HTML açısı (<, >) içeriyor mu? */
export function containsUrl(s: string): boolean {
  return URL_RE.test(s);
}

export const NAME_URL_MESSAGE = "Ad bağlantı (http, www., ://) ya da < > içeremez.";

export type NameCheck = { ok: true; name: string } | { ok: false; error: string };

/** Kullanıcı adı (kayıt ve profil güncellemesi): boş olabilir. */
export function checkUserName(raw: string): NameCheck {
  const name = normalizeName(raw);
  if (name.length > USER_NAME_MAX) return { ok: false, error: `Ad en fazla ${USER_NAME_MAX} karakter olabilir.` };
  if (containsUrl(name)) return { ok: false, error: NAME_URL_MESSAGE };
  return { ok: true, name };
}

/**
 * Hane, konum vb. adlar için zod şeması: normalleştirir, uzunluğu ve bağlantı içermediğini doğrular.
 * `requiredMessage` verilirse boş ad reddedilir.
 */
export function safeName(max: number, opts: { requiredMessage?: string; label?: string } = {}) {
  const tooLong = `${opts.label ?? "Ad"} en fazla ${max} karakter olabilir.`;
  const inner = opts.requiredMessage ? z.string().min(1, opts.requiredMessage).max(max, tooLong) : z.string().max(max, tooLong);
  return z
    .string()
    .transform(normalizeName)
    .pipe(inner)
    .refine((s) => !containsUrl(s), NAME_URL_MESSAGE);
}
