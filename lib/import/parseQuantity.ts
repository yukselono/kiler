/**
 * Serbest metin miktar çözümleyici: tablodaki "Miktar (14 gün)" hücreleri (SPEC §5.11).
 *
 *   "6 adet (≈114 L)" → 6 adet, alternatif 114 L
 *   "2,5 L" → 2,5 L      "20.000 mAh" → 20000 mAh      "~10 kg" → 10 kg (yaklaşık)
 *   "2 x 5 L" → 10 L (paket: 2 × 5 L), alternatif 2 adet      "3" → 3 (birimsiz)
 *
 * Türkçe yazım: ondalık virgül ("2,5"), binlik nokta ("20.000"). Hiçbir sayı okunamazsa
 * `null` döner; çağıran metni not olarak saklar.
 */
import { normalizeTr } from "@/lib/dates";

export interface QuantityReading {
  value: number;
  /** Kanonik birim ("L", "ml", "kg", "g", "adet", "rulo", "paket", "mAh", "Wh", …); null = birimsiz sayı */
  unit: string | null;
}

export interface ParsedQuantity extends QuantityReading {
  /** Metindeki diğer okumalar (parantez içi, "≈", "/" sonrası…) */
  alternatives: QuantityReading[];
  /** "~", "≈", "yaklaşık", aralık ("2-3") gibi belirsizlik işareti vardı */
  approx: boolean;
  /** "2 x 5 L" gibi çarpım: paket sayısı ve paket boyutu */
  pack?: { count: number; size: number; unit: string | null };
  raw: string;
}

export interface PickedQuantity {
  value: number;
  unit: string;
  /** Doğrudan okunmadı; dönüştürüldü ya da tipik paketten tahmin edildi */
  estimated: boolean;
  via: "exact" | "bare" | "convert" | "piece" | "pack" | "kcal";
}

/** Katalog kaleminin tipik paketi: kcal ve paket dönüşümleri için. */
export interface PackContext {
  packSize?: number | null;
  packUnit?: string | null;
  kcalPerPack?: number | null;
}

/* ------------------------------------------------------------------ */
/* Birimler                                                            */
/* ------------------------------------------------------------------ */

type UnitKind = "volume" | "mass" | "energy" | "kcal" | "piece" | "container" | "other";

interface UnitInfo {
  kind: UnitKind;
  /** Türünün temel birimine çarpan (hacim: ml, kütle: g, enerji: Wh) */
  factor?: number;
  /** Dönüşüm yaklaşık (mAh → Wh, 3,7 V varsayımı) */
  estimated?: boolean;
}

const UNIT_INFO: Record<string, UnitInfo> = {
  L: { kind: "volume", factor: 1000 },
  ml: { kind: "volume", factor: 1 },
  cl: { kind: "volume", factor: 10 },
  kg: { kind: "mass", factor: 1000 },
  g: { kind: "mass", factor: 1 },
  Wh: { kind: "energy", factor: 1 },
  kWh: { kind: "energy", factor: 1000 },
  // Powerbank etiketi: Wh = mAh × 3,7 V / 1000 (katalog notu)
  mAh: { kind: "energy", factor: 3.7 / 1000, estimated: true },
  kcal: { kind: "kcal", factor: 1 },
  adet: { kind: "piece" },
  şişe: { kind: "piece" },
  kavanoz: { kind: "piece" },
  poşet: { kind: "piece" },
  bidon: { kind: "piece" },
  damacana: { kind: "piece" },
  tüp: { kind: "piece" },
  kartuş: { kind: "piece" },
  tablet: { kind: "piece" },
  kalıp: { kind: "piece" },
  teneke: { kind: "piece" },
  konserve: { kind: "piece" },
  paket: { kind: "container" },
  kutu: { kind: "container" },
  koli: { kind: "container" },
  çuval: { kind: "container" },
  rulo: { kind: "other" },
  set: { kind: "other" },
  takım: { kind: "other" },
  çift: { kind: "other" },
  görev: { kind: "other" },
};

