/**
 * iPhone açılış görselleri: `pnpm brand:splash` → public/splash. Çıktılar depoya işlenir; logo, zemin rengi ya da
 * ekran listesi (lib/splash.ts) değişince yeniden çalıştırın.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { splashBackground, splashFile, splashScreens, type SplashTheme } from "@/lib/splash";

interface SharpImage {
  png(options?: { compressionLevel?: number; palette?: boolean; quality?: number }): SharpImage;
  toBuffer(): Promise<Buffer>;
}
const sharp = createRequire(createRequire(import.meta.url).resolve("next/package.json"))("sharp") as (input: Buffer) => SharpImage;

const root = fileURLToPath(new URL("..", import.meta.url));

/** Logo dosyasını (pnpm brand) verilen kutuya yerleştirir. */
function place(name: string, theme: SplashTheme, x: number, y: number, width: number, height: number) {
  const svg = readFileSync(join(root, `public/brand/${name}${theme === "dark" ? "-dark" : ""}.svg`), "utf8");
  return svg.replace("<svg ", `<svg x="${x}" y="${y}" width="${width}" height="${height}" `);
}

/** Kavanoz, altında yazı; ikisi birlikte ekranın ortasının biraz üstünde (göz merkezi). Ölçüler pt. */
function splashSvg(w: number, h: number, dpr: number, theme: SplashTheme) {
  const mark = { w: 120, h: 144 };
  const word = { w: 132, h: 60 };
  const top = Math.round(h * 0.47 - (mark.h + 20 + word.h) / 2);
  // Parıltı kavanozun sağında: gövde ortalansın diye işaret sağa kayar (gövde merkezi 256, görünüm merkezi 280)
  const markX = w / 2 - mark.w / 2 + (24 * mark.w) / 320;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w * dpr}" height="${h * dpr}" viewBox="0 0 ${w} ${h}">
  <rect width="${w}" height="${h}" fill="${splashBackground[theme]}"/>
  ${place("kiler-mark", theme, markX, top, mark.w, mark.h)}
  ${place("kiler-wordmark", theme, (w - word.w) / 2, top + mark.h + 20, word.w, word.h)}
</svg>`;
}

async function main() {
  const dir = join(root, "public/splash");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  for (const [w, h, dpr] of splashScreens)
    for (const theme of ["light", "dark"] as const) {
      const data = await sharp(Buffer.from(splashSvg(w, h, dpr, theme))).png({ palette: true, quality: 100, compressionLevel: 9 }).toBuffer();
      writeFileSync(join(root, "public", splashFile(w, h, dpr, theme)), data);
      console.log(splashFile(w, h, dpr, theme), `${Math.round(data.length / 1024)} KB`);
    }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
