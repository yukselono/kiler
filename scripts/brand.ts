/**
 * Logo, PWA simgeleri ve favicon'u lib/brand.ts'teki geometriden üretir: `pnpm brand`.
 * Çıktılar depoya işlenir; yalnızca logo değiştiğinde yeniden çalıştırın.
 *
 *   app/icon.svg, app/favicon.ico (16/32/48)   tarayıcı sekmesi (sade kavanoz)
 *   app/apple-icon.png (180)                   iOS ana ekranı (tam kare; köşeleri iOS yuvarlar)
 *   public/icons/icon*.{svg,png}               PWA "any" (yuvarlatılmış kare)
 *   public/icons/maskable-*.png                PWA "maskable" (tam kare, işaret güvenli alanda)
 *   public/brand/*                             logo dosyaları (işaret, yazı, açık/koyu)
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { brandColors as C, jar, jarSimple, markViewBox, wordmark } from "@/lib/brand";

// sharp, Next.js'in görsel bağımlılığı olarak kurulu; ayrıca bağımlılık eklememek için oradan yüklenir.
interface SharpImage {
  resize(width: number, height?: number): SharpImage;
  png(options?: { compressionLevel?: number }): SharpImage;
  toBuffer(): Promise<Buffer>;
}
const nextRequire = createRequire(createRequire(import.meta.url).resolve("next/package.json"));
const sharp = nextRequire("sharp") as (input: Buffer, options?: { density?: number }) => SharpImage;

type Theme = "light" | "dark";
const root = fileURLToPath(new URL("..", import.meta.url));

function rect(r: { x: number; y: number; width: number; height: number; rx: number }, attrs = "") {
  return `<rect x="${r.x}" y="${r.y}" width="${r.width}" height="${r.height}" rx="${r.rx}"${attrs ? ` ${attrs}` : ""}/>`;
}

function jarSvg({ id, theme = "light", simple = false }: { id: string; theme?: Theme; simple?: boolean }) {
  const ink = theme === "light" ? C.ink : C.cream;
  const glass = theme === "light" ? "#FFFFFF" : C.glassDark;
  const waves = (simple ? jarSimple.waves : jar.waves).map((w) => `<path fill="${w.fill}" d="${w.d}"/>`).join("");
  const highlight = simple ? "" : `<path d="${jar.highlight}" stroke="#fff" stroke-width="16" stroke-linecap="round" opacity=".85"/>`;
  const lid = simple
    ? rect(jarSimple.lid, `fill="${ink}"`)
    : rect(jar.lid, `fill="${ink}"`) + rect(jar.lidStripe, `fill="${theme === "light" ? C.lavender : C.stripeDark}" opacity=".9"`);
  const sparkle = simple
    ? ""
    : `<path transform="translate(${jar.sparkle.x} ${jar.sparkle.y})" fill="${C.butter}" stroke="${ink}" stroke-width="9" stroke-linejoin="round" d="${jar.sparkle.d}"/>`;
  return [
    `<clipPath id="${id}-c">${rect(jar.body)}</clipPath>`,
    rect(jar.body, `fill="${glass}"`),
    `<g clip-path="url(#${id}-c)">${waves}${highlight}</g>`,
    rect(jar.body, `fill="none" stroke="${ink}" stroke-width="${simple ? jarSimple.stroke : jar.stroke}"`),
    lid,
    sparkle,
  ].join("\n  ");
}

/** Pastel degrade zeminli uygulama simgesi. bleed: tam kare (maskable/Apple), değilse yuvarlatılmış kare. */
function appIcon({ bleed = false, scale = 1, simple = false }: { bleed?: boolean; scale?: number; simple?: boolean } = {}) {
  const rx = bleed ? 0 : 116;
  const cy = simple ? 266 : 270;
  const bg = (fill: string) => `<rect width="512" height="512" rx="${rx}" fill="${fill}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="bg-l" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${C.bgFrom}"/><stop offset="1" stop-color="${C.bgTo}"/></linearGradient>
    <radialGradient id="bg-m" cx=".12" cy=".92" r=".62"><stop offset="0" stop-color="${C.bgMint}"/><stop offset="1" stop-color="${C.bgMint}" stop-opacity="0"/></radialGradient>
    <radialGradient id="bg-b" cx=".95" cy=".05" r=".5"><stop offset="0" stop-color="${C.bgButter}"/><stop offset="1" stop-color="${C.bgButter}" stop-opacity="0"/></radialGradient>
  </defs>
  ${bg("url(#bg-l)")}
  ${bg("url(#bg-m)")}
  ${bg("url(#bg-b)")}
  <g transform="translate(256 256) scale(${scale}) translate(-256 -${cy})">
  ${jarSvg({ id: "k", simple })}
  </g>
</svg>
`;
}

