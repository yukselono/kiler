/**
 * Formül enjeksiyonu kaçışının geri alınması. Dışa aktarma (lib/export) `=`, `+`, `-`, `@`, sekme ya da CR ile
 * başlayan metin hücrelerinin başına tek tırnak (') koyar; içe aktarırken bu tırnak kaldırılır.
 * Yalnızca tırnaktan sonra bu karakterlerden biri geliyorsa: "'-5" → "-5", "'=TOPLA(A1)" → "=TOPLA(A1)";
 * "'Ahmet'in" ve "'" olduğu gibi kalır.
 */
const ESCAPED = /^'[=+\-@\t\r]/;

export function unescapeFormulaText(s: string): string {
  return ESCAPED.test(s) ? s.slice(1) : s;
}

/** Hücre değeri metinse kaçışı geri alır; diğer değerler (sayı, tarih, mantıksal) olduğu gibi döner. */
export function unescapeCellValue<T>(v: T): T {
  return (typeof v === "string" ? unescapeFormulaText(v) : v) as T;
}
