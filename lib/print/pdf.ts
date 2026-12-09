/**
 * pdfmake ile PDF üretimi (yalnızca sunucu). lib/labels/pdf.ts ile aynı güvenlik ayarları: ağ erişimi kapalı,
 * yerel dosyalardan yalnızca Roboto yazı tipleri okunabilir. (Etiket modülüne dokunmamak için yükleyici burada
 * yinelenmiştir; pdfmake tekil bir nesnedir, ayarlar ikisinde de aynıdır.)
 */
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import type { TDocumentDefinitions } from "pdfmake/interfaces";

const FONT = "Roboto";
type FontFiles = { normal: string; bold: string; italics: string; bolditalics: string };

interface PdfMake {
  setFonts(fonts: Record<string, FontFiles>): void;
  setUrlAccessPolicy(callback: (url: string) => boolean): void;
  setLocalAccessPolicy(callback: (path: string) => boolean): void;
  createPdf(doc: TDocumentDefinitions): { getBuffer(): Promise<Buffer> };
}

function unwrapDefault<T>(mod: unknown): T {
  const m = mod as { default?: unknown };
  return (m && typeof m === "object" && "default" in m && m.default ? m.default : mod) as T;
}

async function robotoFiles(): Promise<FontFiles> {
  const dict = unwrapDefault<Record<string, FontFiles>>(await import("pdfmake/fonts/Roboto.js"));
  const files = dict[FONT];
  if (files && Object.values(files).every((p) => existsSync(p))) return files;
  const req = createRequire(path.join(process.cwd(), "package.json"));
  const fontDir = path.join(path.dirname(req.resolve("pdfmake/package.json")), "fonts", "Roboto");
  return {
    normal: path.join(fontDir, "Roboto-Regular.ttf"),
    bold: path.join(fontDir, "Roboto-Medium.ttf"),
    italics: path.join(fontDir, "Roboto-Italic.ttf"),
    bolditalics: path.join(fontDir, "Roboto-MediumItalic.ttf"),
  };
}

let ready: Promise<PdfMake> | null = null;

function loadPdfMake(): Promise<PdfMake> {
  ready ??= (async () => {
    const [pdfmake, files] = await Promise.all([import("pdfmake").then((m) => unwrapDefault<PdfMake>(m)), robotoFiles()]);
    const allowed = new Set(Object.values(files));
    pdfmake.setFonts({ [FONT]: files });
    pdfmake.setUrlAccessPolicy(() => false);
    pdfmake.setLocalAccessPolicy((p) => allowed.has(p));
    return pdfmake;
  })().catch((e: unknown) => {
    ready = null;
    throw e;
  });
  return ready;
}

export async function renderPdf(doc: TDocumentDefinitions): Promise<Buffer> {
  const pdfmake = await loadPdfMake();
  return pdfmake.createPdf(doc).getBuffer();
}
