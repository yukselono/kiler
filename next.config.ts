import { withSerwist } from "@serwist/turbopack";
import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV === "development";
const isPreview = process.env.VERCEL_ENV === "preview";
const onVercel = Boolean(process.env.VERCEL_ENV);

/**
 * Dış görsel kökenleri: Open Food Facts ürün görselleri ve Ayarlar'daki Chasing Pink Kp rozeti. Service worker dış
 * istekleri kendi fetch'iyle çeker (önbellek için) ve SW'ye de bu CSP uygulanır; bu yüzden kökenler img-src'nin
 * yanında connect-src'de de olmalı, yoksa görseller SW etkinken yüklenmez.
 */
const imageHosts = "https://images.openfoodfacts.org https://static.openfoodfacts.org https://chasing.pink";
/**
 * İçerik Güvenliği Politikası. Kısmi ön işleme (PPR) nonce ile uyumsuz olduğundan satır içi betiklere 'unsafe-inline'
 * ile izin verilir; geri kalan her şey kendi kökenimizle sınırlı (dış görseller hariç). Önizleme dağıtımlarında Vercel
 * araç çubuğuna (vercel.live) izin verilir.
 */
const vercelLive = isPreview ? " https://vercel.live https://*.pusher.com wss://*.pusher.com" : "";
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}${isPreview ? " https://vercel.live" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' blob: data: ${imageHosts}` + (isPreview ? " https://vercel.live https://vercel.com" : ""),
  "font-src 'self'" + (isPreview ? " https://vercel.live https://assets.vercel.com" : ""),
  `connect-src 'self' ${imageHosts}${isDev ? " ws: wss:" : ""}${vercelLive}`,
  "media-src 'self' blob:",
  "worker-src 'self'",
  "manifest-src 'self'",
  `frame-src ${isPreview ? "https://vercel.live" : "'none'"}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  ...(onVercel ? ["upgrade-insecure-requests"] : []),
].join("; ");

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  experimental: {
    // Anlık gezinme doğrulaması yalnızca `instant` dışa aktaran segmentlerde (oturum okuyan sayfalar Suspense ile akar).
    instantInsights: { validationLevel: "manual-warning" },
  },
  poweredByHeader: false,
  // pdfmake buraya eklenmez: Vercel'de yüklenemiyor (lib/print/pdf.ts)
  serverExternalPackages: ["exceljs", "embedded-postgres"],
  async redirects() {
    // Oturum çerezi olan ziyaretçi tanıtım sayfası yerine doğrudan panoya gider; çerezi olmayan statik tanıtım
    // sayfasını görür (app/page.tsx). Çerez adı Better Auth'un varsayılanıdır; HTTPS'te `__Secure-` önekiyle yazılır.
    // Çerez süresi dolmuşsa pano zaten girişe yönlendirir.
    return ["better-auth.session_token", "__Secure-better-auth.session_token"].map((key) => ({
      source: "/",
      has: [{ type: "cookie" as const, key }],
      destination: "/pano",
      permanent: false,
    }));
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(), payment=(), usb=()" },
          { key: "Content-Security-Policy", value: csp },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
        ],
      },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default withSerwist(nextConfig);
