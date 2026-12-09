import { OG_ALT, renderOgImage } from "@/components/landing/og-image";

/** Paylaşım görseli (Open Graph): tüm sayfalar devralır. Tasarım components/landing/og-image.tsx'te. */
export const alt = OG_ALT;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function Image() {
  return renderOgImage();
}
