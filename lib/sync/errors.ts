/**
 * Senkron sırasında oluşan hataların sınıflandırılması.
 *
 * Geçici hata (bağlantı koptu, sunucu kapanıyor, kilitlenme…) → işlem yarıda kesilir, istemci
 * mutasyonları kuyrukta tutar ve sonra yeniden dener. Kalıcı hata (lot bulunamadı, geçersiz alan,
 * kısıt ihlali) → yalnızca o mutasyon reddedilir; aynı isteği tekrarlamak sonucu değiştirmezdi.
 */

/** Geçici sayılan Postgres SQLSTATE sınıfları: 08 bağlantı, 40 işlem geri alındı, 53 kaynak, 57 operatör, 58 sistem. */
const TRANSIENT_SQLSTATE_CLASSES = ["08", "40", "53", "57", "58"];
const TRANSIENT_NODE_CODES = new Set(["ECONNRESET", "ECONNREFUSED", "ETIMEDOUT", "EPIPE", "ENOTFOUND", "EAI_AGAIN", "EHOSTUNREACH"]);
const TRANSIENT_MESSAGES = [/connection terminated/i, /timeout exceeded when trying to connect/i, /client has encountered a connection error/i, /Connection terminated unexpectedly/i];

export function isTransientDbError(err: unknown, depth = 0): boolean {
  if (!err || typeof err !== "object" || depth > 4) return false;
  const e = err as { code?: unknown; message?: unknown; cause?: unknown };
  if (typeof e.code === "string") {
    if (TRANSIENT_NODE_CODES.has(e.code)) return true;
    if (/^[0-9A-Z]{5}$/.test(e.code) && TRANSIENT_SQLSTATE_CLASSES.includes(e.code.slice(0, 2))) return true;
  }
  if (typeof e.message === "string" && TRANSIENT_MESSAGES.some((re) => re.test(e.message as string))) return true;
  return isTransientDbError(e.cause, depth + 1);
}

/** Kalıcı hatayı kullanıcıya gösterilebilir kısa Türkçe metne çevirir. */
export function rejectionMessage(err: unknown): string {
  if (err && typeof err === "object") {
    const e = err as { name?: unknown; message?: unknown; issues?: unknown; code?: unknown; cause?: unknown };
    if (e.name === "ZodError" && Array.isArray(e.issues) && e.issues.length > 0) {
      const first = e.issues[0] as { path?: unknown[]; message?: string };
      const path = Array.isArray(first.path) ? first.path.join(".") : "";
      return `Geçersiz değer${path ? ` (${path})` : ""}: ${first.message ?? ""}`.trim();
    }
    const code = typeof e.code === "string" ? e.code : typeof (e.cause as { code?: unknown })?.code === "string" ? String((e.cause as { code: string }).code) : null;
    if (code === "23503") return "Bağlı kayıt (kalem, ürün ya da konum) bulunamadı.";
    if (code === "23505") return "Bu kayıt zaten var.";
    if (code === "23514" || code === "22P02" || code === "22007" || code === "22003") return "Geçersiz değer.";
    // lib/services/lots.ts kullanıcıya gösterilebilir Türkçe mesajlar fırlatır ("Lot bulunamadı." gibi).
    if (typeof e.message === "string" && /^[A-ZÇĞİÖŞÜ][^\n]{0,160}\.$/u.test(e.message) && /[çğıöşüÇĞİÖŞÜ]|bulunamadı|geçersiz/i.test(e.message)) {
      return e.message;
    }
  }
  return "Değişiklik uygulanamadı.";
}
