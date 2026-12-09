/**
 * QR kodu → SVG (PDF etiketleri ve ekran önizlemesi için). Siyah modüller yatay şeritler hâlinde tek bir
 * path'e birleştirilir; böylece PDF küçük kalır ve yazıcıda keskin basılır.
 */
import { create } from "qrcode";

/** QR çevresindeki sessiz bölge (modül). Standart en az 4 ister. */
export const QR_QUIET_ZONE = 4;

export interface QrSvg {
  svg: string;
  /** Sessiz bölge hariç modül sayısı (kenar) */
  modules: number;
}

export function qrSvg(text: string, opts: { errorCorrectionLevel?: "L" | "M" | "Q" | "H" } = {}): QrSvg {
  const qr = create(text, { errorCorrectionLevel: opts.errorCorrectionLevel ?? "M" });
  const n = qr.modules.size;
  const q = QR_QUIET_ZONE;
  const total = n + q * 2;
  let d = "";
  for (let r = 0; r < n; r++) {
    let c = 0;
    while (c < n) {
      if (!qr.modules.get(r, c)) {
        c++;
        continue;
      }
      let len = 1;
      while (c + len < n && qr.modules.get(r, c + len)) len++;
      d += `M${c + q} ${r + q}h${len}v1h-${len}z`;
      c += len;
    }
  }
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges">` +
    `<rect width="${total}" height="${total}" fill="#ffffff"/><path fill="#000000" d="${d}"/></svg>`;
  return { svg, modules: n };
}
