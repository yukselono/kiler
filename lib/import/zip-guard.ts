/**
 * ZIP bombasına karşı `.xlsx` denetimi (exceljs dosyayı açmadan önce).
 *
 * exceljs (JSZip) arşivdeki her dosyayı sınır koymadan belleğe açar: 4 MB'lık bir dosya gigabaytlarca
 * veriye açılabilir. Bu yardımcı ZIP merkez dizinini kendisi okur (End of Central Directory → girdiler) ve
 * şunları reddeder:
 *
 * - ZIP olmayan girdi, ZIP64, çok diskli ya da şifreli arşiv, STORE/DEFLATE dışı sıkıştırma;
 * - 2000'den çok girdi;
 * - toplam açılmış boyutu 40 MB'ı ya da tek girdisi 25 MB'ı aşan arşiv;
 * - toplamda 100:1'den yüksek sıkıştırma oranı (açılmış toplam 1 MB'ın altındaysa oran zararsızdır, bakılmaz).
 *
 * Merkez dizindeki boyutlar yalan söyleyebilir; bu yüzden her girdi en fazla bildirdiği boyuta kadar açılarak
 * doğrulanır (`inflateRawSync` + `maxOutputLength`). Bildirilenden büyük açılan girdi reddedilir.
 * Saf işlevdir (yalnızca node:zlib); dosya ya da ağ erişimi yoktur.
 */
import { inflateRawSync } from "node:zlib";

export interface ZipLimits {
  maxEntries: number;
  maxTotalUncompressed: number;
  maxEntryUncompressed: number;
  maxRatio: number;
  /** Oran denetimi yalnızca açılmış toplam bu boyutu aşınca yapılır. */
  ratioMinBytes: number;
}

const MB = 1024 * 1024;

export const XLSX_ZIP_LIMITS: ZipLimits = {
  maxEntries: 2000,
  maxTotalUncompressed: 40 * MB,
  maxEntryUncompressed: 25 * MB,
  maxRatio: 100,
  ratioMinBytes: 1 * MB,
};

export type ZipProblem =
  | "not_zip"
  | "zip64"
  | "unsupported"
  | "corrupt"
  | "too_many_entries"
  | "too_large"
  | "entry_too_large"
  | "ratio";

export class ZipGuardError extends Error {
  readonly code: ZipProblem;
  constructor(code: ZipProblem, detail?: string) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = "ZipGuardError";
    this.code = code;
  }
}

export interface ZipEntryInfo {
  name: string;
  method: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
}

export interface ZipSummary {
  entries: ZipEntryInfo[];
  /** Merkez dizinin başladığı konum: girdi verileri bundan önce bitmeli. */
  centralDirectoryOffset: number;
  totalCompressed: number;
  totalUncompressed: number;
}

const SIG_EOCD = 0x06054b50;
const SIG_ZIP64_LOCATOR = 0x07064b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_LOCAL = 0x04034b50;
const EOCD_SIZE = 22;
const MAX_COMMENT = 0xffff;

function findEocd(view: DataView): number {
  const last = view.byteLength - EOCD_SIZE;
  const first = Math.max(0, last - MAX_COMMENT);
  for (let i = last; i >= first; i--) {
    if (view.getUint32(i, true) === SIG_EOCD) return i;
  }
  return -1;
}

/**
 * Arşivin merkez dizinini okur ve sınırları denetler; açılmış boyutları doğrulamaz (bkz. `assertSafeZip`).
 * Sorun varsa `ZipGuardError` fırlatır.
 */
