/** Satır kaydırma hareketinin kararları (saf). Sağa: tamam (alındı, tüketildi…), sola: çıkar (sil, atıldı…). */

export type SwipeSide = "right" | "left";

/** iOS'ta ekran kenarından kaydırma "geri" hareketidir: o şeritte başlayan dokunuş sayılmaz */
export const EDGE_PX = 24;
/** Yön bu kadar hareketten sonra belli olur */
const LOCK_PX = 10;
/** Hızlı fırlatma: bu hızın (px/ms) üstünde ve en az bu kadar yolda eşik beklenmez */
const FLING_SPEED = 0.6;
const FLING_MIN_PX = 64;

/** İşlemin gerçekleşeceği mesafe: satırın %38'i, 110–180 px arası (geniş ekranda el uzağa gitmesin) */
export const commitDistance = (width: number): number => Math.min(180, Math.max(110, width * 0.38));

/** Sayfa çevirmek geri alınabilir ve zararsızdır: daha kısa yol yeter (genişliğin dörtte biri, 72–120 px) */
export const turnDistance = (width: number): number => Math.min(120, Math.max(72, width * 0.25));

export const startsAtEdge = (x: number, viewport: number): boolean => x < EDGE_PX || x > viewport - EDGE_PX;

/** Hareketin yönü: henüz belli değil, sayfa kaydırma ya da satır kaydırma */
export function swipeAxis(dx: number, dy: number): "none" | "scroll" | "swipe" {
  const x = Math.abs(dx);
  const y = Math.abs(dy);
  if (Math.max(x, y) < LOCK_PX) return "none";
  return x > y * 1.5 ? "swipe" : "scroll";
}

/** İzin verilmeyen yöne satır yalnızca biraz esner */
export function swipeOffset(dx: number, allowed: Record<SwipeSide, boolean>): number {
  return allowed[dx > 0 ? "right" : "left"] ? dx : Math.sign(dx) * Math.min(24, Math.abs(dx) * 0.15);
}

/** Parmak kalkınca hangi işlem yapılır; `speed` son hareketin hızı (px/ms, sağa artı) */
export function swipeResult(dx: number, speed: number, width: number, allowed: Record<SwipeSide, boolean>, distance = commitDistance(width)): SwipeSide | null {
  const side: SwipeSide = dx > 0 ? "right" : "left";
  if (!allowed[side]) return null;
  // Geri çekerken bırakmak vazgeçmektir
  if (Math.abs(speed) > FLING_SPEED && Math.sign(speed) !== Math.sign(dx)) return null;
  const far = Math.abs(dx) >= distance;
  const fling = Math.abs(speed) > FLING_SPEED && Math.abs(dx) >= FLING_MIN_PX;
  return far || fling ? side : null;
}

/** Kendi yan boşluğu olmayan satırlarda (kart içinde) kayarken yazı ile renk arasında boşluk bırakır; dururken görünmez */
export const swipeGutter =
  "before:absolute before:inset-y-0 before:right-full before:w-3 before:bg-card after:absolute after:inset-y-0 after:left-full after:w-3 after:bg-card";
