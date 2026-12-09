/**
 * Türkçe dosya adlı `Content-Disposition` (RFC 6266 / 5987): eski tarayıcılar için ASCII `filename`,
 * yenileri için UTF-8 `filename*`. Saf.
 */
const ASCII_MAP: Record<string, string> = { ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u", Ç: "C", Ğ: "G", İ: "I", Ö: "O", Ş: "S", Ü: "U" };

export function asciiSlug(s: string): string {
  return s
    .replace(/[çğıöşüÇĞİÖŞÜ]/g, (c) => ASCII_MAP[c] ?? c)
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
}

/** "kiler-envanter-Yıldız-evi-2026-12-09.pdf" → başlık değeri */
export function contentDisposition(filename: string, disposition: "inline" | "attachment" = "inline"): string {
  const dot = filename.lastIndexOf(".");
  const stem = dot > 0 ? filename.slice(0, dot) : filename;
  const ext = dot > 0 ? filename.slice(dot) : "";
  const ascii = `${asciiSlug(stem) || "kiler"}${ext.replace(/[^A-Za-z0-9.]/g, "")}`;
  const utf8 = encodeURIComponent(filename.replace(/[\r\n"\\/]/g, "")).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${disposition}; filename="${ascii}"; filename*=UTF-8''${utf8}`;
}
