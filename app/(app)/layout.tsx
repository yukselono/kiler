import { BottomGapFix } from "@/components/app/bottom-gap-fix";
import { BottomNav, SideNav } from "@/components/app/main-nav";
import { OfflineBanner } from "@/components/app/offline-banner";
import { SearchShortcut } from "@/components/search/search-shortcut";
import { SyncAgent } from "@/components/tur/sync-agent";

/**
 * Telefonda alt menü, geniş ekranda (lg) yan menü. Sayfalar varsayılan olarak dar sütundadır; iki sütunlu sayfalar
 * (pano, kesinti modu) köklerine `data-wide` koyarak bütün genişliği kullanır; `data-wide="tablet"` bunu 768 px'ten başlatır.
 */
export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="lg:grid lg:grid-cols-[15.5rem_minmax(0,1fr)]">
      <SideNav />
      <div className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col has-[[data-wide]]:lg:max-w-[75rem] has-[[data-wide=tablet]]:md:max-w-[75rem]">
        <OfflineBanner />
        <main className="pt-safe-3 flex-1 px-4 pb-28 lg:px-8 lg:pt-7 lg:pb-14">{children}</main>
      </div>
      <BottomNav />
      <BottomGapFix />
      {/* Tur modunda (çevrimdışı) yapılan değişiklikler her sayfadan gönderilir; tur hiç açılmadıysa bir şey yapmaz. */}
      <SyncAgent />
      <SearchShortcut />
    </div>
  );
}
