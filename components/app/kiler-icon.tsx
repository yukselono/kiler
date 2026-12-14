import { type ReactNode, useId } from "react";
import { brandColors as c } from "@/lib/brand";
import { cn } from "@/lib/utils";

/**
 * Logoyla (kavanoz) aynı dilde küçük simgeler: kalın kontur, cam gövde, içinde dalgalı pastel katmanlar, sol üstte
 * parlama. Kontur ve cam temaya uyar (--logo-ink, --logo-glass); pastelin üstündeki ayrıntılar her temada koyu
 * mürekkeptir. 48×48 alanda çizilir, 24 px ve üstünde kullanın.
 */
interface Shape {
  /** Gövde: cam dolgu, dalga kırpması ve dış kontur */
  body: string;
  /** Üstten alta dalgalar: [renk, başlangıç yüksekliği] */
  waves: readonly [string, number][];
  /** Gövdenin arkasındaki parçalar (kulp, anten, boyun) */
  behind?: ReactNode;
  /** Gövdenin üstündeki ayrıntılar */
  detail?: ReactNode;
  /** Cam parlaması; yeri olmayan simgelerde verilmez */
  shine?: string;
}

const ink = { stroke: "var(--logo-ink)" };
const inkFill = { fill: "var(--logo-ink)" };
const glass = { fill: "var(--logo-glass)" };
/** Pastel üstündeki ayrıntı rengi (koyu temada da koyu kalır) */
const mark = c.ink;

const wave = (y: number, flip: boolean) => {
  const a = flip ? -3 : 3;
  return `M-4 ${y} C4 ${y - a} 10 ${y + a} 18 ${y} S32 ${y - a} 38 ${y} S48 ${y + a} 52 ${y} V52 H-4 Z`;
};

const rect = (x: number, y: number, w: number, h: number, r: number) =>
  `M${x + r} ${y} H${x + w - r} A${r} ${r} 0 0 1 ${x + w} ${y + r} V${y + h - r} A${r} ${r} 0 0 1 ${x + w - r} ${y + h} H${x + r} A${r} ${r} 0 0 1 ${x} ${y + h - r} V${y + r} A${r} ${r} 0 0 1 ${x + r} ${y} Z`;

