/** pdfmake'in Node için paketlediği Roboto yazı tipi dosya yolları (TTF; Türkçe karakterleri içerir). */
declare module "pdfmake/fonts/Roboto.js" {
  const fonts: Record<string, { normal: string; bold: string; italics: string; bolditalics: string }>;
  export = fonts;
}