/** normalizeTr(alias) → kanonik birim */
const UNIT_ALIASES: Record<string, string> = {
  l: "L",
  lt: "L",
  ltr: "L",
  litre: "L",
  litr: "L",
  liter: "L",
  ml: "ml",
  mililitre: "ml",
  cc: "ml",
  cl: "cl",
  kg: "kg",
  kgs: "kg",
  kilo: "kg",
  kilogram: "kg",
  g: "g",
  gr: "g",
  grm: "g",
  gram: "g",
  mah: "mAh",
  wh: "Wh",
  kwh: "kWh",
  kcal: "kcal",
  kalori: "kcal",
  adet: "adet",
  ad: "adet",
  tane: "adet",
  tn: "adet",
  pcs: "adet",
  pc: "adet",
  parca: "adet",
  // "8'li", "6'lı": paketteki adet
  li: "adet",
  lu: "adet",
  lik: "adet",
  luk: "adet",
  sise: "şişe",
  kavanoz: "kavanoz",
  poset: "poşet",
  bidon: "bidon",
  damacana: "damacana",
  tup: "tüp",
  kartus: "kartuş",
  tablet: "tablet",
  kalip: "kalıp",
  teneke: "teneke",
  konserve: "konserve",
  kutu: "kutu",
  paket: "paket",
  pk: "paket",
  pkt: "paket",
  koli: "koli",
  cuval: "çuval",
  rulo: "rulo",
  set: "set",
  takim: "takım",
  cift: "çift",
  gorev: "görev",
};

/** Sayıdan sonra gelince miktar sayılmayan sözcükler: "14 gün", "3 kişilik", "2 numara" */
const NON_QUANTITY_WORDS = new Set([
  "gun",
  "gunluk",
  "hafta",
  "haftalik",
  "ay",
  "aylik",
  "yil",
  "yillik",
  "sene",
  "saat",
  "dakika",
  "dk",
  "kisi",
  "kisilik",
  "kez",
  "kere",
  "defa",
  "numara",
  "no",
  "beden",
  "yas",
  "tog",
  "v",
  "volt",
  "w",
  "watt",
  "c",
  "derece",
]);

/** Sayı ile birim arasında atlanan sıfatlar: "2 büyük şişe" */
const SKIP_ADJECTIVES = new Set(["buyuk", "kucuk", "orta", "yedek", "ekstra", "tam", "kalin", "bos", "dolu", "ufak"]);

/** Yaklaşıklık sözcükleri */
const APPROX_WORDS = new Set(["yaklasik", "yakl", "ort", "ortalama", "civari", "kadar", "en", "az", "min", "max", "en az", "ca"]);

/** Birim metnini kanonik biçime çevirir ("lt" → "L", "Adet" → "adet"); tanınmazsa null. */
export function normalizeUnit(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().replace(/\.$/, "");
  if (!trimmed) return null;
  if (UNIT_INFO[trimmed]) return trimmed;
  const n = normalizeTr(trimmed);
  if (UNIT_ALIASES[n]) return UNIT_ALIASES[n];
  return null;
}

function unitInfo(unit: string | null): UnitInfo | null {
  if (!unit) return null;
  return UNIT_INFO[unit] ?? null;
}

function sameUnit(a: string | null, b: string | null): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  const na = normalizeUnit(a) ?? normalizeTr(a);
  const nb = normalizeUnit(b) ?? normalizeTr(b);
  return na === nb;
}

/** Birim "adet" benzeri tek parça mı (şişe, kavanoz, tanınmayan isimler…) */
function isPieceUnit(unit: string | null): boolean {
  if (!unit) return false;
  const info = unitInfo(unit);
  return info ? info.kind === "piece" : true; // tanınmayan isim: parça say
}

/** Standart boyutlu kaplar: "6 damacana" ≈ 114 L (tahmini) */
const KNOWN_PIECE_SIZES: Record<string, { size: number; unit: string }> = {
  damacana: { size: 19, unit: "L" },
};

function isContainerUnit(unit: string | null): boolean {
  return unitInfo(unit)?.kind === "container";
}

function isMeasureUnit(unit: string | null): boolean {
  const kind = unitInfo(unit)?.kind;
  return kind === "volume" || kind === "mass" || kind === "energy" || kind === "kcal";
}

