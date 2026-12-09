/**
 * Hata ekranları (app/error.tsx, app/(app)/error.tsx, app/global-error.tsx) için yardımcılar. Üretimde hata
 * iletisi asla gösterilmez; yalnızca sunucu günlüğüyle eşleştirmeye yarayan kısa başvuru kodu (digest) gösterilir.
 */

/** Sunucu hatasının özet kimliği (Next.js `digest`); yoksa ya da geçersizse undefined. */
export function errorReference(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("digest" in error)) return undefined;
  const digest = (error as { digest?: unknown }).digest;
  if (typeof digest !== "string" && typeof digest !== "number") return undefined;
  const ref = String(digest).trim();
  // Yalnızca beklenen karakterler (sayı/harf/tire); aşırı uzunsa kısaltılır.
  return /^[\w-]+$/.test(ref) ? ref.slice(0, 32) : undefined;
}

/** Geliştirmede hata ayrıntısı (ileti); üretimde her zaman undefined. */
export function errorDetail(error: unknown, nodeEnv: string | undefined = process.env.NODE_ENV): string | undefined {
  if (nodeEnv === "production") return undefined;
  if (error instanceof Error) return error.message || error.name;
  if (typeof error === "string") return error;
  return undefined;
}
