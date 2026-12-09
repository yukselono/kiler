import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { cacheLife } from "next/cache";
import { ImageResponse } from "next/og";
import { brandColors as C } from "@/lib/brand";

/**
 * Paylaşım kartı (Open Graph ve X/Twitter), 1200×630. Derlemede bir kez statik üretilir.
 * Logo, `pnpm brand` ile üretilen public/brand/kiler-logo.svg'den okunur (işaret + yazı; ağ isteği yok).
 * Yazı tipi: next/og'un gömülü Geist'ı (Türkçe karakterleri kapsar; dış yazı tipi indirilmez).
 */

export const OG_SIZE = { width: 1200, height: 630 };
export const OG_ALT = "Kiler: ev acil durum stoğu, son tüketim tarihi takibi ve kesinti modu";

const FEATURES = ["Haneye göre hedefler", "Son tüketim tarihi takibi", "Kesinti modu", "E-posta uyarıları"];

/**
 * Logo dosyası önbellekli okunur: Cache Components açıkken önbelleksiz dosya okuması görseli her istekte yeniden
 * üretilen dinamik bir yola çevirirdi (app/serwist/[path]/route.ts ile aynı yöntem).
 */
async function logoDataUri() {
  "use cache";
  cacheLife("max");
  const logoSvg = await readFile(join(process.cwd(), "public", "brand", "kiler-logo.svg"));
  return `data:image/svg+xml;base64,${logoSvg.toString("base64")}`;
}

export async function renderOgImage() {
  const logoSrc = await logoDataUri();
  return new ImageResponse(
    (
      <div
        style={{
          position: "relative",
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          padding: "64px 80px",
          color: C.ink,
          backgroundImage: `linear-gradient(135deg, ${C.bgFrom} 0%, #F6E6FF 45%, ${C.bgTo} 100%)`,
        }}
      >
        {/* Köşelerde nane ve tereyağı lekeleri (uygulama simgesindeki gibi) */}
        <div
          style={{
            position: "absolute",
            left: -160,
            bottom: -220,
            width: 620,
            height: 620,
            borderRadius: 9999,
            backgroundImage: `radial-gradient(circle, ${C.bgMint} 0%, rgba(198, 241, 223, 0) 70%)`,
          }}
        />
        <div
          style={{
            position: "absolute",
            right: -140,
            top: -200,
            width: 560,
            height: 560,
            borderRadius: 9999,
            backgroundImage: `radial-gradient(circle, ${C.bgButter} 0%, rgba(255, 240, 184, 0) 70%)`,
          }}
        />
        {/* eslint-disable-next-line @next/next/no-img-element -- next/og yalnızca <img> destekler */}
        <img src={logoSrc} width={456} height={180} alt="" style={{ marginLeft: -10 }} />
        <div style={{ display: "flex", marginTop: 36, fontSize: 60, lineHeight: 1.15, letterSpacing: -1, maxWidth: 980 }}>
          Evinizin acil durum stoğu, tarihleri ve hazırlığı tek yerde.
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 14, marginTop: 40 }}>
          {FEATURES.map((f) => (
            <div
              key={f}
              style={{
                display: "flex",
                padding: "10px 24px",
                borderRadius: 9999,
                fontSize: 28,
                backgroundColor: "rgba(255, 255, 255, 0.72)",
                border: `2px solid rgba(43, 35, 80, 0.12)`,
              }}
            >
              {f}
            </div>
          ))}
        </div>
      </div>
    ),
    { ...OG_SIZE },
  );
}
