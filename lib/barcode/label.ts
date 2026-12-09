/**
 * Konum QR etiketleri: etiket `${APP_URL}/q/{qrToken}` adresini taşır (SPEC §5.5).
 * Belirteç tek başına veri göstermez; çözümleme oturum açmış üyenin hanelerinde yapılır.
 */

/** Konum belirteci biçimi (lib/services/household.ts: 16 bayt base64url → 22 karakter). */
export const LABEL_TOKEN_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;

export function isLabelToken(s: string | null | undefined): s is string {
  return !!s && LABEL_TOKEN_PATTERN.test(s);
}

/**
 * Okunan QR metninden konum belirtecini çıkarır: tam adres ("https://…/q/abc…"), yol ("/q/abc…").
 * Uygulamanın etiketi değilse null (alan adına bakılmaz; belirteç yine hanede aranır).
 */
export function parseLabelToken(text: string | null | undefined): string | null {
  if (!text) return null;
  const s = text.trim();
  let path = s;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) {
    try {
      path = new URL(s).pathname;
    } catch {
      return null;
    }
  }
  const m = path.match(/(?:^|\/)q\/([A-Za-z0-9_-]{16,64})\/?$/);
  return m ? m[1] : null;
}
