/**
 * Ana ekran kısayollarının simgeleri (app/manifest.ts → shortcuts): uygulama içi simgelerden (KilerIcon) pastel zeminli
 * 192×192 PNG üretir: `pnpm brand:shortcuts`. Çıktılar depoya işlenir; simge değişince yeniden çalıştırın.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { KilerIcon, type KilerIconName } from "@/components/app/kiler-icon";
import { brandColors as C } from "@/lib/brand";

interface SharpImage {
  png(options?: { compressionLevel?: number }): SharpImage;
  toBuffer(): Promise<Buffer>;
}
const nextRequire = createRequire(createRequire(import.meta.url).resolve("next/package.json"));
const sharp = nextRequire("sharp") as (input: Buffer, options?: { density?: number }) => SharpImage;

/** Kısayol adı (dosya adı) → simge */
export const SHORTCUT_ICONS: Record<string, KilerIconName> = {
  ara: "buyutec",
  tur: "dolap",
  fis: "fis",
  kesinti: "pil",
  deprem: "deprem",
  liste: "sepet",
  envanter: "koli",
};

async function main() {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const out = join(root, "public/icons/shortcuts");
  mkdirSync(out, { recursive: true });
  for (const [file, name] of Object.entries(SHORTCUT_ICONS)) {
  const icon = renderToStaticMarkup(createElement(KilerIcon, { name }))
    .replaceAll("var(--logo-ink)", C.ink)
    .replaceAll("var(--logo-glass)", "#FFFFFF")
    .replace("<svg ", '<svg x="18" y="18" width="60" height="60" ');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="192" height="192" viewBox="0 0 96 96">
  <defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${C.bgFrom}"/><stop offset="1" stop-color="${C.bgTo}"/></linearGradient></defs>
  <rect width="96" height="96" rx="22" fill="url(#bg)"/>
  ${icon}
</svg>`;
  const png = await sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toBuffer();
  writeFileSync(join(out, `${file}.png`), png);
  console.log(`public/icons/shortcuts/${file}.png`);
  }
}

void main();