/** Yeni kalem için birim tahmini: tanınan birim ya da "adet". */
export function guessUnit(parsed: ParsedQuantity | null): string {
  if (!parsed || !parsed.unit) return "adet";
  const info = unitInfo(parsed.unit);
  if (!info || info.kind === "piece") return "adet";
  return parsed.unit;
}

/* ------------------------------------------------------------------ */
/* Sayılar                                                             */
/* ------------------------------------------------------------------ */

/**
 * Türkçe sayı yazımı: "2,5" → 2.5, "20.000" → 20000, "1.234,5" → 1234.5.
 * Noktadan sonra tam 3 hane varsa binlik ayırıcı sayılır ("1.250" → 1250); aksi halde ondalık ("1.5").
 */
export function parseTrNumber(input: string): number | null {
  let s = input.trim();
  if (!/^[+-]?\d+(?:[.,]\d+)*$/.test(s)) return null;
  const hasComma = s.includes(",");
  const hasDot = s.includes(".");
  if (hasComma && hasDot) {
    if (s.lastIndexOf(",") > s.lastIndexOf(".")) s = s.replace(/\./g, "").replace(",", ".");
    else s = s.replace(/,/g, "");
  } else if (hasComma) {
    const parts = s.split(",");
    s = parts.length > 2 ? parts.join("") : s.replace(",", ".");
  } else if (hasDot) {
    const parts = s.split(".");
    const thousands = parts.length > 2 || (parts[1].length === 3 && !/^[+-]?0$/.test(parts[0]));
    if (thousands) s = parts.join("");
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** Türkçe biçimli miktar metni: (105, "L") → "105 L", (2.5, "L") → "2,5 L", (69300, "kcal") → "69.300 kcal" */
export function formatQuantityText(value: number, unit: string | null | undefined): string {
  const num = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 2, useGrouping: true }).format(value);
  return unit ? `${num} ${unit}` : num;
}

function roundSmart(n: number, unit: string): number {
  if (unit === "kcal" || unit === "ml" || unit === "g" || unit === "mAh") return Math.round(n);
  return Math.round(n * 100) / 100;
}

/* ------------------------------------------------------------------ */
/* Çözümleme                                                           */
/* ------------------------------------------------------------------ */

type Tok =
  | { t: "num"; v: number }
  | { t: "word"; raw: string; norm: string }
  | { t: "x" }
  | { t: "approx" }
  | { t: "dash" }
  | { t: "plus" }
  | { t: "sep" };

const TOKEN_RE = /(\d+(?:[.,]\d+)*)|([A-Za-zÇĞİÖŞÜçğıöşüÂÎÛâîû]+)|([×✕*])|([~≈±])|([-–—])|(\+)|(%)|([/,;|:=])/gu;

function tokenize(text: string): Tok[] {
  const out: Tok[] = [];
  // Yüzde bir miktar değildir: "%50", "50 %"
  let dropNextNum = false;
  for (const m of text.matchAll(TOKEN_RE)) {
    if (m[1] !== undefined) {
      const v = parseTrNumber(m[1]);
      if (v !== null) out.push(dropNextNum ? { t: "sep" } : { t: "num", v });
      dropNextNum = false;
      continue;
    }
    if (m[7] !== undefined) {
      if (out[out.length - 1]?.t === "num") out[out.length - 1] = { t: "sep" };
      else dropNextNum = true;
      continue;
    }
    dropNextNum = false;
    if (m[2] !== undefined) {
      const norm = normalizeTr(m[2]);
      if (norm === "x") out.push({ t: "x" });
      else out.push({ t: "word", raw: m[2], norm });
    } else if (m[3] !== undefined) out.push({ t: "x" });
    else if (m[4] !== undefined) out.push({ t: "approx" });
    else if (m[5] !== undefined) out.push({ t: "dash" });
    else if (m[6] !== undefined) out.push({ t: "plus" });
    else out.push({ t: "sep" });
  }
  return out;
}

interface UnitWord {
  unit: string | null;
  /** "-lik/-lık" eki: paket boyutu ("5 litrelik") */
  packSize: boolean;
  /** Miktar değil ("14 gün", "3 kişilik") */
  nonQuantity: boolean;
  /** "bin": × 1000 */
  thousand: boolean;
}

