/**
 * Stoğa giren ürünü alışveriş listesiyle eşleştirme (saf; SPEC §5.6). Veritabanı tarafı: `settleListForLot`
 * (lib/services/list.ts). Sonuç istemciye de gider ve bildirim metni burada kurulur.
 */
import { normalizeTr } from "@/lib/dates";
import { convertLotToTargetUnit } from "@/lib/engine/gap";
import { isCountUnit } from "@/lib/engine/units";
import { formatNumber } from "@/lib/i18n/tr";

/** Stoğa giren ürün yüzünden değişen liste satırı. */
export interface SettledListItem {
  id: string;
  title: string;
  /** true: satır "alındı" oldu; false: miktarı azaldı, `remaining` kadar kaldı */
  done: boolean;
  remaining: number;
  unit: string;
  /** "Geri al" için önceki değerler */
  before: { quantity: number; note: string | null };
}

export interface StockedProduct {
  /** Ürün adı; ürün belirtilmeden eklendiyse null */
  name: string | null;
  brand: string | null;
  /** Katalog kaleminin adı */
  itemName: string;
}

/* ------------------------------------------------------------------ */
/* Ad eşleştirme (elle yazılan satırlar)                               */
/* ------------------------------------------------------------------ */

/** Ürünü tanımlamayan sözcükler: miktar, ambalaj, bağlaç ("2 paket süt" → süt). */
const NOISE = new Set("adet paket kutu sise koli l lt ml cl g gr kg li lu x ve ile icin".split(" "));
/** Ad sonunda durabilen boy kodları: "Alkalin Pil AA" adının asıl sözcüğü "pil"dir. */
const SIZE_CODES = new Set(["aa", "aaa"]);
/** Türkçe iyelik ve çoğul ekleri: "konserve" ~ "konservesi", "süt" ~ "sütü", "pil" ~ "piller". */
const SUFFIX = /^(?:s?[iu]|l[ae]r[iu]?)$/;
/** Ek alınca yumuşayan son ünsüz: "balık" ~ "balığı", "kâğıt" ~ "kâğıdı". */
const SOFTENED: Record<string, string> = { k: "g", p: "b", t: "d" };

function words(s: string | null): string[] {
  return normalizeTr(s ?? "")
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !/\d/.test(w) && !NOISE.has(w));
}

function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  if (short.length < 2) return false;
  const soft = SOFTENED[short.at(-1)!];
  return [short, ...(soft ? [short.slice(0, -1) + soft] : [])].some((stem) => long.startsWith(stem) && SUFFIX.test(long.slice(stem.length)));
}

/** Türkçede asıl ad sondadır: "Yarım Yağlı Süt" → süt, "Süt Kremi" → kremi. */
const headWord = (ws: string[]) => ws.filter((w) => !SIZE_CODES.has(w)).at(-1);

/**
 * Elle yazılan liste satırı bu ürünü mü anlatıyor? Yanlış satırı işaretlememek için temkinlidir:
 * - Çok sözcüklü satır: her sözcük ürünün markasında ya da adında geçmeli ("ton balığı" → "Dardanel Ton Balığı").
 * - Tek sözcük: ürün adının asıl sözcüğü olmalı ("süt" → "Süt Kremi" eşleşmez) ya da marka olmalı ("Prima").
 * - Katalog kaleminin adı (parantez içi örnekler hariç) birebir yazılmışsa ürün adına bakılmaz ("ıslak mendil").
 */
export function listTitleMatches(title: string, p: StockedProduct): boolean {
  const wanted = words(title);
  if (wanted.length === 0) return false;
  const name = words(p.name);
  const brand = words(p.brand);
  const itemAll = words(p.itemName.replace(/\([^)]*\)/g, " "));
  const item = wanted.some((w) => SIZE_CODES.has(w)) ? itemAll : itemAll.filter((w) => !SIZE_CODES.has(w));

  if (item.length === wanted.length && wanted.every((w) => item.some((h) => sameWord(w, h)))) return true;
  if (wanted.length === 1) {
    const [w] = wanted;
    if (w === "su" && item.includes("icme")) return true; // "su" → "İçme suyu"
    const head = headWord(name);
    return (!!head && sameWord(w, head)) || (brand.length === 1 && brand[0] === w);
  }
  return wanted.every((w) => [...brand, ...name].some((h) => sameWord(w, h)));
}

