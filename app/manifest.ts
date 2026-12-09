import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Kiler — Acil durum stoğu",
    short_name: "Kiler",
    description: "Ev acil durum stoğu, son tüketim tarihleri ve hazırlık takibi",
    lang: "tr",
    dir: "ltr",
    start_url: "/pano",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#1d1915",
    theme_color: "#1d1915",
    categories: ["utilities", "lifestyle"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      { src: "/icons/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
    ],
    shortcuts: [
      { name: "Tur modu", short_name: "Tur", url: "/tur" },
      { name: "Stoğa ekle", short_name: "Ekle", url: "/envanter/yeni" },
      { name: "Alışveriş listesi", short_name: "Liste", url: "/liste" },
    ],
  };
}
