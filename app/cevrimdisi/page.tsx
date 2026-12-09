import { WifiOff } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { RetryButton } from "./retry-button";

export const metadata: Metadata = { title: "Çevrimdışı" };

/** Service worker'ın, önbellekte olmayan bir sayfa çevrimdışı açıldığında gösterdiği sayfa (statik). */
export default function OfflinePage() {
  return (
    <main className="pt-safe mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-4 px-6 text-center">
      <WifiOff className="size-12 text-muted-foreground" aria-hidden />
      <h1 className="text-2xl font-semibold">Bağlantı yok</h1>
      <p className="text-muted-foreground">
        Bu sayfa henüz cihaza kaydedilmemiş. Daha önce açtığınız sayfalar ve tur modu çevrimdışı çalışır; yaptığınız değişiklikler bağlantı gelince
        eşitlenir.
      </p>
      <div className="flex w-full flex-col gap-2">
        <RetryButton />
        <Link href="/tur" className="inline-flex h-12 items-center justify-center rounded-lg border px-4 font-medium">
          Tur moduna git
        </Link>
      </div>
    </main>
  );
}
