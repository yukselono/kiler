/** Uydurma e-Arşiv faturası (pdfmake): PDF okuma testleri için. Kişi, şirket ve numaralar gerçek değildir. */
import { renderPdf } from "@/lib/print/pdf";

const ROWS = [
  ["1", "Pınar Kaynak Suyu 5 L", "4 Adet", "49,41", "%1", "1,98", "199,62"],
  ["2", "Tat Haşlanmış Nohut Konserve 400 g", "6 Adet", "37,13", "%1", "2,23", "225,01"],
  ["3", "Duracell AAA Alkalin Pil 4'lü", "2 Adet", "124,92", "%20", "49,97", "299,81"],
  ["4", "Kargo Bedeli", "1 Adet", "33,33", "%20", "6,67", "40,00"],
];

export function sampleInvoice(opts: { pages?: number; userPassword?: string } = {}): Promise<Buffer> {
  const extra = Array.from({ length: (opts.pages ?? 1) - 1 }, (_, i) => ({ text: `Ek sayfa ${i + 2}`, pageBreak: "before" as const }));
  return renderPdf({
    pageSize: "A4",
    defaultStyle: { font: "Roboto", fontSize: 9 },
    ...(opts.userPassword ? { userPassword: opts.userPassword } : {}),
    content: [
      { text: "Örnek Market A.Ş.", fontSize: 14, bold: true },
      { text: "e-Arşiv Fatura", margin: [0, 4, 0, 12] },
      { text: "SAYIN Deneme Kişi\nUydurma Mah. Örnek Sok. No: 1 İzmir\nTCKN: 11111111111", margin: [0, 0, 0, 8] },
      { text: "Fatura No: ORN2026000000001\nFatura Tarihi: 13-12-2026\nSon Ödeme Tarihi: 20-12-2026", margin: [0, 0, 0, 12] },
      {
        table: {
          headerRows: 1,
          widths: ["auto", "*", "auto", "auto", "auto", "auto", "auto"],
          body: [["Sıra", "Mal Hizmet", "Miktar", "Birim Fiyat", "KDV", "KDV Tutarı", "Toplam (KDV dahil)"], ...ROWS],
        },
      },
      { text: "Ödenecek Tutar: 764,44 TL", bold: true, margin: [0, 12, 0, 0] },
      ...extra,
    ],
  });
}
