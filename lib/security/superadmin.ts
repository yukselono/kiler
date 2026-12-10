/**
 * Süper yönetici: `SUPERADMIN_EMAILS` ortam değişkenindeki adresler (virgülle ayrılmış). Adresler koda yazılmaz
 * (depo herkese açık). Giriş yalnızca e-postaya gelen kodla yapıldığından adres doğrulanmış sayılır.
 *
 * Yetkiler: kayıt davet kodu üretme ve iptal etme (Ayarlar → Davet kodları). Davetle kayıt modunda süper yönetici
 * adresi kodsuz da hesap açabilir (ilk kurulum).
 *
 * Next.js'e bağlı değildir.
 */
type Env = Record<string, string | undefined>;

export function superadminEmails(env: Env = process.env): ReadonlySet<string> {
  return new Set(
    (env.SUPERADMIN_EMAILS ?? "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter((s) => s.includes("@")),
  );
}

export function isSuperadmin(email: string | null | undefined, env: Env = process.env): boolean {
  if (!email) return false;
  return superadminEmails(env).has(email.trim().toLowerCase());
}
