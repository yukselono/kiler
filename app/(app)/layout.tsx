import { BottomNav } from "@/components/app/bottom-nav";
import { OfflineBanner } from "@/components/app/offline-banner";
import { SearchShortcut } from "@/components/search/search-shortcut";
import { SyncAgent } from "@/components/tur/sync-agent";

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="mx-auto flex min-h-dvh max-w-2xl flex-col">
      <OfflineBanner />
      <main className="pt-safe-5 flex-1 px-4 pb-28">{children}</main>
      <BottomNav />
      {/* Tur modunda (çevrimdışı) yapılan değişiklikler her sayfadan gönderilir; tur hiç açılmadıysa bir şey yapmaz. */}
      <SyncAgent />
      <SearchShortcut />
    </div>
  );
}
