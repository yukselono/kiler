/**
 * iOS'ta ana ekrana eklenen uygulamada klavye kapanınca pencere bazen kısa ya da kaymış kalıyor (WebKit 329518):
 * `bottom: 0` olan çubuklar ekranın ortasında asılı duruyor. Burada o boşluk hesaplanır; uygulayan:
 * components/app/bottom-gap-fix.tsx.
 */
export interface ViewportReading {
  /** Bu genişlikte, klavye yokken görülen en büyük pencere yüksekliği */
  fullHeight: number;
  /** window.innerHeight */
  innerHeight: number;
  /** visualViewport: height, offsetTop, scale */
  visualHeight: number;
  offsetTop: number;
  scale: number;
  /** Yazı alanı odakta: klavye açık olabilir */
  editing: boolean;
}

/** Yuvarlama farkları ve küçük oynamalar düzeltilmez. */
const DEAD_ZONE = 8;

/**
 * Alt çubukların kaç piksel aşağı inmesi gerektiği. Kısalma ve kayma birlikte görülürse toplanmaz, büyüğü alınır:
 * çubuk en kötü durumda biraz yukarıda kalır, hiçbir zaman ekranın altına kaçmaz.
 */
export function bottomGap(v: ViewportReading): number {
  if (v.editing || Math.abs(v.scale - 1) > 0.01) return 0;
  const gap = Math.max(v.fullHeight - Math.min(v.innerHeight, v.visualHeight), v.offsetTop);
  // Ekranın yarısından büyük bir fark klavye değildir (ör. bölünmüş ekran): dokunma.
  if (gap < DEAD_ZONE || gap > v.fullHeight / 2) return 0;
  return Math.round(gap);
}