function markSvg(theme: Theme) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${markViewBox}">
  ${jarSvg({ id: "m", theme })}
</svg>
`;
}

function wordmarkPaths(theme: Theme) {
  const ink = theme === "light" ? C.ink : C.cream;
  const strokes = wordmark.strokes.map((d) => `<path d="${d}"/>`).join("");
  const { cx, cy, r } = wordmark.dot;
  return `<g fill="none" stroke="${ink}" stroke-width="${wordmark.stroke}" stroke-linecap="round" stroke-linejoin="round">${strokes}</g><circle cx="${cx}" cy="${cy}" r="${r}" fill="${C.coral}"/>`;
}

function wordmarkSvg(theme: Theme) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${wordmark.viewBox}">${wordmarkPaths(theme)}</svg>
`;
}

/** İşaret + yazı, yan yana. */
function logoSvg(theme: Theme) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 760 300">
  <g transform="translate(14 22) scale(0.667) translate(-120 -72)">
  ${jarSvg({ id: "l", theme })}
  </g>
  <g transform="translate(262 58)">${wordmarkPaths(theme)}</g>
</svg>
`;
}

async function png(svg: string, size: number) {
  return sharp(Buffer.from(svg), { density: Math.max(72, (72 * size) / 512) * 4 })
    .resize(size, size)
    .png({ compressionLevel: 9 })
    .toBuffer();
}

/** PNG gömülü ICO (Windows Vista ve sonrası, tüm güncel tarayıcılar). */
function ico(images: { size: number; data: Buffer }[]) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  const dir = Buffer.alloc(16 * images.length);
  let offset = header.length + dir.length;
  images.forEach(({ size, data }, i) => {
    const o = i * 16;
    dir.writeUInt8(size >= 256 ? 0 : size, o);
    dir.writeUInt8(size >= 256 ? 0 : size, o + 1);
    dir.writeUInt16LE(1, o + 4);
    dir.writeUInt16LE(32, o + 6);
    dir.writeUInt32LE(data.length, o + 8);
    dir.writeUInt32LE(offset, o + 12);
    offset += data.length;
  });
  return Buffer.concat([header, dir, ...images.map((im) => im.data)]);
}

async function main() {
  const out = process.argv[2] ?? root;
  const write = (rel: string, data: string | Buffer) => {
    const file = join(out, rel);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, data);
    console.log(rel);
  };

  const icon = appIcon();
  const favicon = appIcon({ simple: true, scale: 1.18 });
  // Maskable: işaret, merkezdeki %80'lik güvenli dairenin içinde kalmalı.
  const maskable = appIcon({ bleed: true, scale: 0.74 });

  write("app/icon.svg", favicon);
  write("app/favicon.ico", ico(await Promise.all([16, 32, 48].map(async (size) => ({ size, data: await png(favicon, size) })))));
  write("app/apple-icon.png", await png(appIcon({ bleed: true }), 180));
  write("public/icons/icon.svg", icon);
  write("public/icons/icon-192.png", await png(icon, 192));
  write("public/icons/icon-512.png", await png(icon, 512));
  write("public/icons/maskable-192.png", await png(maskable, 192));
  write("public/icons/maskable-512.png", await png(maskable, 512));
  for (const theme of ["light", "dark"] as const) {
    const suffix = theme === "light" ? "" : "-dark";
    write(`public/brand/kiler-mark${suffix}.svg`, markSvg(theme));
    write(`public/brand/kiler-wordmark${suffix}.svg`, wordmarkSvg(theme));
    write(`public/brand/kiler-logo${suffix}.svg`, logoSvg(theme));
    write(`public/brand/kiler-logo${suffix}.png`, await sharp(Buffer.from(logoSvg(theme)), { density: 288 }).resize(1520).png().toBuffer());
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