function readUnitWord(tok: Tok | undefined): UnitWord | null {
  if (!tok || tok.t !== "word") return null;
  const n = tok.norm;
  if (n === "bin") return { unit: null, packSize: false, nonQuantity: false, thousand: true };
  if (NON_QUANTITY_WORDS.has(n)) return { unit: null, packSize: false, nonQuantity: true, thousand: false };
  const direct = UNIT_ALIASES[n];
  if (direct) return { unit: direct, packSize: false, nonQuantity: false, thousand: false };
  const lik = n.match(/^(.+?)(lik|luk)$/);
  if (lik) {
    const base = lik[1];
    if (NON_QUANTITY_WORDS.has(base)) return { unit: null, packSize: false, nonQuantity: true, thousand: false };
    const unit = UNIT_ALIASES[base] ?? UNIT_ALIASES[base.replace(/e$/, "")];
    if (unit) return { unit, packSize: true, nonQuantity: false, thousand: false };
  }
  if (APPROX_WORDS.has(n)) return null;
  // Tanınmayan isim ("2 battaniye"): parça birimi olarak sakla
  if (n.length >= 3) return { unit: tok.raw.toLocaleLowerCase("tr-TR"), packSize: false, nonQuantity: false, thousand: false };
  return null;
}

interface Reading extends QuantityReading {
  packSize?: boolean;
  pack?: { count: number; size: number; unit: string | null };
  approx?: boolean;
}

function readSegment(text: string): { readings: Reading[] } {
  const toks = tokenize(text);
  const readings: Reading[] = [];
  let i = 0;

  const readNumberWithUnit = (start: number): { r: Reading | null; next: number; skip: boolean } => {
    let j = start;
    const first = toks[j] as { t: "num"; v: number };
    let value = first.v;
    let isApprox = false;
    j++;
    // Aralık: "2-3 adet" → üst sınır
    if (toks[j]?.t === "dash" && toks[j + 1]?.t === "num") {
      value = Math.max(value, (toks[j + 1] as { v: number }).v);
      isApprox = true;
      j += 2;
    }
    // "10+ adet": en az
    if (toks[j]?.t === "plus" && toks[j + 1]?.t !== "num") {
      isApprox = true;
      j++;
    }
    // "20 bin mAh"
    let uw = readUnitWord(toks[j]);
    if (uw?.thousand) {
      value *= 1000;
      j++;
      uw = readUnitWord(toks[j]);
    }
    // "2 büyük şişe": sıfatı atla
    if (toks[j]?.t === "word" && SKIP_ADJECTIVES.has((toks[j] as { norm: string }).norm) && normalizeUnit((toks[j] as { raw: string }).raw) === null) {
      const after = readUnitWord(toks[j + 1]);
      if (after && !after.nonQuantity && after.unit) {
        j++;
        uw = after;
      }
    }
    if (uw?.nonQuantity) return { r: null, next: j + 1, skip: true };
    if (uw && uw.unit) {
      j++;
      let unit = uw.unit;
      if (unit === "düzine") {
        value *= 12;
        unit = "adet";
      }
      return { r: { value, unit, packSize: uw.packSize, approx: isApprox }, next: j, skip: false };
    }
    return { r: { value, unit: null, approx: isApprox }, next: j, skip: false };
  };

  let approxNext = false;
  while (i < toks.length) {
    const tok = toks[i];
    if (tok.t === "approx") {
      approxNext = true;
      i++;
      continue;
    }
    if (tok.t === "word" && APPROX_WORDS.has(tok.norm)) {
      approxNext = true;
      i++;
      continue;
    }
    if (tok.t === "word" && tok.norm === "yarim") {
      // "yarım kg"
      const uw = readUnitWord(toks[i + 1]);
      if (uw?.unit) {
        readings.push({ value: 0.5, unit: uw.unit, approx: approxNext });
        approxNext = false;
        i += 2;
        continue;
      }
    }
    if (tok.t !== "num") {
      i++;
      continue;
    }
    const a = readNumberWithUnit(i);
    i = a.next;
    if (a.skip || !a.r) {
      approxNext = false;
      continue;
    }
    let reading = a.r;
    if (approxNext) reading.approx = true;
    approxNext = false;
    // Çarpım: "2 x 5 L", "3 paket × 16 rulo", "2 x 8'li"
    if (toks[i]?.t === "x" && toks[i + 1]?.t === "num") {
      const b = readNumberWithUnit(i + 1);
      if (b.r && !b.skip) {
        // "5 L x 6": ölçü önce, sayım sonra
        const swap = isMeasureUnit(reading.unit) && !isMeasureUnit(b.r.unit);
        const countR = swap ? b.r : reading;
        const sizeR = swap ? reading : b.r;
        const count = countR.value;
        const countUnit = countR.unit && (isPieceUnit(countR.unit) || isContainerUnit(countR.unit)) ? countR.unit : "adet";
        const size = sizeR.value;
        const sizeUnit = sizeR.unit;
        reading = {
          value: count * size,
          unit: sizeUnit,
          pack: { count, size, unit: sizeUnit },
          approx: reading.approx || b.r.approx,
        };
        readings.push(reading);
        readings.push({ value: count, unit: countUnit });
        i = b.next;
        continue;
      }
    }
    readings.push(reading);
  }

  // "6 adet 5 litrelik" / "5 litrelik 6 şişe": sayım × paket boyutu
  for (let k = 0; k + 1 < readings.length; k++) {
    const p = readings[k];
    const q = readings[k + 1];
    const sizeR = p.packSize ? p : q.packSize ? q : null;
    const countR = sizeR === p ? q : sizeR === q ? p : null;
    if (sizeR && countR && !countR.packSize && (countR.unit === null || isPieceUnit(countR.unit) || isContainerUnit(countR.unit))) {
      const merged: Reading = {
        value: countR.value * sizeR.value,
        unit: sizeR.unit,
        pack: { count: countR.value, size: sizeR.value, unit: sizeR.unit },
        approx: p.approx || q.approx,
      };
      readings.splice(k, 2, merged, { value: countR.value, unit: countR.unit ?? "adet" });
      break;
    }
  }

  return { readings };
}

