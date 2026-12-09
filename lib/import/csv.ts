/**
 * Küçük CSV çözümleyici (RFC 4180 + Excel/Google Sheets alışkanlıkları):
 * BOM, tırnaklı alanlar (içinde ayırıcı, satır sonu ve "" kaçışı), CRLF/LF/CR satır sonları,
 * ayırıcı otomatik algılama (`,` `;` sekme). Türkçe Excel genellikle `;` kullanır.
 */

export type CsvDelimiter = "," | ";" | "\t";

const CANDIDATES: CsvDelimiter[] = [";", "\t", ","];

export function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/** İlk satırlarda tırnak dışında en tutarlı geçen ayırıcıyı seçer (eşitlikte `;` > sekme > `,`). */
export function detectDelimiter(input: string, maxLines = 10): CsvDelimiter {
  const text = stripBom(input);
  const counts: Record<CsvDelimiter, number[]> = { ",": [], ";": [], "\t": [] };
  let line: Record<CsvDelimiter, number> = { ",": 0, ";": 0, "\t": 0 };
  let inQuotes = false;
  let lines = 0;
  let lineHasContent = false;
  const flush = () => {
    if (lineHasContent) {
      for (const d of CANDIDATES) counts[d].push(line[d]);
      lines++;
    }
    line = { ",": 0, ";": 0, "\t": 0 };
    lineHasContent = false;
  };
  for (let i = 0; i < text.length && lines < maxLines; i++) {
    const c = text[i];
    if (c === '"') {
      if (inQuotes && text[i + 1] === '"') {
        i++;
        continue;
      }
      inQuotes = !inQuotes;
      lineHasContent = true;
      continue;
    }
    if (inQuotes) continue;
    if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      flush();
      continue;
    }
    if (c === "," || c === ";" || c === "\t") line[c]++;
    if (c.trim()) lineHasContent = true;
  }
  if (lines < maxLines) flush();

  let best: CsvDelimiter = ";";
  let bestScore = 0;
  for (const d of CANDIDATES) {
    const arr = counts[d];
    if (!arr.length) continue;
    // En sık görülen (sıfır olmayan) sayı × o sayıya sahip satır sayısı
    const freq = new Map<number, number>();
    for (const n of arr) if (n > 0) freq.set(n, (freq.get(n) ?? 0) + 1);
    let score = 0;
    for (const [n, f] of freq) score = Math.max(score, f * 1000 + n);
    if (score > bestScore) {
      bestScore = score;
      best = d;
    }
  }
  return best;
}

/** CSV metnini satır × hücre matrisine çevirir. */
export function parseCsv(input: string, delimiter?: CsvDelimiter): string[][] {
  const text = stripBom(input);
  const d = delimiter ?? detectDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let fieldStarted = false;
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i++;
        continue;
      }
      field += c;
      i++;
      continue;
    }
    if (c === '"' && !fieldStarted) {
      inQuotes = true;
      fieldStarted = true;
      i++;
      continue;
    }
    if (c === d) {
      row.push(field);
      field = "";
      fieldStarted = false;
      i++;
      continue;
    }
    if (c === "\n" || c === "\r") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      fieldStarted = false;
      i += c === "\r" && text[i + 1] === "\n" ? 2 : 1;
      continue;
    }
    field += c;
    fieldStarted = true;
    i++;
  }
  if (field !== "" || fieldStarted || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

/** Hücreyi CSV için tırnaklar (gerekirse). */
export function csvEscape(value: string, delimiter: CsvDelimiter = ";"): string {
  if (value.includes('"') || value.includes(delimiter) || /[\r\n]/.test(value) || /^\s|\s$/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

/** Satırları CSV metnine çevirir (CRLF satır sonu). */
export function toCsv(rows: string[][], delimiter: CsvDelimiter = ";"): string {
  return rows.map((r) => r.map((v) => csvEscape(v, delimiter)).join(delimiter)).join("\r\n");
}
