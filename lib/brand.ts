/**
 * Kiler logosu: dalgalı pastel katmanlarla dolu bir kavanoz. Renkler ve geometri (512×512 alanında) tek yerde;
 * uygulama içi logo (components/app/logo.tsx) ve simge üreticisi (scripts/brand.ts, `pnpm brand`) buradan okur.
 */

export const brandColors = {
  ink: "#2B2350",
  cream: "#FFF9F3",
  lavender: "#C7B5FF",
  peach: "#FFBDA3",
  mint: "#9FE6CB",
  butter: "#FFDD7A",
  coral: "#FF9F7E",
  /** Koyu zeminde kavanoz camı ve kapak şeridi */
  glassDark: "#3B3268",
  stripeDark: "#8E7BD6",
  /** Simge arka planı: lavantadan şeftaliye, köşelerde nane ve tereyağı */
  bgFrom: "#E3D6FF",
  bgTo: "#FFD6C7",
  bgMint: "#C6F1DF",
  bgButter: "#FFF0B8",
} as const;

/** Logonun kapladığı alan (parıltı dahil). */
export const markViewBox = "120 72 320 384";

export const jar = {
  body: { x: 136, y: 168, width: 240, height: 268, rx: 76 },
  stroke: 22,
  lid: { x: 172, y: 102, width: 168, height: 52, rx: 18 },
  lidStripe: { x: 194, y: 118, width: 46, height: 10, rx: 5 },
  /** Cam parlaması (sol iç kenar) */
  highlight: "M176 232 V300",
  /** Gövdeden taşan dalgalar; gövde ile kırpılır. Yatay kaydırma payı her iki yanda ~45 birim. */
  waves: [
    { fill: brandColors.lavender, d: "M90 252 C150 220 212 286 268 252 S378 222 430 250 V470 H90 Z" },
    { fill: brandColors.peach, d: "M90 316 C152 290 214 346 272 316 S382 294 430 318 V470 H90 Z" },
    { fill: brandColors.mint, d: "M90 380 C160 360 220 404 280 378 S390 362 430 382 V470 H90 Z" },
  ],
  sparkle: {
    x: 386,
    y: 132,
    d: "M0 -40 C5 -12 12 -5 40 0 C12 5 5 12 0 40 C-5 12 -12 5 -40 0 C-12 -5 -5 -12 0 -40 Z",
  },
} as const;

/** Küçük boyutlar (favicon) için sade kavanoz: kalın kontur, iri kapak, parıltısız. */
export const jarSimple = {
  stroke: 34,
  lid: { x: 164, y: 94, width: 184, height: 62, rx: 22 },
  waves: [
    { fill: brandColors.lavender, d: "M90 262 C150 226 214 296 270 258 S380 228 430 256 V470 H90 Z" },
    { fill: brandColors.peach, d: "M90 330 C156 300 214 362 276 330 S386 306 430 332 V470 H90 Z" },
    { fill: brandColors.mint, d: "M90 392 C160 372 220 414 282 390 S392 376 430 394 V470 H90 Z" },
  ],
} as const;

/** "kiler" yazısı: yuvarlak uçlu tek çizgi harfler (taban çizgisi y=200, x-yüksekliği 100, çizgi 26). */
export const wordmark = {
  viewBox: "0 20 440 200",
  stroke: 26,
  strokes: [
    "M20 46 V200",
    "M86 104 L28 156",
    "M54 134 L92 200",
    "M136 108 V200",
    "M184 46 V172 Q184 200 212 200",
    "M247 152 H321 A37 37 0 1 0 310 178",
    "M362 200 V108",
    "M362 150 C366 120 384 104 414 106",
  ],
  dot: { cx: 136, cy: 56, r: 18 },
} as const;
