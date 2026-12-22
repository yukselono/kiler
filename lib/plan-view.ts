/** Plan ekranının başlığı (saf): kaç kalem tamam. */

/** İyelik eki almış sayı: 9 → "9'u", 6 → "6'sı", 20 → "20'si", 100 → "100'ü". */
export function countOf(n: number): string {
  const ones = ["", "i", "si", "ü", "ü", "i", "sı", "si", "i", "u"];
  const tens = ["", "u", "si", "u", "ı", "si", "ı", "i", "i", "ı"];
  if (n === 0) return "0'ı";
  const suffix = n % 10 ? ones[n % 10] : n % 100 ? tens[(n % 100) / 10] : n % 1000 ? "ü" : "i";
  return `${n}'${suffix}`;
}

/** "58 kalemin 9'u tamam" */
export function planHeadline(done: number, total: number): string {
  if (total === 0) return "Bu planda kalem yok";
  if (done >= total) return `${total} kalemin hepsi tamam`;
  if (done === 0) return `${total} kalemin hiçbiri tamam değil`;
  return `${total} kalemin ${countOf(done)} tamam`;
}