const shapes = {
  /** Su: damla */
  damla: {
    body: "M24 4.5 C24 4.5 9 19.5 9 29 A15 15 0 0 0 39 29 C39 19.5 24 4.5 24 4.5 Z",
    waves: [
      [c.lavender, 21],
      [c.mint, 30],
    ],
    shine: "M15.5 28 V31.5",
  },
  /** Gıda: elma */
  elma: {
    behind: (
      <>
        <path d="M24 16 C24 11 25 8.5 27.5 6" fill="none" style={ink} />
        <path d="M28.5 10.5 C30 6 35 5 38 6 C37.5 10 33 12.5 28.5 10.5 Z" fill={c.mint} strokeWidth={2} style={ink} />
      </>
    ),
    body: "M24 16 C20 12 8 12 8 24.5 C8 34.5 15 43 20 43 C22 43 22.6 42 24 42 C25.4 42 26 43 28 43 C33 43 40 34.5 40 24.5 C40 12 28 12 24 16 Z",
    waves: [
      [c.peach, 22],
      [c.coral, 32],
    ],
    shine: "M14 22.5 V27",
  },
  /** Bebek: biberon */
  biberon: {
    behind: (
      <>
        <path d="M19 14 C19 10 20.5 9.5 20.5 7 A3.5 3.5 0 0 1 27.5 7 C27.5 9.5 29 10 29 14 Z" fill={c.peach} style={ink} />
        <rect x="12" y="13" width="24" height="7" rx="2.5" style={inkFill} />
      </>
    ),
    body: rect(13, 20, 22, 24, 7),
    waves: [
      [c.butter, 25],
      [c.peach, 35],
    ],
    detail: <path d="M30.5 28 H26 M30.5 33 H27.5 M30.5 38 H26" stroke={mark} strokeWidth={2} />,
    shine: "M18 26.5 V31",
  },
  /** Hijyen: pompalı sabunluk */
  sabunluk: {
    behind: (
      <>
        <path d="M21 20 V8.5 H31 A3 3 0 0 1 34 11.5 V13" fill="none" style={ink} />
        <path d="M16.5 8.5 H24" fill="none" style={ink} />
        <rect x="14.5" y="15" width="13" height="6" rx="2" style={inkFill} />
        <circle cx="40" cy="23" r="3.4" fill={c.lavender} strokeWidth={2} style={ink} />
        <circle cx="41.5" cy="32" r="2.2" fill={c.mint} strokeWidth={1.8} style={ink} />
      </>
    ),
    body: rect(8, 21, 26, 23, 7),
    waves: [
      [c.lavender, 27],
      [c.mint, 35],
    ],
    shine: "M13.5 27.5 V31.5",
  },
  /** Sağlık: ilk yardım çantası */
  ilkyardim: {
    behind: <path d="M16.5 15 V10.5 A4 4 0 0 1 20.5 6.5 H27.5 A4 4 0 0 1 31.5 10.5 V15" fill="none" style={ink} />,
    body: rect(5, 14, 38, 29, 8),
    waves: [
      [c.peach, 18],
      [c.coral, 33],
    ],
    detail: <path d="M24 21.5 V35.5 M17 28.5 H31" stroke={mark} strokeWidth={5} />,
    shine: "M10.5 22 V26",
  },
  /** Pişirme: tencere */
  tencere: {
    behind: (
      <>
        <path d="M9 27 H4.5 M39 27 H43.5" fill="none" style={ink} />
        <path d="M12 19 C12 10.5 36 10.5 36 19 Z" fill={c.butter} style={ink} />
        <circle cx="24" cy="9" r="2.6" style={inkFill} />
      </>
    ),
    body: "M8.5 19.5 H39.5 V34 A9 9 0 0 1 30.5 43 H17.5 A9 9 0 0 1 8.5 34 Z",
    waves: [
      [c.peach, 25],
      [c.lavender, 34],
    ],
    shine: "M14 26 V31",
  },
  /** Isınma: alev */
  alev: {
    body: "M25 4 C26 12 38.5 16.5 38.5 29 A14.5 14.5 0 0 1 9.5 29 C9.5 23 13 19.5 15.5 14.5 C17.5 16.5 19 18 19.8 20 C22.8 15 23 9.5 25 4 Z",
    waves: [
      [c.butter, 14],
      [c.peach, 24],
      [c.coral, 34],
    ],
    shine: "M15 26.5 V31",
  },
  /** Enerji: pil */
  pil: {
    behind: <rect x="18" y="4" width="12" height="7" rx="2.5" style={inkFill} />,
    body: rect(11, 9, 26, 35, 7),
    waves: [
      [c.butter, 14],
      [c.mint, 33],
    ],
    detail: <path d="M26.5 16.5 L18.5 28.5 H23 L21.5 37 L30 24.5 H25 Z" fill={mark} stroke={mark} strokeWidth={1.2} />,
    shine: "M15.8 18 V22",
  },
  /** İletişim: antenli radyo */
  radyo: {
    behind: (
      <>
        <path d="M13 17 L32 6" fill="none" style={ink} />
        <circle cx="33" cy="5.8" r="2.4" style={inkFill} />
      </>
    ),
    body: rect(5, 17, 38, 26, 7),
    waves: [
      [c.lavender, 20],
      [c.peach, 34],
    ],
    detail: (
      <>
        <circle cx="16.5" cy="30" r="5.2" fill={c.butter} stroke={mark} strokeWidth={2.2} />
        <path d="M27.5 26.5 H37 M27.5 31.5 H37" stroke={mark} strokeWidth={2.4} />
      </>
    ),
  },
  /** Para & belge: belge ve madeni para */
  belge: {
    body: "M14 5 H26 L36 15 V38 A5 5 0 0 1 31 43 H14 A5 5 0 0 1 9 38 V10 A5 5 0 0 1 14 5 Z",
    waves: [
      [c.lavender, 18],
      [c.mint, 32],
    ],
    detail: (
      <>
        <path d="M26 5 V12 A3 3 0 0 0 29 15 H36" fill="none" style={ink} />
        <path d="M15.5 23 H28 M15.5 29 H23" stroke={mark} strokeWidth={2.4} />
        <circle cx="34.5" cy="35.5" r="8" fill={c.butter} style={ink} />
        <path d="M34.5 31.8 V39.2" stroke={mark} strokeWidth={2.4} />
      </>
    ),
  },
  /** Güvenlik: kalkan */
  kalkan: {
    body: "M24 4.5 C28.5 8 34 9.5 40 9.5 V23 C40 33.5 33 40.5 24 44 C15 40.5 8 33.5 8 23 V9.5 C14 9.5 19.5 8 24 4.5 Z",
    waves: [
      [c.mint, 15],
      [c.lavender, 33],
    ],
    detail: <path d="M16.5 24.5 L22 30 L32 19.5" fill="none" stroke={mark} strokeWidth={3.6} />,
  },
  /** Yapılacak: kontrol listesi */
  pano: {
    body: rect(9, 8, 30, 36, 7),
    waves: [
      [c.butter, 13],
      [c.peach, 30],
    ],
    detail: (
      <>
        <rect x="16.5" y="4" width="15" height="8" rx="3" style={inkFill} />
        <path d="M15 22.5 L17.8 25.3 L22.2 19.8 M15 34 L17.8 36.8 L22.2 31.3 M27 23 H33 M27 34.5 H33" fill="none" stroke={mark} strokeWidth={2.6} />
      </>
    ),
  },
  /** Konum: raflı dolap */
  dolap: {
    body: rect(8, 4.5, 32, 39, 7),
    waves: [
      [c.butter, 9],
      [c.mint, 24],
    ],
    detail: (
      <>
        <path d="M8 24 H40" fill="none" style={ink} />
        <rect x="14" y="14" width="7" height="8.6" rx="2" fill={c.lavender} stroke={mark} strokeWidth={2} />
        <rect x="26" y="12" width="8" height="10.6" rx="2" fill={c.peach} stroke={mark} strokeWidth={2} />
        <path d="M21 33.5 H27" stroke={mark} strokeWidth={2.8} />
      </>
    ),
  },
  /** Logodaki kavanozun sadesi: bilinmeyen başlık */
  kavanoz: {
    behind: <rect x="13" y="4.5" width="22" height="7.5" rx="2.5" style={inkFill} />,
    body: rect(9, 13, 30, 31, 10),
    waves: [
      [c.lavender, 22],
      [c.peach, 29],
      [c.mint, 36],
    ],
    shine: "M14.5 22 V28",
  },
  /** Stoktan düş: azalan kavanoz */
  eksilt: {
    behind: <rect x="13" y="4.5" width="22" height="7.5" rx="2.5" style={inkFill} />,
    body: rect(9, 13, 30, 31, 10),
    waves: [[c.peach, 26]],
    detail: <path d="M18 35 H30" stroke={mark} strokeWidth={3.6} />,
    shine: "M14.5 21 V25",
  },
  kamera: {
    behind: <path d="M15.5 14 L18 8.5 H30 L32.5 14" fill={c.butter} style={ink} />,
    body: rect(4.5, 13, 39, 30, 8),
    waves: [
      [c.lavender, 17],
      [c.peach, 34],
    ],
    detail: (
      <>
        <circle cx="24" cy="28" r="8" fill="#fff" stroke={mark} strokeWidth={2.6} />
        <circle cx="24" cy="28" r="3.6" fill={c.mint} stroke={mark} strokeWidth={2} />
      </>
    ),
  },
  barkod: {
    body: rect(4.5, 8, 39, 32, 7),
    waves: [[c.mint, 11]],
    detail: (
      <>
        <path d="M12.5 17 V31 M27 17 V31 M35.5 17 V31" stroke={mark} strokeWidth={3.2} />
        <path d="M18 17 V31 M22 17 V31 M31.3 17 V31" stroke={mark} strokeWidth={1.7} />
      </>
    ),
  },
  kalem: {
    body: "M7 41 L9.5 30.5 L30 10 A5.3 5.3 0 0 1 37.5 10 L38 10.5 A5.3 5.3 0 0 1 38 18 L17.5 38.5 Z",
    waves: [
      [c.coral, 4],
      [c.butter, 17],
    ],
    detail: <path d="M26.5 13.5 L34.5 21.5 M9.5 30.5 L17.5 38.5" fill="none" stroke={mark} strokeWidth={2.2} />,
  },
  koli: {
    body: "M22 5.5 A4 4 0 0 1 26 5.5 L39.5 12.5 A3 3 0 0 1 41 15 V33 A3 3 0 0 1 39.5 35.6 L26 42.7 A4 4 0 0 1 22 42.7 L8.5 35.6 A3 3 0 0 1 7 33 V15 A3 3 0 0 1 8.5 12.5 Z",
    waves: [
      [c.butter, 2],
      [c.peach, 19],
    ],
    detail: <path d="M8 14 L24 22.5 L40 14 M24 22.5 V42 M16 9.5 L32 18" fill="none" stroke={mark} strokeWidth={2.4} />,
  },
  sepet: {
    behind: <path d="M14.5 21 L21 7 M33.5 21 L27 7" fill="none" style={ink} />,
    body: "M6.5 19 H41.5 L38 38.6 A5.5 5.5 0 0 1 32.6 43 H15.4 A5.5 5.5 0 0 1 10 38.6 Z",
    waves: [
      [c.mint, 21],
      [c.lavender, 34],
    ],
    detail: <path d="M17.5 26 L18.5 36 M24 26 V36 M30.5 26 L29.5 36" stroke={mark} strokeWidth={2.4} />,
  },
  /** Fiş: alt kenarı tırtıklı uzun kâğıt, satırlar ve tutar */
  fis: {
    body: "M12 4.5 H36 A3 3 0 0 1 39 7.5 V43 L35 40 L31 43 L27 40 L23 43 L19 40 L15 43 L12 40 L9 43 V7.5 A3 3 0 0 1 12 4.5 Z",
    waves: [
      [c.butter, 17],
      [c.peach, 31],
    ],
    detail: (
      <>
        <path d="M15 13 H33 M15 19.5 H27 M15 26 H30" stroke={mark} strokeWidth={2.4} />
        <path d="M15 33.5 H21 M28 33.5 H33" stroke={mark} strokeWidth={3} />
      </>
    ),
  },
  /** Ara: büyüteç (cam mercek, sapı arkada) */
  buyutec: {
    behind: <path d="M30.5 30.5 L41.5 41.5" fill="none" style={ink} strokeWidth={6.5} />,
    body: "M6.5 20.5 A14 14 0 1 0 34.5 20.5 A14 14 0 1 0 6.5 20.5 Z",
    waves: [
      [c.mint, 17],
      [c.lavender, 27],
    ],
  },
  /** Deprem sonrası: çatlak ev */
  deprem: {
    body: "M7.5 22.5 L24 7.5 L40.5 22.5 V38.5 A4.5 4.5 0 0 1 36 43 H12 A4.5 4.5 0 0 1 7.5 38.5 Z",
    waves: [
      [c.peach, 25],
      [c.butter, 35],
    ],
    detail: <path d="M25 11 L21 20 L27.5 26.5 L22 34 L25 43" fill="none" stroke={mark} strokeWidth={2.6} />,
  },
} satisfies Record<string, Shape>;

