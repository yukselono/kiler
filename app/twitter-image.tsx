import { OG_ALT, renderOgImage } from "@/components/landing/og-image";

/** X/Twitter paylaşım görseli: Open Graph görseliyle aynı (components/landing/og-image.tsx). */
export const alt = OG_ALT;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function Image() {
  return renderOgImage();
}
