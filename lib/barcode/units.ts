/** Paket birimleri: ürün formu ve fotoğraftan okuma (lib/ai/label.ts) aynı listeyi kullanır. */
export const PACK_UNITS = ["g", "kg", "ml", "L", "adet", "rulo", "paket", "kutu", "şişe", "tablet", "Wh", "mAh"] as const;
export type PackUnit = (typeof PACK_UNITS)[number];