export type KilerIconName = keyof typeof shapes;

export function KilerIcon({ name, className }: { name: KilerIconName; className?: string }) {
  const id = useId();
  const s: Shape = shapes[name];
  return (
    <svg viewBox="0 0 48 48" className={cn("size-8 shrink-0", className)} strokeWidth={2.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {s.behind}
      <clipPath id={id}>
        <path d={s.body} />
      </clipPath>
      <path d={s.body} style={glass} />
      <g clipPath={`url(#${id})`}>
        {s.waves.map(([fill, y], i) => (
          <path key={y} d={wave(y, i % 2 === 1)} fill={fill} />
        ))}
      </g>
      {s.shine ? <path d={s.shine} stroke="#fff" strokeWidth={2.6} opacity={0.85} /> : null}
      <path d={s.body} fill="none" style={ink} />
      {s.detail}
    </svg>
  );
}

const CATEGORY_ICONS: Record<string, KilerIconName> = {
  Su: "damla",
  Gıda: "elma",
  Bebek: "biberon",
  Hijyen: "sabunluk",
  Sağlık: "ilkyardim",
  Pişirme: "tencere",
  Isınma: "alev",
  Enerji: "pil",
  İletişim: "radyo",
  "Para & belge": "belge",
  Güvenlik: "kalkan",
  Yapılacak: "pano",
};

/** Katalog kategorisinin simgesi (lib/i18n/tr.ts `CATEGORIES`); bilinmeyen kategoride kavanoz. */
export function categoryIcon(category: string): KilerIconName {
  return CATEGORY_ICONS[category] ?? "kavanoz";
}
