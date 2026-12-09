/**
 * Kağıt yedek belgeleri (pdfmake belge tanımları; saf): konum konum envanter, 72 saatlik acil çanta kontrol
 * listesi, aile acil durum kartı. Elektrik ve internet yokken de elde olsun diye A4, sade, mürekkep dostu.
 */
import type { Content, ContentCanvas, TDocumentDefinitions } from "pdfmake/interfaces";
import { MONTHS_LONG_TR, parseIso } from "@/lib/dates";
import { displayNumbers, type FamilyCardData, quakeChecklist, type QuakeContext } from "@/lib/family-card/types";
import { DISCLAIMER, formatNumber } from "@/lib/i18n/tr";

const FONT = "Roboto";
const MARGIN = 40;
const MUTED = "#555555";

/** Elle işaretlemek için boş kutu (yazı tipinde ☐ karakteri olmayabilir). */
function tickBox(size = 10, filled = false): ContentCanvas {
  return {
    canvas: [{ type: "rect", x: 0, y: 1, w: size, h: size, lineWidth: 0.8, lineColor: "#222222", ...(filled ? { color: "#222222" } : {}) }],
  };
}

/** "2026-12-09" → "9 Aralık 2026" */
function longDate(iso: string): string {
  const { y, m, d } = parseIso(iso);
  return `${d} ${MONTHS_LONG_TR[m - 1]} ${y}`;
}

function header(title: string, householdName: string, printedOn: string): Content[] {
  return [
    { text: title, style: "title" },
    { text: `${householdName} · Yazdırma tarihi: ${longDate(printedOn)}`, style: "meta", margin: [0, 2, 0, 10] },
  ];
}

function base(title: string, content: Content[]): TDocumentDefinitions {
  return {
    pageSize: "A4",
    pageMargins: [MARGIN, MARGIN, MARGIN, MARGIN + 10],
    info: { title, author: "Kiler", creator: "Kiler" },
    language: "tr-TR",
    defaultStyle: { font: FONT, fontSize: 10, lineHeight: 1.15 },
    styles: {
      title: { fontSize: 18, bold: true },
      h2: { fontSize: 13, bold: true, margin: [0, 10, 0, 4] },
      meta: { fontSize: 9, color: MUTED },
      th: { bold: true, fontSize: 9, fillColor: "#eeeeee" },
      small: { fontSize: 8, color: MUTED },
    },
    content,
    footer: (currentPage: number, pageCount: number) => ({
      text: `Kiler · ${title} · ${currentPage}/${pageCount}`,
      fontSize: 7,
      color: MUTED,
      alignment: "center",
      margin: [MARGIN, 10, MARGIN, 0],
    }),
  };
}

/* ------------------------------------------------------------------ */
/* Envanter                                                            */
/* ------------------------------------------------------------------ */

export interface PrintInventoryRow {
  title: string;
  quantity: number;
  unit: string;
  /** Biçimlenmiş son tarih ("03.2027", "15.01.2027") ya da null */
  expiry: string | null;
  /** "TETT", "STT"… */
  dateType: string | null;
  /** Lot notu + durum ("açıldı", "çantada") */
  notes: string | null;
}

export interface PrintInventoryLocation {
  name: string;
  rows: PrintInventoryRow[];
}

export function buildInventoryDocument(input: { householdName: string; printedOn: string; locations: PrintInventoryLocation[] }): TDocumentDefinitions {
  const title = "Envanter (kağıt yedek)";
  const content: Content[] = [...header(title, input.householdName, input.printedOn)];
  const nonEmpty = input.locations.filter((l) => l.rows.length > 0);
  if (nonEmpty.length === 0) {
    content.push({ text: "Kayıtlı ürün yok.", style: "meta" });
  }
  nonEmpty.forEach((loc, i) => {
    content.push({
      text: `${loc.name} (${loc.rows.length})`,
      style: "h2",
      ...(i > 0 ? { pageBreak: "before" as const } : {}),
    });
    content.push({
      table: {
        headerRows: 1,
        widths: [12, "*", 70, 70, "*"],
        dontBreakRows: true,
        body: [
          [
            { text: "", style: "th" },
            { text: "Ürün", style: "th" },
            { text: "Miktar", style: "th" },
            { text: "Son tarih", style: "th" },
            { text: "Not", style: "th" },
          ],
          ...loc.rows.map((r) => [
            tickBox(9),
            { text: r.title },
            { text: `${formatNumber(r.quantity, 2)} ${r.unit}` },
            { text: r.expiry ? `${r.expiry}${r.dateType ? ` ${r.dateType}` : ""}` : "—" },
            { text: r.notes ?? "", fontSize: 9 },
          ]),
        ],
      },
      layout: "lightHorizontalLines",
    });
  });
  content.push({ text: "Kutuları sayım sırasında işaretleyin. Değişiklikleri sonra uygulamaya girin.", style: "small", margin: [0, 10, 0, 0] });
  return base(title, content);
}

/* ------------------------------------------------------------------ */
/* 72 saatlik acil çanta                                               */
/* ------------------------------------------------------------------ */

export interface PrintBagItem {
  name: string;
  category: string;
  /** "3 adet", "9 L", "4.950 kcal (≈ 13 paket)" */
  target: string;
  /** Çantadaki geçerli miktar ("2 adet"); bilinmiyorsa null */
  inBag: string | null;
  complete: boolean;
  priority: string;
  note?: string | null;
}

