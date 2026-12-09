"use client";

import { RefreshCw } from "lucide-react";
import { useEffect, useRef } from "react";
import { ErrorScreen } from "@/components/app/error-screen";
import { errorDetail, errorReference } from "@/lib/error-info";
import "./globals.css";

/**
 * Kök düzende (app/layout.tsx) hata: kendi <html>/<body>'sini çizer; sağlayıcılar (tema, bildirimler, service
 * worker) yoktur. Bu yüzden tema burada elle uygulanır (next-themes'in "theme" anahtarı ya da sistem tercihi) ve
 * düğmeler yalın HTML'dir. Yazı tipi sistem yazı tipidir (Geist kök düzende yüklenir).
 */
function applyStoredTheme() {
  try {
    const stored = localStorage.getItem("theme");
    const dark = stored === "dark" || ((stored === null || stored === "system") && matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.classList.toggle("dark", dark);
  } catch {
    // localStorage erişilemezse açık tema kalır.
  }
}

const button =
  "inline-flex h-12 w-full items-center justify-center gap-2 rounded-lg px-4 text-base font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50";

export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    applyStoredTheme();
    console.error(error);
    heading.current?.focus();
  }, [error]);

  return (
    <html lang="tr">
      <body className="min-h-dvh bg-background font-sans text-foreground antialiased" style={{ fontFamily: "ui-sans-serif, system-ui, sans-serif" }}>
        <title>Hata · Kiler</title>
        <main className="flex min-h-dvh items-center justify-center px-4">
          <ErrorScreen
            headingRef={heading}
            logoId="genel-hata-logo"
            title="Kiler açılamadı"
            reference={errorReference(error)}
            detail={errorDetail(error)}
            description={<p>Beklenmeyen bir sorun oluştu. Sayfayı yeniden yüklemeyi deneyin; sorun sürerse biraz sonra tekrar açın.</p>}
          >
            <button type="button" className={`${button} bg-primary text-primary-foreground hover:bg-primary/80`} onClick={() => retry()}>
              <RefreshCw className="size-4" aria-hidden /> Tekrar dene
            </button>
            {/* Kök düzen çöktüğü için istemci yönlendirmesi yerine tam sayfa yüklemesi */}
            <a href="/pano" className={`${button} border bg-background hover:bg-muted`}>
              Panoya dön
            </a>
          </ErrorScreen>
        </main>
      </body>
    </html>
  );
}
