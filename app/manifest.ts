import type { MetadataRoute } from "next";

/** Kısayol simgesi: public/icons/shortcuts (`pnpm brand:shortcuts`; Android en az 96×96 ister, 192 kullanılır). */
const icon = (name: string) => [{ src: `/icons/shortcuts/${name}.png`, sizes: "192x192", type: "image/png" }];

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
    // Tercih sırası: tam ekran uygulama penceresi; desteklenmezse en az tarayıcı arayüzü.
    display_override: ["standalone", "minimal-ui"],
    // Yön kilidi yok: tablette ve yatay tutulan telefonda da (ör. kesinti sırasında masada) döner.
    background_color: "#fbf9ff",
    theme_color: "#fbf9ff",
    categories: ["utilities", "lifestyle", "productivity"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      { src: "/icons/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
    ],
    // Android ilk 4'ü gösterir (simgeye basılı tutunca); masaüstünde hepsi görünür.
    shortcuts: [
      { name: "Ara", short_name: "Ara", description: "Stok, kalem, konum, liste ve sayfalarda ara", url: "/ara", icons: icon("ara") },
      { name: "Tur modu", short_name: "Tur", description: "Raf raf dolaşıp tarihleri girin (çevrimdışı da çalışır)", url: "/tur", icons: icon("tur") },
      { name: "Fişten toplu ekle", short_name: "Fiş", description: "Fiş fotoğrafından ya da PDF faturadan stoğa ekleyin", url: "/envanter/fis", icons: icon("fis") },
      { name: "Kesinti modu", short_name: "Kesinti", description: "Elektrik, su ya da doğalgaz kesintisinde ne yapılır", url: "/kesinti", icons: icon("kesinti") },
      { name: "Deprem sonrası", short_name: "Deprem", description: "Herkes iyi mi, gaz ve su kontrolü, artçılara hazırlık", url: "/deprem", icons: icon("deprem") },
      { name: "Alışveriş listesi", short_name: "Liste", description: "Alınacaklar, mağazaya göre", url: "/liste", icons: icon("liste") },
      { name: "Envanter", short_name: "Envanter", description: "Evdeki stok ve son tüketim tarihleri", url: "/envanter", icons: icon("envanter") },
    ],
    // Chrome'un zengin yükleme penceresi (yerel test hanesinden; yenilemek için ekran görüntülerini aynı boyutta değiştirin)
    screenshots: [
      { src: "/screenshots/pano-dar.png", sizes: "1080x1920", type: "image/png", form_factor: "narrow", label: "Hazırlık skoru ve kaç gün dayanılacağı" },
      { src: "/screenshots/kesinti-dar.png", sizes: "1080x1920", type: "image/png", form_factor: "narrow", label: "Kesinti modu: önce tüketilecekler ve günlük pay" },
      { src: "/screenshots/pano-genis.png", sizes: "1920x1080", type: "image/png", form_factor: "wide", label: "Masaüstünde pano" },
    ],
  };
}