export function buildGoBagDocument(input: {
  householdName: string;
  printedOn: string;
  planName: string;
  days: number;
  /** Plan yoksa motorun varsayılan 72 saatlik hesabı kullanıldı */
  computed: boolean;
  items: PrintBagItem[];
}): TDocumentDefinitions {
  const title = `${input.days * 24} saatlik acil çanta`;
  const content: Content[] = [
    ...header(title, input.householdName, input.printedOn),
    {
      text: input.computed
        ? "Hanede acil çanta planı yok; liste hanenin kişilerine göre varsayılan 72 saatlik hesapla hazırlandı."
        : `Plan: ${input.planName} (${input.days} gün). Miktarlar plandaki hedeflerdir; "çantada" sütunu uygulamadaki kayıtlardır.`,
      style: "meta",
      margin: [0, 0, 0, 8],
    },
  ];
  const byCategory = new Map<string, PrintBagItem[]>();
  for (const it of input.items) byCategory.set(it.category, [...(byCategory.get(it.category) ?? []), it]);
  if (byCategory.size === 0) content.push({ text: "Listede kalem yok.", style: "meta" });
  for (const [category, items] of byCategory) {
    content.push({ text: category, style: "h2" });
    content.push({
      table: {
        headerRows: 1,
        widths: [12, "*", 90, 80],
        dontBreakRows: true,
        body: [
          [
            { text: "", style: "th" },
            { text: "Kalem", style: "th" },
            { text: "Gereken", style: "th" },
            { text: "Çantada", style: "th" },
          ],
          ...items.map((i) => [
            tickBox(9),
            {
              stack: [
                { text: `${i.name}${i.priority === "kritik" ? " (kritik)" : ""}`, bold: i.priority === "kritik" },
                ...(i.note ? [{ text: i.note, fontSize: 8, color: MUTED }] : []),
              ],
            },
            { text: i.target },
            { text: i.inBag ?? "—", color: i.complete ? "#1d6b4f" : "#222222" },
          ]),
        ],
      },
      layout: "lightHorizontalLines",
    });
  }
  content.push(
    { text: "Çantaya ayrıca", style: "h2" },
    {
      ul: [
        "Kimlik, tapu/kira, sigorta ve sağlık belgelerinin fotokopisi (su geçirmez poşette)",
        "Bir miktar nakit para (küçük banknotlar)",
        "Düzenli kullanılan ilaçlar ve reçeteler",
        "Bu kağıt ve aile acil durum kartı",
      ],
      margin: [0, 0, 0, 6],
    },
    { text: "Çantayı kapıya yakın, kolay alınır bir yerde tutun; 6 ayda bir gözden geçirin.", style: "small" },
    { text: DISCLAIMER, style: "small", margin: [0, 6, 0, 0] },
  );
  return base(title, content);
}

/* ------------------------------------------------------------------ */
/* Aile acil durum kartı                                               */
/* ------------------------------------------------------------------ */

const orDash = (s: string | null | undefined) => (s?.trim() ? s.trim() : "—");

export function buildFamilyCardDocument(input: {
  householdName: string;
  printedOn: string;
  card: FamilyCardData;
  quake: QuakeContext;
}): TDocumentDefinitions {
  const { card } = input;
  const title = "Aile acil durum kartı";
  const kv = (label: string, value: string): Content[] => [
    { text: label, style: "small" },
    { text: value, margin: [0, 0, 0, 6], fontSize: 11 },
  ];
  const contacts: Content[] = [];
  if (card.outOfAreaName || card.outOfAreaPhone) {
    contacts.push(...kv("Bölge dışındaki kişi", `${orDash(card.outOfAreaName)} · ${orDash(card.outOfAreaPhone)}`));
  }
  for (const c of card.contacts) contacts.push(...kv(c.relation?.trim() || "Kişi", `${c.name} · ${c.phone}`));
  if (contacts.length === 0) contacts.push({ text: "—" });

  const content: Content[] = [
    ...header(title, input.householdName, input.printedOn),
    { text: "Buluşma", style: "h2" },
    ...kv("Toplanma alanı", orDash(card.assemblyArea)),
    ...kv("Aile buluşma noktası", orDash(card.meetingPoint)),
    { text: "İletişim", style: "h2" },
    ...contacts,
    { text: "Vana ve sigorta yerleri", style: "h2" },
    ...kv("Doğalgaz vanası", orDash(card.gasValve)),
    ...kv("Su vanası", orDash(card.waterValve)),
    ...kv("Sigorta kutusu", orDash(card.fuseBox)),
    { text: "Önemli numaralar", style: "h2" },
    {
      table: {
        widths: ["*", 90],
        body: displayNumbers(card).map((n) => [{ text: n.label }, { text: n.number, bold: true, fontSize: 12 }]),
      },
      layout: "lightHorizontalLines",
    },
  ];
  if (card.notes?.trim()) content.push({ text: "Notlar", style: "h2" }, { text: card.notes.trim() });
  content.push({ text: "Deprem hazırlığı", style: "h2" });
  for (const q of quakeChecklist(card, input.quake)) {
    content.push({
      columns: [
        { ...tickBox(10, q.done), width: 12 },
        { stack: [{ text: q.title, bold: true }, { text: q.detail, fontSize: 9, color: MUTED }, ...q.todo.map((t) => ({ text: `• ${t}`, fontSize: 9 }))] },
      ],
      columnGap: 6,
      margin: [0, 0, 0, 6],
    });
  }
  content.push({ text: "Bir kopyasını acil çantaya, bir kopyasını buzdolabının üstüne koyun.", style: "small", margin: [0, 8, 0, 0] });
  return base(title, content);
}
