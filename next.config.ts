import { withSerwist } from "@serwist/turbopack";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  experimental: {
    // Anlık gezinme doğrulaması yalnızca `instant` dışa aktaran segmentlerde (oturum okuyan sayfalar Suspense ile akar).
    instantInsights: { validationLevel: "manual-warning" },
  },
  serverExternalPackages: ["exceljs", "pdfmake", "embedded-postgres"],
  async redirects() {
    return [{ source: "/", destination: "/pano", permanent: false }];
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" },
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
