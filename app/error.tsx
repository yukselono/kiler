"use client";

import { Home, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { ErrorScreen } from "@/components/app/error-screen";
import { useOnline } from "@/components/app/offline-banner";
import { Button } from "@/components/ui/button";
import { errorDetail, errorReference } from "@/lib/error-info";

/**
 * Uygulama kabuğu dışındaki sayfalarda (giriş, kurulum, davet, QR…) beklenmeyen hata. Kök düzenin kendisindeki
 * hatalar için app/global-error.tsx devreye girer.
 */
export default function RootError({ error, retry }: { error: unknown; retry: () => void }) {
  const online = useOnline();
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    console.error(error);
    heading.current?.focus();
  }, [error]);

  return (
    <main className="pt-safe flex min-h-dvh items-center justify-center px-4">
      <ErrorScreen
        headingRef={heading}
        logoId="kok-hata-logo"
        title="Bir şeyler ters gitti"
        reference={errorReference(error)}
        detail={errorDetail(error)}
        description={
          online ? (
            <p>Sayfa yüklenirken beklenmeyen bir sorun oluştu. Birazdan tekrar deneyebilirsiniz.</p>
          ) : (
            <p>İnternet bağlantınız yok gibi görünüyor. Bağlantı gelince tekrar deneyin.</p>
          )
        }
      >
        <Button className="h-12 w-full text-base" onClick={() => retry()}>
          <RefreshCw aria-hidden /> Tekrar dene
        </Button>
        <Button asChild variant="outline" className="h-12 w-full text-base">
          <Link href="/">
            <Home aria-hidden /> Ana sayfaya dön
          </Link>
        </Button>
      </ErrorScreen>
    </main>
  );
}
