/**
 * Tablo sütunlarını uygulama alanlarına eşleme (SPEC §5.11):
 * bulanık katalog eşleşmesi, öncelik, kontrol sıklığı, saklama ipucu, "Tamam" kutusu,
 * SKT hücresi ve tarih türü, mağaza adları, sipariş durumu, tutar.
 *
 * Hepsi saf fonksiyonlardır; veritabanına erişmez.
 */
import { endOfMonthIso, isoDate, isValidIso, normalizeTr, parseDateInput } from "@/lib/dates";
import type { DatePrecision, DateType, Priority } from "@/lib/engine/types";
import { parseTrNumber } from "./parseQuantity";
import type { CatalogEntry, OrderStatus, SheetPrimitive, StorageHint } from "./types";

/* ------------------------------------------------------------------ */
/* Metin yardımcıları                                                  */
/* ------------------------------------------------------------------ */

/** Hücre değerini kırpılmış metne çevirir; boşsa null. */
export function cellText(v: SheetPrimitive | undefined): string | null {
  if (v == null) return null;
  if (v instanceof Date) return isNaN(v.getTime()) ? null : v.toISOString().slice(0, 10);
  const s = String(v).replace(/\u00a0/g, " ").trim();
  return s ? s : null;
}

/** Eşleştirme için sadeleştirme: Türkçe karakterler, noktalama, fazla boşluk. */
export function normalizeForMatch(s: string): string {
  return normalizeTr(s.replace(/&/g, " ve ").replace(/['’`´]/g, ""))
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Türkçe karakterleri sadeleştirip slug üretir: "Kedi maması (kuru)" → "kedi-mamasi-kuru" */
export function slugifyTr(s: string, maxLength = 60): string {
  const slug = normalizeForMatch(s).replace(/\s+/g, "-").slice(0, maxLength).replace(/-+$/g, "");
  return slug || "kalem";
}

/** Hane kalemi slug'ı: "h-" + ad */
export function householdSlug(name: string): string {
  return `h-${slugifyTr(name)}`;
}

/* ------------------------------------------------------------------ */
/* Bulanık eşleşme                                                     */
/* ------------------------------------------------------------------ */

/** Levenshtein uzaklığı (iki satırlı dinamik programlama). */
export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = new Array<number>(b.length + 1);
  let cur = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= b.length; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
    }
    [prev, cur] = [cur, prev];
  }
  return prev[b.length];
}

/** 1 − uzaklık / uzun olanın boyu (0..1) */
export function levenshteinRatio(a: string, b: string): number {
  const max = Math.max(a.length, b.length);
  if (max === 0) return 1;
  return 1 - levenshtein(a, b) / max;
}

const STOPWORDS = new Set(["ve", "ile", "ya", "da", "de", "veya", "icin", "bir", "olan", "gibi", "vb", "vs", "the", "of"]);

/** Ürün adındaki miktar/paket ifadeleri eşleşmeyi bozmasın: "Powerbank 20.000 mAh", "AA pil 8'li" */
const QTY_IN_NAME_RE =
  /\b\d+(?:[.,]\d+)*\s*(?:x\s*\d+(?:[.,]\d+)*\s*)?(?:l|lt|litre|ml|cl|kg|kilo|g|gr|gram|mah|wh|adet|li|lu|lik|luk|paket|kutu|rulo|tane)\b/g;

/** Ölçü ifadeleri: "120x120", "3 x 75", "50×70 cm" */
const DIMENSION_RE = /\b\d+(?:[.,]\d+)?\s*[x×*]\s*\d+(?:[.,]\d+)?(?:\s*[x×*]\s*\d+(?:[.,]\d+)?)?(?:\s*(?:cm|mm|m)\b)?/g;

/** Ağırlığı düşük "niteleyici" sözcükler */
const QUALIFIERS = new Set(["numara", "no", "beden", "boy", "adet", "paket", "kutu", "set", "li", "lu", "genel", "tip", "tipi", "model"]);

function tokensOf(text: string): string[] {
  const lowered = normalizeTr(text.replace(/&/g, " ve ").replace(/['’`´]/g, ""));
  return lowered
    .replace(QTY_IN_NAME_RE, " ")
    .replace(DIMENSION_RE, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((t) => t && !STOPWORDS.has(t));
}

function tokenWeight(t: string): number {
  if (/^\d+$/.test(t)) return 0.3;
  if (QUALIFIERS.has(t)) return 0.3;
  if (t.length <= 2) return 0.6;
  return 1;
}

/** Hafif Türkçe kök: iyelik/belirtme ekini atar, yumuşamayı geri alır ("dudugu" → "duduk", "lambasi" → "lamba"). */
function stem(t: string): string {
  if (t.length < 5 || /^\d+$/.test(t)) return t;
  let s = t;
  for (const suf of ["lari", "leri", "lar", "ler", "si", "su", "yu", "yi", "i", "u"]) {
    if (s.endsWith(suf) && s.length - suf.length >= 3) {
      s = s.slice(0, -suf.length);
      break;
    }
  }
  if (s !== t && s.length >= 4) {
    const last = s[s.length - 1];
    const hard: Record<string, string> = { g: "k", d: "t", b: "p" };
    if (hard[last]) s = s.slice(0, -1) + hard[last];
  }
  return s;
}

function tokenSim(a: string, b: string): number {
  if (a === b) return 1;
  const aNum = /^\d+$/.test(a);
  const bNum = /^\d+$/.test(b);
  if (aNum || bNum) return 0;
  if (stem(a) === stem(b)) return 0.92;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  if (long.startsWith(short)) {
    if (short.length >= 3) return 0.9;
    if (short.length === 2 && long.length <= 4) return 0.85;
  }
  if (short.length >= 5) {
    const r = levenshteinRatio(a, b);
    if (r >= 0.75) return r * 0.95;
  }
  return 0;
}

interface NameVariant {
  tokens: string[];
  joined: string;
  /** Bu adla gelen en yüksek puan (örnek/eş anlamlılar için < 1) */
  cap: number;
}

function variant(text: string, cap: number): NameVariant | null {
  const tokens = tokensOf(text);
  if (!tokens.length) return null;
  return { tokens, joined: tokens.join(" "), cap };
}

function softCover(from: string[], to: string[]): number {
  let total = 0;
  let got = 0;
  for (const t of from) {
    const w = tokenWeight(t);
    total += w;
    let best = 0;
    for (const u of to) {
      const s = tokenSim(t, u);
      if (s > best) best = s;
      if (best === 1) break;
    }
    got += w * best;
  }
  return total ? got / total : 0;
}

function scoreVariants(q: NameVariant, c: NameVariant): number {
  if (q.joined === c.joined) return Math.min(1, c.cap);
  const containment = softCover(q.tokens, c.tokens);
  const coverage = softCover(c.tokens, q.tokens);
  const tokenScore = 0.7 * containment + 0.3 * coverage;
  const lev = levenshteinRatio(q.joined, c.joined);
  const charScore = lev >= 0.8 ? lev : 0;
  return Math.min(c.cap, Math.max(tokenScore, charScore));
}

/**
 * Sık kullanılan eş anlamlılar ve alt kalemler (katalog adında geçmeyen yazımlar).
 * Katalog "mevcut tablodaki ~100 kalemden" türetildiği için tablodaki bazı satırlar
 * (pirinç, bulgur, makarna…) tek bir katalog kalemine düşer.
 */
export const CATALOG_ALIASES: Record<string, string[]> = {
  "icme-suyu": ["su", "içme suyu", "pet su", "şişe su", "damacana su"],
  "hijyen-suyu": ["kullanma suyu", "temizlik suyu", "depolanan su"],
  "su-bidonu": ["bidon", "kova", "boş bidon", "su kabı"],
  "su-aritma-tableti": ["arıtma tableti", "klor tableti", "su tableti"],
  "su-filtresi": ["su filtresi", "filtre", "lifestraw"],
  "kokusuz-camasir-suyu": ["çamaşır suyu"],
  "hazir-yemek-konservesi": ["hazır yemek", "konserve yemek", "etli fasulye", "türlü", "sarma", "dolma", "hazır yemek konserve"],
  "protein-konservesi": ["ton balığı", "sardalya", "kavurma", "et konservesi", "konserve et", "uskumru"],
  "baklagil-konservesi": ["nohut konservesi", "barbunya konservesi", "fasulye konservesi", "haşlanmış nohut"],
  "kuru-gida": ["pirinç", "bulgur", "makarna", "şehriye", "kuskus", "erişte"],
  "kuru-baklagil": ["mercimek", "kuru fasulye", "kuru nohut", "nohut", "kırmızı mercimek", "yeşil mercimek"],
  "pismesiz-karbonhidrat": ["galeta", "kraker", "gevrek ekmek", "bisküvi", "grissini", "peksimet"],
  "enerji-yogun": ["fıstık ezmesi", "helva", "kuruyemiş", "çikolata", "enerji bar", "protein bar", "tahin helvası"],
  "kahvaltilik-sut": ["uht süt", "süt", "uzun ömürlü süt", "yulaf", "yulaf ezmesi", "tahin", "pekmez", "zeytin", "tahin pekmez", "kahvaltılık"],
  "kuru-meyve": ["kuru kayısı", "kuru incir", "kuru üzüm", "hurma", "kuru erik"],
  "sivi-yag": ["zeytinyağı", "ayçiçek yağı", "yağ", "sıvıyağ"],
  "seker-bal": ["şeker", "bal", "kesme şeker", "toz şeker"],
  tuz: ["sofra tuzu", "kaya tuzu"],
  "bebek-mamasi": ["mama", "bebek sütü", "devam sütü", "formül mama", "toz mama"],
  "ek-gida-kavanoz": ["kavanoz mama", "püre", "meyve püresi", "kaşık maması", "ek gıda"],
  "bebek-bezi": ["bez", "külot bez", "bebek bezi"],
  "bebek-islak-mendil": ["bebek mendili", "bebek ıslak mendil"],
  "bebek-uyku-tulumu-25": ["uyku tulumu 2,5 tog", "2,5 tog tulum"],
  "bebek-uyku-tulumu-35": ["uyku tulumu 3,5 tog", "3,5 tog tulum"],
  "oda-termometresi": ["termometre", "oda termometresi"],
  "pisik-kremi": ["pişik kremi", "bebek kremi"],
  "biberon-seti": ["biberon", "emzik", "yedek biberon"],
  "tuvalet-kagidi": ["tuvalet kağıdı", "wc kağıdı"],
  "islak-mendil": ["ıslak mendil", "ıslak havlu"],
  "kedi-kumu": ["kedi kumu", "topaklaşan kum", "acil tuvalet kumu"],
  "cop-poseti": ["çöp poşeti", "çöp torbası", "kalın çöp poşeti"],
  "el-dezenfektani": ["dezenfektan", "kolonya", "el antiseptiği", "el dezenfektanı"],
  "hijyenik-ped": ["ped", "hijyenik ped"],
  sabun: ["kalıp sabun", "sıvı sabun"],
  "dis-fircasi-macun": ["diş fırçası", "diş macunu"],
  "tek-kullanimlik-eldiven": ["nitril eldiven", "lateks eldiven", "tek kullanımlık eldiven"],
  "kagit-tabak-bardak": ["kağıt tabak", "karton bardak", "plastik çatal", "tek kullanımlık tabak"],
  "ilk-yardim-cantasi": ["ilk yardım seti", "ilkyardım çantası", "ilk yardım kiti"],
  "duzenli-ilac-yedegi": ["düzenli ilaç", "ilaç yedeği"],
  "ates-dusurucu": ["ağrı kesici", "ateş düşürücü", "ateş şurubu"],
  "ates-olcer": ["ateş ölçer", "ateş termometresi", "dijital termometre"],
  "ffp2-maske": ["maske", "toz maskesi", "n95 maske", "ffp2"],
  "kamp-ocagi": ["kamp ocağı", "portatif ocak", "piknik ocağı", "kartuşlu ocak"],
  "kamp-ocagi-kartus": ["gaz kartuşu", "kartuş", "kamp tüpü", "piknik tüpü", "bütan kartuş", "ocak kartuşu"],
  cakmak: ["çakmak", "uzun çakmak"],
  kibrit: ["kibrit", "rüzgar kibriti"],
  "konserve-acacagi": ["konserve açacağı", "açacak"],
  "co-dedektoru": ["co alarmı", "karbonmonoksit dedektörü", "co dedektörü", "karbonmonoksit alarmı"],
  "battaniye-uyku-tulumu": ["battaniye", "uyku tulumu", "polar battaniye", "yorgan"],
  "termal-iclik": ["içlik", "termal içlik"],
  "yun-corap-bere": ["yün çorap", "bere", "yün bere"],
  "termal-battaniye": ["acil durum battaniyesi", "alüminyum battaniye", "folyo battaniye", "termal battaniye"],
  powerbank: ["power bank", "taşınabilir şarj", "harici batarya", "taşınabilir batarya"],
  "arac-sarj-cihazi": ["araç şarjı", "araç şarj aleti", "çakmaklık şarj"],
  "gunes-paneli": ["güneş paneli", "solar panel"],
  "guc-istasyonu": ["güç istasyonu", "power station"],
  "kafa-lambasi": ["kafa feneri", "kafa lambası"],
  "alan-lambasi": ["fener", "el feneri", "kamp lambası", "led lamba", "şarjlı lamba"],
  "pil-aa": ["kalem pil", "aa pil", "pil aa"],
  "pil-aaa": ["ince pil", "aaa pil", "pil aaa"],
  "sarj-kablosu": ["şarj kablosu", "usb kablo"],
  radyo: ["radyo", "el radyosu", "dinamolu radyo", "pilli radyo"],
  duduk: ["düdük", "acil durum düdüğü"],
  "telefon-listesi": ["telefon listesi", "önemli numaralar", "telefon numaraları"],
  "nakit-para": ["nakit", "bozuk para", "nakit para"],
  "belge-kopyalari": ["evrak fotokopisi", "kimlik fotokopisi", "belge fotokopisi", "önemli belgeler"],
  "su-gecirmez-poset": ["kilitli poşet", "zip kilitli poşet", "su geçirmez dosya"],
  "dijital-yedek": ["usb bellek", "dijital yedek", "flash bellek"],
  "yangin-sondurucu": ["yangın tüpü", "yangın söndürme cihazı", "yangın söndürücü"],
  "yangin-battaniyesi": ["yangın battaniyesi"],
  "duman-dedektoru": ["duman dedektörü", "duman alarmı"],
  "is-eldiveni": ["iş eldiveni", "kalın eldiven"],
  "cok-amacli-caki": ["çakı", "isviçre çakısı", "multitool", "çok amaçlı alet"],
  "koli-bandi-naylon": ["koli bandı", "naylon örtü", "branda"],
  "acil-canta": ["deprem çantası", "afet çantası", "acil durum çantası", "acil çanta"],
  "gorev-bulusma-plani": ["buluşma noktası", "aile buluşma noktası", "iletişim planı"],
  "gorev-ana-vanalar": ["ana vanalar", "vanaların yeri", "vana"],
  "gorev-esya-sabitleme": ["eşya sabitleme", "dolap sabitleme"],
  "gorev-ilac-yedek-plani": ["ilaç yedek planı"],
};

/** "Eşleşti" eşiği (aynı kategoride) */
export const MATCH_THRESHOLD = 0.72;
/** Farklı kategorideki kaleme eşleşme eşiği */
export const CROSS_CATEGORY_THRESHOLD = 0.8;

export interface MatchableItem {
  slug: string;
  name: string;
  category: string;
}

export interface MatchCandidate<T extends MatchableItem = MatchableItem> {
  item: T;
  slug: string;
  name: string;
  category: string;
  score: number;
  sameCategory: boolean;
}

export interface MatchResult<T extends MatchableItem = MatchableItem> {
  /** Eşleşen kalem (puan eşiği geçtiyse) */
  match: MatchCandidate<T> | null;
  /** Eşik altında da olsa en iyi aday */
  best: MatchCandidate<T> | null;
  /** En iyi 3 aday (önizleme için) */
  candidates: MatchCandidate<T>[];
}

export interface CatalogMatcher<T extends MatchableItem> {
  match(name: string, category?: string | null): MatchResult<T>;
  /** Tek bir kaleme göre puan (0..1) */
  score(name: string, item: T): number;
}

interface IndexedItem<T> {
  item: T;
  category: string | null;
  variants: NameVariant[];
}

function itemVariants(item: MatchableItem, aliases: string[]): NameVariant[] {
  const out: NameVariant[] = [];
  const push = (text: string, cap: number) => {
    const v = variant(text, cap);
    if (v && !out.some((o) => o.joined === v.joined && o.cap >= cap)) out.push(v);
  };
  const name = item.name;
  push(name, 1);
  const core = name.replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").trim();
  if (core && core !== name) push(core, 1);
  // "Acil tuvalet: topaklaşan kedi kumu" → "topaklaşan kedi kumu"
  const colon = core.indexOf(":");
  if (colon > 0) push(core.slice(colon + 1), 1);
  // "Şeker / bal", "Kalın battaniye ya da uyku tulumu"
  const parts = core.split(/\s*\/\s*|\s+ya da\s+|\s+veya\s+/i);
  if (parts.length > 1) for (const p of parts) push(p, 0.95);
  // Parantez içindeki örnekler: "(pirinç, bulgur, makarna)"
  for (const m of name.matchAll(/\(([^)]*)\)/g)) {
    for (const ex of m[1].split(/\s*[,;/]\s*/)) push(ex, 0.9);
  }
  for (const a of aliases) push(a, 0.95);
  return out;
}

/**
 * Katalog için eşleştirici kurar. Önce aynı kategoride arar ("Su" satırı → Su kalemleri);
 * orada eşik geçilmezse ya da başka kategoride belirgin biçimde daha iyi bir kalem varsa,
 * daha yüksek eşikle tüm katalogda arar.
 */
export function createMatcher<T extends MatchableItem>(
  items: T[],
  opts: { aliases?: Record<string, string[]>; threshold?: number; crossThreshold?: number } = {},
): CatalogMatcher<T> {
  const aliases = opts.aliases ?? CATALOG_ALIASES;
  const threshold = opts.threshold ?? MATCH_THRESHOLD;
  const crossThreshold = opts.crossThreshold ?? CROSS_CATEGORY_THRESHOLD;
  const indexed: IndexedItem<T>[] = items.map((item) => ({
    item,
    category: categoryKey(item.category),
    variants: itemVariants(item, aliases[item.slug] ?? []),
  }));

  const queryVariants = (name: string): NameVariant[] => {
    const out: NameVariant[] = [];
    const full = variant(name, 1);
    if (full) out.push(full);
    const core = name.replace(/[([{][^)\]}]*[)\]}]/g, " ").replace(/\s+/g, " ").trim();
    if (core && core !== name) {
      const v = variant(core, 1);
      if (v && !out.some((o) => o.joined === v.joined)) out.push(v);
    }
    return out;
  };

  const scoreIndexed = (qs: NameVariant[], ix: IndexedItem<T>): number => {
    let best = 0;
    for (const q of qs) {
      for (const v of ix.variants) {
        const s = scoreVariants(q, v);
        if (s > best) best = s;
        if (best >= 1) return 1;
      }
    }
    return best;
  };

  return {
    score(name, item) {
      const ix = indexed.find((i) => i.item === item);
      if (!ix) return 0;
      return scoreIndexed(queryVariants(name), ix);
    },
    match(name, category) {
      const qs = queryVariants(name);
      if (!qs.length) return { match: null, best: null, candidates: [] };
      const cat = categoryKey(category ?? null);
      const scored: MatchCandidate<T>[] = indexed.map((ix) => ({
        item: ix.item,
        slug: ix.item.slug,
        name: ix.item.name,
        category: ix.item.category,
        score: Math.round(scoreIndexed(qs, ix) * 1000) / 1000,
        sameCategory: cat !== null && ix.category === cat,
      }));
      // Eşit puanda: aynı kategori, sonra hane kalemi önce gelsin (sıralama kararlı)
      scored.sort((a, b) => b.score - a.score || Number(b.sameCategory) - Number(a.sameCategory));
      const best = scored[0] ?? null;
      const inCat = scored.find((s) => s.sameCategory) ?? null;
      let match: MatchCandidate<T> | null = null;
      if (inCat && inCat.score >= threshold) {
        match = inCat;
        if (best && best !== inCat && best.score >= crossThreshold && best.score - inCat.score >= 0.1) match = best;
      } else if (best && best.score >= (best.sameCategory || cat === null ? threshold : crossThreshold)) {
        match = best;
      }
      return { match, best, candidates: scored.slice(0, 3).filter((c) => c.score > 0) };
    },
  };
}

const SURE_THRESHOLD = 0.9;

/**
 * Yapay zekânın "katalogda yok" dediği ürün için emniyet: aynı kategoride adı neredeyse birebir uyan kalem varsa o.
 * "Kedi kumu" ↔ "Acil tuvalet: topaklaşan kedi kumu" gibi kalemlerde aynı ürüne ikinci bir kalem açılmasın diye.
 */
export function sureMatcher<T extends { name: string; category: string; slug?: string }>(catalog: readonly T[]): (name: string | null, category: string) => T | null {
  const matcher = createMatcher(catalog.map((c) => ({ slug: c.slug ?? "", name: c.name, category: c.category, ref: c })));
  return (name, category) => {
    const m = name ? matcher.match(name, category).match : null;
    return m && m.sameCategory && m.score >= SURE_THRESHOLD ? m.item.ref : null;
  };
}

/** Tek seferlik eşleşme (çok satır için `createMatcher` kullanın). */
export function matchCatalog<T extends MatchableItem>(name: string, category: string | null, catalog: T[]): MatchResult<T> {
  return createMatcher(catalog).match(name, category);
}

/* ------------------------------------------------------------------ */
/* Kategori                                                            */
/* ------------------------------------------------------------------ */

export const IMPORT_CATEGORIES = [
  "Su",
  "Gıda",
  "Bebek",
  "Hijyen",
  "Sağlık",
  "Pişirme",
  "Isınma",
  "Enerji",
  "İletişim",
  "Para & belge",
  "Güvenlik",
  "Yapılacak",
] as const;

const CATEGORY_ALIASES: Record<string, string> = (() => {
  const map: Record<string, string> = {};
  for (const c of IMPORT_CATEGORIES) map[normalizeForMatch(c)] = c;
  Object.assign(map, {
    icecek: "Su",
    "su ve icecek": "Su",
    yiyecek: "Gıda",
    erzak: "Gıda",
    yemek: "Gıda",
    "gida ve su": "Gıda",
    "bebek bakimi": "Bebek",
    "bebek ve cocuk": "Bebek",
    temizlik: "Hijyen",
    "hijyen ve temizlik": "Hijyen",
    "temizlik ve hijyen": "Hijyen",
    "ilk yardim": "Sağlık",
    ilac: "Sağlık",
    "saglik ve ilk yardim": "Sağlık",
    mutfak: "Pişirme",
    "pisirme ve mutfak": "Pişirme",
    isitma: "Isınma",
    aydinlatma: "Enerji",
    "enerji ve aydinlatma": "Enerji",
    elektrik: "Enerji",
    haberlesme: "İletişim",
    "para belge": "Para & belge",
    "para ve belgeler": "Para & belge",
    belge: "Para & belge",
    belgeler: "Para & belge",
    para: "Para & belge",
    evrak: "Para & belge",
    emniyet: "Güvenlik",
    yapilacaklar: "Yapılacak",
    gorev: "Yapılacak",
    gorevler: "Yapılacak",
    todo: "Yapılacak",
  });
  return map;
})();

/** Kategori karşılaştırma anahtarı: kanonik kategori ya da sadeleştirilmiş metin. */
export function categoryKey(raw: string | null | undefined): string | null {
  if (!raw) return null;
  return canonicalCategory(raw) ?? (normalizeForMatch(raw) || null);
}

/** Tablodaki kategori metnini uygulamanın kategorisine çevirir ("GIDA" → "Gıda"); tanınmazsa null. */
export function canonicalCategory(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const n = normalizeForMatch(String(raw));
  if (!n) return null;
  return CATEGORY_ALIASES[n] ?? null;
}

/* ------------------------------------------------------------------ */
/* Öncelik                                                             */
/* ------------------------------------------------------------------ */

/** "Kritik" → kritik, "Önemli" → onemli, "İyi olur" → iyi, "Doktora sor" → doktora (büyük/küçük harf ve aksan duyarsız). */
export function parsePriority(raw: SheetPrimitive | undefined): Priority | null {
  const text = cellText(raw ?? null);
  if (!text) return null;
  const s = normalizeForMatch(text);
  if (!s) return null;
  if (/doktor|hekim|eczaci/.test(s)) return "doktora";
  if (/^(kritik|cok onemli|hayati|acil|yuksek)\b/.test(s)) return "kritik";
  if (/^(onemli|orta)\b/.test(s)) return "onemli";
  if (/^(iyi|dusuk|opsiyonel|istege bagli|olsa iyi)/.test(s)) return "iyi";
  return null;
}

/* ------------------------------------------------------------------ */
/* Kontrol sıklığı                                                     */
/* ------------------------------------------------------------------ */

const NUMBER_WORDS: Record<string, number> = { yarim: 0.5, bir: 1, iki: 2, uc: 3, dort: 4, bes: 5, alti: 6, yedi: 7, sekiz: 8, dokuz: 9, on: 10, oniki: 12 };
const PERIOD_DAYS: Record<string, number> = { gun: 1, hafta: 7, ay: 30, yil: 365, sene: 365, mevsim: 90 };

/**
 * "Kontrol" sütunu: "Ayda bir" → 30, "3 ayda bir" → 90, "6 ayda bir" → 180, "Yılda bir" → 365,
 * "N günde bir" → N, "Haftada bir" → 7; "SKT'ye göre", "Tek sefer", boş → null.
 * `recognized: false` ise metin anlaşılamadı (çağıran uyarı verir).
 */
export function classifyCheckInterval(raw: SheetPrimitive | undefined): { days: number | null; recognized: boolean } {
  if (typeof raw === "number") {
    return raw > 0 && Number.isFinite(raw) ? { days: Math.round(raw), recognized: true } : { days: null, recognized: true };
  }
  const text = cellText(raw ?? null);
  if (!text) return { days: null, recognized: true };
  const s = normalizeForMatch(text);
  if (!s) return { days: null, recognized: true };
  if (/^\d+$/.test(s)) return { days: Number(s) > 0 ? Number(s) : null, recognized: true };
  const cleaned = s.replace(/\bher\b/g, " ").replace(/\s+/g, " ").trim();
  const m = cleaned.match(
    /^(\d+|yarim|bir|iki|uc|dort|bes|alti|yedi|sekiz|dokuz|on|oniki)?\s*(gun|hafta|ay|yil|sene|mevsim)(?:de|da|te|ta|lik|luk|lerde|larda)?(?:\s+(?:bir|1))?(?:\s+(?:kez|kere|defa))?(?:\s+kontrol(?: edilir| et)?)?$/,
  );
  if (m) {
    const n = m[1] ? (/^\d+$/.test(m[1]) ? Number(m[1]) : NUMBER_WORDS[m[1]]) : 1;
    const days = Math.round(n * PERIOD_DAYS[m[2]]);
    return days > 0 ? { days, recognized: true } : { days: null, recognized: false };
  }
  // "gunluk", "haftalik", "aylik", "yillik"
  const m2 = cleaned.match(/^(\d+)?\s*(gun|hafta|ay|yil)(?:luk|lik)$/);
  if (m2) return { days: (m2[1] ? Number(m2[1]) : 1) * PERIOD_DAYS[m2[2]], recognized: true };
  // Tarih takibi ya da tek seferlik: kontrol görevi yok
  if (/\b(?:(?:skt|stt|tett)\w*|son kullanma|tarih\w*|tek sefer\w*|bir (?:kez|kere|defa)|gerek yok|yok|hayir|yalnizca bir)\b/.test(s)) {
    return { days: null, recognized: true };
  }
  return { days: null, recognized: false };
}

/** Kontrol sıklığını gün sayısına çevirir; tanınmazsa ya da "yok" ise null. */
export function parseCheckInterval(raw: SheetPrimitive | undefined): number | null {
  return classifyCheckInterval(raw).days;
}

/** Gün sayısını tablodaki metne çevirir: 180 → "6 ayda bir" (dışa aktarma). */
export function formatCheckInterval(days: number | null | undefined): string {
  if (days == null || days <= 0) return "";
  if (days === 1) return "Günde bir";
  if (days === 7) return "Haftada bir";
  if (days === 30) return "Ayda bir";
  if (days === 365) return "Yılda bir";
  if (days % 365 === 0) return `${days / 365} yılda bir`;
  if (days % 30 === 0 && days < 365) return `${days / 30} ayda bir`;
  if (days % 7 === 0 && days < 30) return `${days / 7} haftada bir`;
  return `${days} günde bir`;
}

/* ------------------------------------------------------------------ */
/* Saklama ipucu                                                       */
/* ------------------------------------------------------------------ */

const SEASON_LABELS: Record<string, "summer" | "winter"> = {
  yaz: "summer",
  yazin: "summer",
  yazlik: "summer",
  kis: "winter",
  kisin: "winter",
  kislik: "winter",
};

/**
 * "Yaz: balkon · Kış: merdiven altı" → { summer: "balkon", winter: "merdiven altı" };
 * mevsim etiketi yoksa { text }.
 */
export function parseStorageHint(raw: SheetPrimitive | undefined): StorageHint | null {
  const text = cellText(raw ?? null);
  if (!text) return null;
  const rawParts = text
    .split(/\s*(?:·|•|\||;|\n|\s\/\s|\s[-–]\s)\s*/)
    .map((p) => p.trim())
    .filter(Boolean);
  // Virgül yalnızca mevsim etiketinden önce ayırır: "yazın balkon, kışın merdiven altı"
  const parts: string[] = [];
  for (const rp of rawParts) {
    const pieces = rp.split(/\s*,\s*/).filter(Boolean);
    let current = pieces[0] ?? rp;
    for (const piece of pieces.slice(1)) {
      const first = normalizeForMatch(piece.split(/[\s:：]/)[0] ?? "");
      if (SEASON_LABELS[first]) {
        parts.push(current);
        current = piece;
      } else {
        current += `, ${piece}`;
      }
    }
    parts.push(current);
  }
  const hint: StorageHint = {};
  const plain: string[] = [];
  for (const part of parts) {
    let label: string | null = null;
    let value = "";
    const colon = part.search(/[:：]/);
    if (colon > 0) {
      label = normalizeForMatch(part.slice(0, colon));
      value = part.slice(colon + 1).trim();
    } else {
      const sp = part.indexOf(" ");
      if (sp > 0) {
        label = normalizeForMatch(part.slice(0, sp));
        value = part.slice(sp + 1).trim();
      }
    }
    const season = label ? SEASON_LABELS[label] : undefined;
    if (season && value) {
      hint[season] = hint[season] ? `${hint[season]} · ${value}` : value;
    } else {
      plain.push(part);
    }
  }
  if (hint.summer || hint.winter) {
    if (plain.length) hint.text = plain.join(" · ");
    return hint;
  }
  return { text };
}

/** Saklama ipucunu tablodaki metne çevirir: "Yaz: balkon · Kış: merdiven altı" */
export function formatStorageHint(hint: StorageHint | null | undefined): string {
  if (!hint) return "";
  const parts: string[] = [];
  if (hint.text) parts.push(hint.text);
  if (hint.summer) parts.push(`Yaz: ${hint.summer}`);
  if (hint.winter) parts.push(`Kış: ${hint.winter}`);
  return parts.join(" · ");
}

export function sameStorageHint(a: StorageHint | null | undefined, b: StorageHint | null | undefined): boolean {
  return formatStorageHint(a) === formatStorageHint(b);
}

/* ------------------------------------------------------------------ */
/* "Tamam" kutusu                                                      */
/* ------------------------------------------------------------------ */

const DONE_VALUES = new Set(["true", "dogru", "evet", "e", "yes", "y", "1", "x", "tamam", "ok", "var", "alindi", "mevcut", "✓", "✔", "☑", "✅", "+", "☒"]);

/** TRUE, ✓, ✔, x, evet, 1, Tamam … → true */
export function parseDone(raw: SheetPrimitive | undefined): boolean {
  if (raw === true) return true;
  if (raw == null || raw === false) return false;
  if (typeof raw === "number") return raw === 1;
  if (raw instanceof Date) return false;
  const s = normalizeTr(String(raw).replace(/[\uFE0E\uFE0F]/g, "")).trim();
  return DONE_VALUES.has(s);
}

/* ------------------------------------------------------------------ */
/* Tarih hücreleri (SKT, teslim, sipariş tarihi)                       */
/* ------------------------------------------------------------------ */

export interface ParsedDate {
  iso: string;
  precision: DatePrecision;
}

const EMPTY_DATE_TEXTS = new Set(["", "-", "yok", "tarih yok", "skt yok", "belirsiz", "bilinmiyor", "n a", "na", "x"]);

/** Excel seri günü → ISO tarih (1900 sistemi; 25569 = 1970-01-01). */
export function excelSerialToIso(serial: number): string | null {
  if (!Number.isFinite(serial)) return null;
  const ms = Math.round((Math.floor(serial) - 25569) * 86_400_000);
  const d = new Date(ms);
  if (isNaN(d.getTime())) return null;
  return isoDate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

/** Sayı biçiminden tarih hassasiyeti: "mm/yyyy" → month, "yyyy" → year, gün içeriyorsa day. */
export function precisionFromNumFmt(numFmt: string | null | undefined): DatePrecision {
  if (!numFmt) return "day";
  const f = numFmt.replace(/"[^"]*"/g, "").replace(/\[[^\]]*\]/g, "").toLowerCase();
  if (/d/.test(f)) return "day";
  if (/m/.test(f)) return "month";
  if (/y/.test(f)) return "year";
  return "day";
}

function fromYmd(y: number, m: number, d: number, precision: DatePrecision): ParsedDate | null {
  if (y < 1900 || y > 2200) return null;
  if (precision === "year") return { iso: isoDate(y, 12, 31), precision };
  if (precision === "month") return { iso: endOfMonthIso(y, m), precision };
  const iso = isoDate(y, m, d);
  return isValidIso(iso) ? { iso, precision } : null;
}

/**
 * Tarih hücresini çözümler: exceljs `Date` (UTC), Excel seri sayısı, yıl sayısı (2027) ya da metin
 * ("08/2027", "15.08.2027", "Ağu 2027" … `parseDateInput`). Ay/yıl biçimli tarih hücrelerinde
 * hassasiyet sayı biçiminden okunur ve ayın/yılın son günü saklanır.
 */
export function parseDateCellDetailed(
  raw: SheetPrimitive | undefined,
  numFmt?: string | null,
): { date: ParsedDate | null; status: "empty" | "ok" | "invalid" } {
  if (raw == null || raw === "" || typeof raw === "boolean") return { date: null, status: "empty" };
  if (raw instanceof Date) {
    if (isNaN(raw.getTime())) return { date: null, status: "invalid" };
    const precision = precisionFromNumFmt(numFmt);
    const date = fromYmd(raw.getUTCFullYear(), raw.getUTCMonth() + 1, raw.getUTCDate(), precision);
    return date ? { date, status: "ok" } : { date: null, status: "invalid" };
  }
  if (typeof raw === "number") {
    if (Number.isInteger(raw) && raw >= 1900 && raw <= 2200) {
      return { date: { iso: isoDate(raw, 12, 31), precision: "year" }, status: "ok" };
    }
    if (raw > 20000 && raw < 80000) {
      const iso = excelSerialToIso(raw);
      if (iso) {
        const { y, m, d } = { y: +iso.slice(0, 4), m: +iso.slice(5, 7), d: +iso.slice(8, 10) };
        const date = fromYmd(y, m, d, precisionFromNumFmt(numFmt));
        if (date) return { date, status: "ok" };
      }
    }
    return { date: null, status: "invalid" };
  }
  const text = String(raw).replace(/\u00a0/g, " ").trim();
  if (EMPTY_DATE_TEXTS.has(normalizeForMatch(text)) || /^[-—–?.]+$/.test(text)) return { date: null, status: "empty" };
  // "31.08.2027 00:00:00", "2027-08-31T00:00:00Z"
  const withoutTime = text.replace(/[ T]\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?$/, "").trim();
  const parsed = parseDateInput(withoutTime) ?? parseDateInput(text);
  if (parsed) return { date: parsed, status: "ok" };
  // "SKT: 08/2027", "08/2027 (TETT)"
  const inner = withoutTime.match(/(\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|\d{1,2}[./-]\d{4}|\d{4}-\d{1,2}(?:-\d{1,2})?)/);
  if (inner) {
    const p = parseDateInput(inner[1]);
    if (p) return { date: p, status: "ok" };
  }
  return { date: null, status: "invalid" };
}

export function parseDateCell(raw: SheetPrimitive | undefined, numFmt?: string | null): ParsedDate | null {
  return parseDateCellDetailed(raw, numFmt).date;
}

/* ------------------------------------------------------------------ */
/* Gıda mı? Tarih türü                                                 */
/* ------------------------------------------------------------------ */

const BABY_FOOD_RE = /\b(mama|mamasi|pure|puresi|kavanoz|biskuvi|sut|sutu|gida|yogurt|meyve|tahil|cubuk|corba|ek gida)\b/;

/** Gıda kalemi mi: kategori Gıda, katalogda TETT/STT varsayılanı ya da Bebek kategorisinde mama/püre vb. */
export function isFoodItem(item: { category: string | null; name: string; dateTypeDefault?: string | null }): boolean {
  if (item.dateTypeDefault === "TETT" || item.dateTypeDefault === "STT") return true;
  const cat = canonicalCategory(item.category) ?? item.category;
  if (cat === "Gıda") return true;
  if (cat === "Bebek" && BABY_FOOD_RE.test(normalizeForMatch(item.name))) return true;
  return false;
}

export interface DateTypeOptions {
  foodDateType?: "TETT" | "STT";
  otherDateType?: "SKT";
}

/**
 * Lot tarih türü: gıda → TETT (toplu olarak STT seçilebilir), diğer → SKT.
 * Tarihi olmayan ve katalogda tarih takibi olmayan gıda dışı kalemlerde "none".
 */
export function lotDateType(
  item: { category: string | null; name: string; dateTypeDefault?: string | null },
  hasDate: boolean,
  opts: DateTypeOptions = {},
): DateType {
  if (isFoodItem(item)) return opts.foodDateType ?? (item.dateTypeDefault === "STT" ? "STT" : "TETT");
  if (hasDate || item.dateTypeDefault === "SKT") return opts.otherDateType ?? "SKT";
  return "none";
}

/* ------------------------------------------------------------------ */
/* Mağaza / site                                                       */
/* ------------------------------------------------------------------ */

export const APP_STORES = ["Migros", "Hepsiburada", "Eczane", "Bauhaus", "Su bayii", "Bebek mağazası", "Diğer"] as const;

const STORE_PATTERNS: [RegExp, (typeof APP_STORES)[number]][] = [
  [/\bmigros\w*/, "Migros"],
  [/\bhepsi ?burada\b|^hb$/, "Hepsiburada"],
  [/\becza(ne|hane)\w*/, "Eczane"],
  [/\bbauhaus\b/, "Bauhaus"],
  [/\bsu ?bayi(i|si)?\b|\bsucu\b/, "Su bayii"],
  [/\bbebek (magaza|magazasi|dukkani)\b|\bbebekci\b/, "Bebek mağazası"],
  [/^(diger|baska|diger magaza)$/, "Diğer"],
];

/** Mağaza adını uygulamanın mağazalarına çevirir ("migros sanal market" → "Migros"); tanınmayan ad olduğu gibi kalır. */
export function normalizeStore(raw: SheetPrimitive | undefined): string | null {
  const text = cellText(raw ?? null);
  if (!text) return null;
  const s = normalizeForMatch(text.replace(/\.(com|net)(\.tr)?\b/gi, " "));
  for (const [re, store] of STORE_PATTERNS) if (re.test(s)) return store;
  return text;
}

/* ------------------------------------------------------------------ */
/* Siparişler                                                          */
/* ------------------------------------------------------------------ */

/** Verildi/Kargoda/Teslim alındı/Geldi/İptal → placed/shipped/delivered/cancelled */
export function mapOrderStatus(raw: SheetPrimitive | undefined): OrderStatus | null {
  const text = cellText(raw ?? null);
  if (!text) return null;
  const s = normalizeForMatch(text);
  if (/iptal|iade|vazgec/.test(s)) return "cancelled";
  if (/teslim (alindi|edildi)|^geldi|^alindi|tamamlandi|^teslim$|ulasti/.test(s)) return "delivered";
  if (/kargo|yolda|gonderildi|dagitim|sevk/.test(s)) return "shipped";
  if (/verildi|siparis|hazirlan|onay|bekl|odendi|^yeni/.test(s)) return "placed";
  return null;
}

/** Tutar: sayı ya da "1.249,90 TL", "₺189,90", "189.90" → 2 haneli sayı; okunamazsa null. */
export function parseMoney(raw: SheetPrimitive | undefined): number | null {
  if (raw == null || typeof raw === "boolean" || raw instanceof Date) return null;
  if (typeof raw === "number") return Number.isFinite(raw) ? Math.round(raw * 100) / 100 : null;
  const s = String(raw)
    .replace(/[₺$€]/g, "")
    .replace(/\b(tl|try|lira)\b/gi, "")
    .replace(/[\s\u00a0]/g, "")
    .trim();
  if (!s) return null;
  // "1249.90" ve "1,249.90" İngilizce; "1.249,90" ve "1249,90" Türkçe
  let n: number | null;
  if (/^-?\d+\.\d{1,2}$/.test(s)) n = Number(s);
  else if (/^-?\d{1,3}(,\d{3})+\.\d{1,2}$/.test(s)) n = Number(s.replace(/,/g, ""));
  else n = parseTrNumber(s);
  return n == null || !Number.isFinite(n) ? null : Math.round(n * 100) / 100;
}

/* ------------------------------------------------------------------ */
/* Katalog yardımcıları                                                */
/* ------------------------------------------------------------------ */

/** Katalog kaleminin paket bilgisi (kcal/paket dönüşümleri için). */
export function packOf(item: Pick<CatalogEntry, "packSize" | "packUnit" | "kcalPerPack">) {
  return { packSize: item.packSize ?? null, packUnit: item.packUnit ?? null, kcalPerPack: item.kcalPerPack ?? null };
}
