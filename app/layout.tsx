import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { SiteAnalytics } from "@/components/app/site-analytics";
import { Providers } from "@/components/providers";
import { env, isProductionDeployment } from "@/lib/env";
import { startupImages } from "@/lib/splash";
import { swipeLearnedScript } from "@/lib/swipe-hint";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin", "latin-ext"] });
// Yalnızca kod, barkod gibi birkaç yerde kullanılır: önden yüklenmez, gerektiğinde iner.
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin", "latin-ext"], preload: false });

const description = "Ev acil durum stoğu, son tüketim tarihleri ve hazırlık takibi";

// Paylaşım kartları ve mutlak adresler derleme anındaki APP_URL'den üretilir (görseller: opengraph-image.tsx).
export const metadata: Metadata = {
  metadataBase: new URL(env.appUrl),
  title: { default: "Kiler", template: "%s · Kiler" },
  description,
  applicationName: "Kiler",
  appleWebApp: { capable: true, title: "Kiler", statusBarStyle: "default", startupImage: startupImages },
  // Next yalnızca `mobile-web-app-capable` yazar; iOS açılış görselini eski adlı etiket yoksa göstermeyebiliyor.
  other: { "apple-mobile-web-app-capable": "yes" },
  formatDetection: { telephone: false },
  openGraph: { type: "website", locale: "tr_TR", siteName: "Kiler", title: "Kiler", description },
  twitter: { card: "summary_large_image", title: "Kiler", description },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fbf9ff" },
    { media: "(prefers-color-scheme: dark)", color: "#161325" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="tr" suppressHydrationWarning className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-dvh bg-background text-foreground">
        <script dangerouslySetInnerHTML={{ __html: swipeLearnedScript }} />
        <Providers>{children}</Providers>
        {/* Yalnızca Vercel üretim dağıtımında; önizleme ve yerelde yüklenmez (CSP: /_vercel/insights aynı köken). */}
        {isProductionDeployment() && <SiteAnalytics />}
      </body>
    </html>
  );
}
