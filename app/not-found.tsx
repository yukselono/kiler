import { Home } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ErrorScreen } from "@/components/app/error-screen";
import { Button } from "@/components/ui/button";

/**
 * Bulunamayan adresler ve `notFound()` çağrıları için (kök segment). Sunucu bileşenidir: her sayfayla birlikte
 * gönderildiği için istemci bileşeni içermez.
 */
export const metadata: Metadata = { title: "Sayfa bulunamadı" };

export default function NotFound() {
  return (
    <main className="pt-safe flex min-h-dvh items-center justify-center px-4">
      <ErrorScreen
        eyebrow="404"
        logoId="bulunamadi-logo"
        title="Bu sayfayı bulamadık"
        description={
          <p>
            Adres yanlış yazılmış ya da sayfa kaldırılmış olabilir. Bir bağlantıdan geldiyseniz, bağlantının süresi dolmuş
            olabilir.
          </p>
        }
      >
        <Button asChild className="h-12 w-full text-base">
          <Link href="/">
            <Home aria-hidden /> Ana sayfaya dön
          </Link>
        </Button>
      </ErrorScreen>
    </main>
  );
}
