/**
 * Yuvarlama yardımcıları. Kayan nokta gürültüsü (0,3 × 3 × 14 = 12,599999999999998) hedefleri
 * bir birim şişirmesin diye yukarı yuvarlama ε toleranslıdır.
 */

const EPS = 1e-9;

/** Kayan nokta gürültüsünü temizler: 12.599999999999998 → 12.6, 4851.000000000001 → 4851 */
export function fixFloat(x: number, digits = 9): number {
  if (!Number.isFinite(x)) return x;
  const f = 10 ** digits;
  const r = Math.round(x * f) / f;
  return r === 0 ? 0 : r; // -0 → 0
}

/** `x`'i `step` katına yukarı yuvarlar: ceil(x/step − ε)·step. roundUp(10.5, 0.1) = 10.5, roundUp(12.6) = 13 */
export function roundUp(x: number, step = 1): number {
  if (!Number.isFinite(x)) return x;
  return fixFloat(Math.ceil(x / step - EPS) * step);
}

/** Tam sayıya yukarı yuvarlar (adet, rulo, L, ml, g, Wh). */
export function ceilInt(x: number): number {
  return roundUp(x, 1);
}

/** Kalori en yakın tama yuvarlanır (yukarı değil): 4500 × 1,1 × 14 = 69.300, 69.301 değil. */
export function roundKcal(x: number): number {
  return fixFloat(Math.round(fixFloat(x, 6)));
}

/** Hedef birimine göre yuvarlama: kcal → en yakın; kg → 0,1 yukarı; diğerleri → tam sayıya yukarı. */
export function roundForUnit(x: number, unit: string): number {
  if (unit === "kcal") return roundKcal(x);
  if (unit === "kg") return roundUp(x, 0.1);
  return ceilInt(x);
}
