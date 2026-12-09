import { withSerwist } from "@serwist/turbopack";
import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV === "development";
const isPreview = process.env.VERCEL_ENV === "preview";
const onVercel = Boolean(process.env.VERCEL_ENV);

/**
 * İçerik Güvenliği Politikası. Kısmi ön işleme (PPR) nonce ile uyumsuz olduğundan satır içi betiklere
 * 'unsafe-inline' ile izin verilir; geri kalan her şey kendi kökenimizle sınırlı. Ürün görselleri
 * Open Food Facts'ten gelir. Önizleme dağıtımlarında Vercel araç çubuğuna (vercel.live) izin verilir.
 */
const vercelLive = isPreview ? " https://vercel.live https://*.pusher.com wss://*.pusher.com" : "";
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}${isPreview ? " https://vercel.live" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data: https://images.openfoodfacts.org https://static.openfoodfacts.org" + (isPreview ? " https://vercel.live https://vercel.com" : ""),
  "font-src 'self'" + (isPreview ? " https://vercel.live https://assets.vercel.com" : ""),
  `connect-src 'self'${isDev ? " ws: wss:" : ""}${vercelLive}`,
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
  serverExternalPackages: ["exceljs", "pdfmake", "embedded-postgres"],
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
