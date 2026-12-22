/** PDF fatura denetimi (lib/ai/pdf.ts): tür, şifre ve sayfa sınırı; modele gitmeden önce. */
import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { countPdfPages, pdfProblem } from "@/lib/ai/pdf";
import { RECEIPT_MAX_PDF_PAGES } from "@/lib/receipt/lines";
import { sampleInvoice } from "../fixtures/invoice";

describe("pdfProblem", () => {
  it("gerçek bir faturayı kabul eder ve sayfalarını sayar", async () => {
    const one = await sampleInvoice();
    expect(pdfProblem(one)).toBeNull();
    expect(countPdfPages(one)).toBe(1);
    expect(countPdfPages(await sampleInvoice({ pages: 3 }))).toBe(3);
  });

  it("PDF olmayan, şifreli ve çok uzun dosyayı ayırır", async () => {
    expect(pdfProblem(Buffer.from("<html>Oturum süreniz doldu</html>"))).toBe("not_pdf");
    expect(pdfProblem(await sampleInvoice({ userPassword: "1234" }))).toBe("encrypted");
    expect(pdfProblem(await sampleInvoice({ pages: RECEIPT_MAX_PDF_PAGES }))).toBeNull();
    expect(pdfProblem(await sampleInvoice({ pages: RECEIPT_MAX_PDF_PAGES + 1 }))).toBe("too_many_pages");
  });

  it("sıkıştırılmış nesne akışındaki sayfaları da sayar; bozuk akışta takılmaz", () => {
    const wrap = (body: Buffer, eol: string) =>
      Buffer.concat([Buffer.from(`%PDF-1.7\n1 0 obj\n<< /Type /ObjStm /Length ${body.length} >>\nstream${eol}`), body, Buffer.from("\nendstream\nendobj\n%%EOF")]);
    const pages = deflateSync(Buffer.from("<< /Type /Pages /Count 21 >> " + "<< /Type /Page /Parent 2 0 R >> ".repeat(21)));
    expect(countPdfPages(wrap(pages, "\n"))).toBe(21);
    expect(pdfProblem(wrap(pages, "\r\n"))).toBe("too_many_pages");
    expect(pdfProblem(wrap(Buffer.from("bozuk veri"), "\n"))).toBeNull();
  });
});