/* ------------------------------------------------------------------ */
/* Miktar                                                              */
/* ------------------------------------------------------------------ */

export interface LotAmount {
  quantity: number;
  unit: string;
  product: { packSize: number | null; packUnit: string | null; kcalPerPack: number | null } | null;
  item: { slug: string; name: string; category: string; unit: string; packSize: number | null; packUnit: string | null; kcalPerPack: number | null };
}

/**
 * Lot eklendikten sonra listede kalan miktar (satırın biriminde); 0 → tamamı alındı. Birimler paket boyutuyla
 * çevrilir (5 L'lik 2 şişe → 10 L); iki sayım birimi 1'e 1 sayılır. Çevrilemeyen birimde satır alınmış sayılır.
 */
export function remainingAfter(list: { quantity: number; unit: string }, lot: LotAmount): number {
  const got =
    convertLotToTargetUnit(
      { id: "", slug: lot.item.slug, quantity: lot.quantity, unit: lot.unit, status: "active", dateType: "none", product: lot.product },
      list.unit,
      { ...lot.item, defaultPriority: "iyi" },
    ) ?? (isCountUnit(lot.unit) && isCountUnit(list.unit) ? lot.quantity : null);
  if (got === null) return 0;
  const left = list.quantity - got;
  // Sayılan şeyin kesri olmaz; ölçülende yuvarlama artığı satırı açık bırakmasın.
  if (isCountUnit(list.unit)) return Math.max(0, Math.ceil(left - 0.05));
  return left < 0.01 ? 0 : Math.round(left * 1000) / 1000;
}

const trNumber = (s: string) => Number(s.replace(/\./g, "").replace(",", "."));

/** Plandan gelen not miktarı yineler ("13 × 5 L · Erikli", "≈ 24.255 kcal"): miktar azalınca not da güncellenir. */
export function noteForQuantity(note: string | null, before: number, after: number): string | null {
  if (!note || !(before > 0)) return note;
  const packs = note.match(/^\d+ × ([\d.,]+) ([\s\S]*)$/);
  if (packs && trNumber(packs[1]) > 0) return `${Math.max(1, Math.ceil(after / trNumber(packs[1]) - 1e-9))} × ${packs[1]} ${packs[2]}`;
  const kcal = note.match(/^≈ ([\d.,]+) kcal([\s\S]*)$/);
  if (kcal) return `≈ ${formatNumber((trNumber(kcal[1]) * after) / before, 0)} kcal${kcal[2]}`;
  return note;
}

/* ------------------------------------------------------------------ */
/* Bildirim                                                            */
/* ------------------------------------------------------------------ */

const MAX_NAMES = 3;

function joinNames(names: string[]): string {
  const shown = names.slice(0, MAX_NAMES).join(", ");
  return names.length > MAX_NAMES ? `${shown} ve ${names.length - MAX_NAMES} kalem daha` : shown;
}

/** "Alışveriş listesinde işaretlendi: İçme suyu. Listede kalan: Pil AA (4 adet)." */
export function settledMessage(items: readonly SettledListItem[]): string {
  const done = items.filter((i) => i.done).map((i) => i.title);
  const open = items.filter((i) => !i.done).map((i) => `${i.title} (${formatNumber(i.remaining, 2)} ${i.unit})`);
  return [
    done.length ? `Alışveriş listesinde işaretlendi: ${joinNames(done)}.` : null,
    open.length ? `Listede kalan: ${joinNames(open)}.` : null,
  ]
    .filter(Boolean)
    .join(" ");
}
