"use client";

import { SerwistProvider } from "@serwist/turbopack/react";
import { ThemeProvider } from "next-themes";
import type { ReactNode } from "react";
// Yan etkili içe aktarma: tarayıcının yükleme olayı (beforeinstallprompt) sayfa açılır açılmaz yakalansın.
import "@/components/app/install-store";
import { SwUpdateNotice } from "@/components/app/sw-update";
import { Toaster } from "@/components/ui/sonner";

const swEnabled = process.env.NODE_ENV === "production";

export function Providers({ children }: { children: ReactNode }) {
  return (
    // Service worker yalnızca üretim derlemesinde kaydedilir (geliştirmede localhost'ta kalıcı SW bırakmamak için).
    <SerwistProvider swUrl="/serwist/sw.js" disable={!swEnabled} reloadOnOnline={false}>
      <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
        {children}
        <Toaster position="top-center" richColors closeButton />
        {swEnabled ? <SwUpdateNotice /> : null}
      </ThemeProvider>
    </SerwistProvider>
  );
}