function sameReading(a: QuantityReading, b: QuantityReading): boolean {
  return Math.abs(a.value - b.value) < 1e-9 && a.unit === b.unit;
}

/**
 * Serbest metni çözümler. Sayı hücresi de kabul edilir (birimsiz). Okunamazsa null.
 */
export function parseQuantity(input: string | number | null | undefined): ParsedQuantity | null {
  if (input == null) return null;
  if (typeof input === "number") {
    if (!Number.isFinite(input) || input < 0) return null;
    return { value: input, unit: null, alternatives: [], approx: false, raw: String(input) };
  }
  const raw = String(input).trim();
  if (!raw) return null;

  // Parantez içleri alternatif okumalardır
  const parens: string[] = [];
  const main = raw.replace(/[([{]([^()[\]{}]*)[)\]}]/g, (_, inner: string) => {
    parens.push(inner);
    return " | ";
  });

  const mainSeg = readSegment(main);
  const parenSegs = parens.map(readSegment);
  const all: Reading[] = [...mainSeg.readings, ...parenSegs.flatMap((s) => s.readings)];
  if (all.length === 0) return null;
  const head = all[0];
  if (head.value < 0) return null;

  const alternatives: QuantityReading[] = [];
  for (const r of all.slice(1)) {
    const reading = { value: r.value, unit: r.unit };
    if (sameReading(reading, head)) continue;
    if (alternatives.some((a) => sameReading(a, reading))) continue;
    alternatives.push(reading);
  }
  const result: ParsedQuantity = { value: head.value, unit: head.unit, alternatives, approx: Boolean(head.approx), raw };
  if (head.pack) result.pack = head.pack;
  return result;
}

/* ------------------------------------------------------------------ */
/* Kalemin birimine uygun okumayı seçme                                */
/* ------------------------------------------------------------------ */

/**
 * Kalemin biriminde (ör. icme-suyu → L) en uygun okumayı seçer:
 * 1. aynı birimdeki okuma ("6 adet (≈114 L)" → 114 L)
 * 2. birimsiz sayı ("3" → 3 <birim>)
 * 3. dönüşüm (L↔ml, kg↔g, mAh→Wh)
 * 4. parça birimleri → adet ("4 şişe" → 4 adet)
 * 5. kcal: tipik paket kalorisinden (tahmini)
 * 6. paket/kutu → paket boyutu ("2 paket" tuvalet kâğıdı → 32 rulo, tahmini)
 * Uygun okuma yoksa null (metin not olarak saklanır).
 */
