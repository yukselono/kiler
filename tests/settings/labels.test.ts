import { describe, expect, it } from "vitest";
import { buildLabelDocument, LABELS_PER_PAGE, locationQrUrl, renderLabelsPdf } from "@/lib/labels/pdf";
import { qrSvg } from "@/lib/labels/qr";

const labels = Array.from({ length: LABELS_PER_PAGE + 1 }, (_, i) => ({
  name: i === 0 ? "Kapalı balkon dolabı — ĞÜŞİÖÇ ğüşıöç" : `Dolap ${i + 1}`,
  url: locationQrUrl("http://localhost:3000/", `tok_${i}_AbCdEfGhIjKlMnOp`),
}));

describe("QR etiketleri", () => {
  it("QR adresi ve SVG", () => {
    expect(locationQrUrl("https://kiler.example/", "a-b_c")).toBe("https://kiler.example/q/a-b_c");
    const { svg, modules } = qrSvg("http://localhost:3000/q/AbCdEfGhIjKlMnOpQrStUv");
    expect(modules).toBeGreaterThanOrEqual(21);
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg).toContain(`viewBox="0 0 ${modules + 8} ${modules + 8}"`);
  });

  it("sayfa başına 12 etiket, sonrası yeni sayfa", () => {
    const doc = buildLabelDocument(labels, { householdName: "Yılmaz ailesi" });
    const content = doc.content as unknown as Array<Record<string, unknown>>;
    expect(content.filter((c) => c.pageBreak === "before")).toHaveLength(1);
    expect(content.filter((c) => "svg" in c)).toHaveLength(labels.length);
    expect(doc.pageSize).toBe("A4");
  });

  it("A4 PDF üretir (Türkçe karakterli adlarla)", async () => {
    const buf = await renderLabelsPdf(labels, { householdName: "Yılmaz ailesi" });
    expect(buf.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    const pages = buf.toString("latin1").match(/\/Type \/Page\b/g) ?? [];
    expect(pages).toHaveLength(2);
    expect(buf.length).toBeGreaterThan(10_000);
  });
});
