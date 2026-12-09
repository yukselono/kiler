/** Bağlantı doğrulama — saf, istemci ve sunucu ortak. */

/** Yalnızca http(s) bağlantı mı? (javascript:, data:, file: vb. reddedilir) */
export function isHttpUrl(s: string): boolean {
  try {
    const u = new URL(s);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}