export function pickForUnit(parsed: ParsedQuantity, catalogUnit: string, pack?: PackContext | null): PickedQuantity | null {
  const target = normalizeUnit(catalogUnit) ?? catalogUnit;
  const readings: QuantityReading[] = [{ value: parsed.value, unit: parsed.unit }, ...parsed.alternatives];
  const out = (value: number, via: PickedQuantity["via"], estimated: boolean): PickedQuantity => ({
    value: roundSmart(value, target),
    unit: catalogUnit,
    estimated,
    via,
  });

  // 1. aynı birim
  for (const r of readings) if (r.unit && sameUnit(r.unit, target)) return out(r.value, "exact", false);
  // 2. birimsiz ana değer
  if (parsed.unit === null) return out(parsed.value, "bare", false);

  const ti = unitInfo(target);
  // 3. ölçü dönüşümleri
  if (ti?.factor && (ti.kind === "volume" || ti.kind === "mass" || ti.kind === "energy")) {
    for (const r of readings) {
      const ri = unitInfo(r.unit);
      if (ri?.factor && ri.kind === ti.kind) {
        return out((r.value * ri.factor) / ti.factor, "convert", Boolean(ri.estimated || ti.estimated));
      }
    }
  }
  // 3b. standart kap boyutu (damacana ≈ 19 L)
  if (ti?.factor) {
    for (const r of readings) {
      const known = r.unit ? KNOWN_PIECE_SIZES[r.unit] : undefined;
      const ki = known ? unitInfo(known.unit) : null;
      if (known && ki?.factor && ki.kind === ti.kind) return out((r.value * known.size * ki.factor) / ti.factor, "convert", true);
    }
  }
  // 4. parça birimleri → adet
  if (target === "adet") {
    for (const r of readings) if (isPieceUnit(r.unit)) return out(r.value, "piece", false);
  }
  // 5. kcal: tipik paketten
  if (ti?.kind === "kcal" && pack?.kcalPerPack && pack.kcalPerPack > 0) {
    const pi = unitInfo(normalizeUnit(pack.packUnit ?? null));
    for (const r of readings) {
      const ri = unitInfo(r.unit);
      if (ri?.factor && pi?.factor && ri.kind === pi.kind && pack.packSize && pack.packSize > 0) {
        const packs = (r.value * ri.factor) / (pack.packSize * pi.factor);
        return out(packs * pack.kcalPerPack, "kcal", true);
      }
    }
    for (const r of readings) {
      if (isPieceUnit(r.unit) || isContainerUnit(r.unit)) return out(r.value * pack.kcalPerPack, "kcal", true);
    }
  }
  // 6. paket/kutu (yoksa adet/şişe/kavanoz …) → tipik paket boyutu
  if (pack?.packSize && pack.packSize > 0 && pack.packUnit && sameUnit(pack.packUnit, target)) {
    for (const r of readings) if (isContainerUnit(r.unit)) return out(r.value * pack.packSize, "pack", true);
    for (const r of readings) if (isPieceUnit(r.unit)) return out(r.value * pack.packSize, "pack", true);
  }
  return null;
}

/**
 * Sipariş satırı adedi: "2" → 2, "3 paket" → 3, "2 x 5 L" → 2, "10 L (2 şişe)" → 2.
 * Okunamazsa null.
 */
export function parseCount(input: string | number | null | undefined): number | null {
  const parsed = parseQuantity(input);
  if (!parsed) return null;
  if (parsed.pack) return parsed.pack.count;
  if (parsed.unit === null || isPieceUnit(parsed.unit) || isContainerUnit(parsed.unit) || unitInfo(parsed.unit)?.kind === "other") {
    return parsed.value;
  }
  const alt = parsed.alternatives.find((a) => a.unit === null || isPieceUnit(a.unit) || isContainerUnit(a.unit));
  return alt ? alt.value : parsed.value;
}
