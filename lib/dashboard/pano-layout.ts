/**
 * Panonun tablet ve masaüstü ızgarası (saf). Kartların boyu içeriğe göre değişir: burada iki sütunun kartları satır satır
 * aynı yerde bitsin diye "kritik eksik" kartının yeri, çizelgenin ve "sıradakiler"in satır sayısı seçilir. Yükseklikler
 * yaklaşıktır; kalan küçük farkı ızgaranın esnemesi kapatır. Telefonda kullanılmaz.
 */
export interface PanoContent {
  hero: boolean;
  /** Miktarı yanlış görünen gıda kartı */
  check: boolean;
  /** "Bugün": zamanı gelen işler ve bu haftanın kontrolleri */
  today: number;
  upcoming: number;
  /** Kritik eksikler ve "Hepsini listeye ekle" düğmesi */
  gaps: number;
  gapButton: boolean;
  /** Çizelgedeki kayıtlar; tüketilecekler ve sıradakiler */
  entries: number;
  consume: number;
  next: number;
}

export interface PanoLayout {
  /** CSS `grid-template-areas` */
  areas: string;
  /** Çizelgede açık duran satır */
  rows: number;
  /** "Sıradakiler"de görünen satır */
  next: number;
}

/** Telefonda da görünen satırlar; geniş ekranda bundan azı gösterilmez */
export const TIMELINE_ROWS = 5;
export const NEXT_ROWS = 3;
export const CONSUME_ROWS = 4;
const TODAY_ROWS = 4;
const GAP_ROWS = 3;
const MAX_ROWS = 12;

/** Yaklaşık yükseklikler (px) */
const GAP = 20;
const HERO = 350;
const EMPTY = 110;
const HEAD = 84;
const MORE = 48;

const todayHeight = (c: PanoContent) => (c.today ? HEAD + 72 * Math.min(c.today, TODAY_ROWS) : EMPTY) + (c.today > TODAY_ROWS || c.upcoming ? MORE : 0);
const gapsHeight = (c: PanoContent) => (c.gaps ? HEAD + 48 * Math.min(c.gaps, GAP_ROWS) + (c.gapButton ? 60 : 0) : EMPTY);
const chartHeight = (c: PanoContent, rows: number) => 132 + 58 * rows + (c.entries > rows ? MORE : 0);
const listHeight = (c: PanoContent, next: number) =>
  HEAD + 86 * Math.min(c.consume, CONSUME_ROWS) + (c.consume > CONSUME_ROWS ? MORE : 0) + 48 * next + (c.consume && next ? 40 : 0);

const range = (from: number, to: number) => Array.from({ length: Math.max(0, to - from) + 1 }, (_, i) => from + i);

const PLACES = {
  top: { above: ["hero today", "hero gaps"], below: ["chart next"] },
  right: { above: ["hero today"], below: ["chart gaps", "chart next"] },
  left: { above: ["hero today"], below: ["chart next", "gaps next"] },
} as const;

export function panoLayout(c: PanoContent): PanoLayout {
  const quoted = (rows: readonly string[]) => rows.map((r) => `"${r}"`).join(" ");
  const check = c.check ? ["check check"] : [];
  const minRows = Math.min(TIMELINE_ROWS, c.entries);
  const minNext = Math.min(NEXT_ROWS, c.next);
  const list = c.consume + c.next > 0;

  if (!c.hero || !list) {
    const above = c.hero ? PLACES.top.above : ["today gaps"];
    const below = c.entries ? [list ? "chart next" : "chart chart"] : [];
    return { areas: quoted([...above, ...check, ...below]), rows: minRows, next: minNext };
  }

  const today = todayHeight(c);
  const gaps = gapsHeight(c);
  let best: { cost: number; place: keyof typeof PLACES; rows: number; next: number } | null = null;
  for (const place of ["top", "right", "left"] as const) {
    const above = Math.abs(HERO - today - (place === "top" ? GAP + gaps : 0));
    for (const rows of range(minRows, Math.min(MAX_ROWS, c.entries))) {
      for (const next of range(minNext, Math.min(MAX_ROWS, c.next))) {
        const left = chartHeight(c, rows) + (place === "left" ? GAP + gaps : 0);
        const right = listHeight(c, next) + (place === "right" ? GAP + gaps : 0);
        // Fark eşitse kısa pano ve üstte duran kritik eksik yeğlenir
        const cost = above + Math.abs(left - right) + 6 * (rows - minRows + next - minNext) + (place === "top" ? 0 : 40);
        if (!best || cost < best.cost) best = { cost, place, rows, next };
      }
    }
  }
  const { place, rows, next } = best!;
  return { areas: quoted([...PLACES[place].above, ...check, ...PLACES[place].below]), rows, next };
}