export function inspectZip(bytes: Uint8Array, limits: ZipLimits = XLSX_ZIP_LIMITS): ZipSummary {
  if (bytes.byteLength < EOCD_SIZE) throw new ZipGuardError("not_zip");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eocd = findEocd(view);
  if (eocd < 0) throw new ZipGuardError("not_zip");

  const diskNo = view.getUint16(eocd + 4, true);
  const cdDisk = view.getUint16(eocd + 6, true);
  const entriesOnDisk = view.getUint16(eocd + 8, true);
  const totalEntries = view.getUint16(eocd + 10, true);
  const cdSize = view.getUint32(eocd + 12, true);
  const cdOffset = view.getUint32(eocd + 16, true);

  const hasZip64Locator = eocd >= 20 && view.getUint32(eocd - 20, true) === SIG_ZIP64_LOCATOR;
  if (hasZip64Locator || totalEntries === 0xffff || entriesOnDisk === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    throw new ZipGuardError("zip64");
  }
  if (diskNo !== 0 || cdDisk !== 0 || entriesOnDisk !== totalEntries) throw new ZipGuardError("unsupported", "çok diskli arşiv");
  if (totalEntries > limits.maxEntries) throw new ZipGuardError("too_many_entries");
  // Merkez dizin EOCD'den hemen önce bitmeli (önüne veri eklenmiş arşivler de reddedilir).
  if (cdOffset + cdSize !== eocd) throw new ZipGuardError("corrupt", "merkez dizin konumu");

  const entries: ZipEntryInfo[] = [];
  let totalCompressed = 0;
  let totalUncompressed = 0;
  let p = cdOffset;
  // JSZip gibi imza sürdükçe okunur; sonra sayı ve bitiş konumu EOCD ile birebir tutmalı.
  while (p + 46 <= eocd && view.getUint32(p, true) === SIG_CENTRAL) {
    const flags = view.getUint16(p + 8, true);
    const method = view.getUint16(p + 10, true);
    const compressedSize = view.getUint32(p + 20, true);
    const uncompressedSize = view.getUint32(p + 24, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const diskStart = view.getUint16(p + 34, true);
    const localHeaderOffset = view.getUint32(p + 42, true);

    if (compressedSize === 0xffffffff || uncompressedSize === 0xffffffff || localHeaderOffset === 0xffffffff || diskStart === 0xffff) {
      throw new ZipGuardError("zip64");
    }
    if (flags & 0x1) throw new ZipGuardError("unsupported", "şifreli girdi");
    if (method !== 0 && method !== 8) throw new ZipGuardError("unsupported", `sıkıştırma yöntemi ${method}`);
    const next = p + 46 + nameLen + extraLen + commentLen;
    if (next > eocd) throw new ZipGuardError("corrupt", "merkez dizin girdisi");

    if (entries.length + 1 > limits.maxEntries) throw new ZipGuardError("too_many_entries");
    if (uncompressedSize > limits.maxEntryUncompressed) throw new ZipGuardError("entry_too_large");
    totalUncompressed += uncompressedSize;
    totalCompressed += compressedSize;
    if (totalUncompressed > limits.maxTotalUncompressed) throw new ZipGuardError("too_large");

    const name = new TextDecoder("utf-8", { fatal: false }).decode(bytes.subarray(p + 46, p + 46 + nameLen));
    entries.push({ name, method, compressedSize, uncompressedSize, localHeaderOffset });
    p = next;
  }
  if (entries.length !== totalEntries || p !== eocd) throw new ZipGuardError("corrupt", "girdi sayısı");

  if (totalUncompressed > limits.ratioMinBytes && totalUncompressed > limits.maxRatio * Math.max(totalCompressed, 1)) {
    throw new ZipGuardError("ratio");
  }
  return { entries, centralDirectoryOffset: cdOffset, totalCompressed, totalUncompressed };
}

/** Girdinin sıkıştırılmış verisini yerel başlıktan bulur (JSZip gibi merkez dizindeki boyutla). */
function entryData(bytes: Uint8Array, view: DataView, e: ZipEntryInfo, dataLimit: number): Uint8Array {
  const h = e.localHeaderOffset;
  if (h + 30 > dataLimit || view.getUint32(h, true) !== SIG_LOCAL) throw new ZipGuardError("corrupt", "yerel başlık");
  const start = h + 30 + view.getUint16(h + 26, true) + view.getUint16(h + 28, true);
  const end = start + e.compressedSize;
  if (end > dataLimit) throw new ZipGuardError("corrupt", "girdi verisi");
  return bytes.subarray(start, end);
}

/**
 * Merkez dizini denetler, sonra her girdiyi en fazla bildirdiği boyuta kadar açarak boyutları doğrular.
 * Açılan veri saklanmaz. Sorun varsa `ZipGuardError` fırlatır.
 */
export function assertSafeZip(bytes: Uint8Array, limits: ZipLimits = XLSX_ZIP_LIMITS): ZipSummary {
  const summary = inspectZip(bytes, limits);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (const e of summary.entries) {
    const data = entryData(bytes, view, e, summary.centralDirectoryOffset);
    if (e.method === 0) {
      if (e.compressedSize !== e.uncompressedSize) throw new ZipGuardError("corrupt", "boyut uyuşmuyor");
      continue;
    }
    let out: Buffer;
    try {
      out = inflateRawSync(data, { maxOutputLength: Math.max(1, e.uncompressedSize) });
    } catch (err) {
      if (err instanceof RangeError) throw new ZipGuardError("too_large", "bildirilenden büyük açılan girdi");
      throw new ZipGuardError("corrupt", "açılamayan girdi");
    }
    if (out.length !== e.uncompressedSize) throw new ZipGuardError("corrupt", "boyut uyuşmuyor");
  }
  return summary;
}
