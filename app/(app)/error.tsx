"use client";

import { LayoutDashboard, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { ErrorScreen } from "@/components/app/error-screen";
import { useOnline } from "@/components/app/offline-banner";
import { Button } from "@/components/ui/button";
import { errorDetail, errorReference } from "@/lib/error-info";

/**
 * Uygulama sayfalarında beklenmeyen hata. Alt sekme çubuğu ve çevrimdışı şeridi (app/(app)/layout.tsx) yerinde
 * kalır; yalnızca sayfa içeriği bu ekranla değişir. "Tekrar dene" sayfayı sunucudan yeniden ister (`retry`).
 */
export default function AppError({ error, retry }: { error: unknown; retry: () => void }) {
  const online = useOnline();
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    console.error(error);
    // Ekran okuyucular ve klavye için odak hata başlığına taşınır.
    heading.current?.focus();
  }, [error]);

  return (
    <ErrorScreen
      headingRef={heading}
      logoId="uygulama-hata-logo"
      title="Bu sayfa açılamadı"
      reference={errorReference(error)}
      detail={errorDetail(error)}
      description={
        online ? (
          <p>Beklenmeyen bir sorun oluştu. Verileriniz güvende; birazdan tekrar deneyebilirsiniz.</p>
        ) : (
          <p>İnternet bağlantınız yok gibi görünüyor. Bağlantı gelince tekrar deneyin; tur modu çevrimdışı da çalışır.</p>
        )
      }
    >
      <Button className="h-12 w-full text-base" onClick={() => retry()}>
        <RefreshCw aria-hidden /> Tekrar dene
      </Button>
      <Button asChild variant="outline" className="h-12 w-full text-base">
        <Link href="/pano">
          <LayoutDashboard aria-hidden /> Panoya dön
        </Link>
      </Button>
    </ErrorScreen>
  );
}
