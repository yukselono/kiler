"use client";

/**
 * Senkron durumu: bekleyen değişiklik sayısı, son senkron, hata. Dokununca hemen eşitler.
 * Düğme metni sık değişir (göreli zaman, bekleyen sayısı); ekran okuyucuya yalnızca anlamlı durum
 * geçişleri ayrı bir canlı bölgeden duyurulur (lib/offline/announce.ts).
 */
import { AlertTriangle, Cloud, CloudOff, Loader2, LogIn, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useOnline } from "@/components/app/offline-banner";
import { type AnnounceState, announceState, syncAnnouncement } from "@/lib/offline/announce";
import { usePendingCount, useSyncMeta, useSyncStatus } from "@/lib/offline/hooks";
import { syncNow } from "@/lib/offline/sync";
import { cn } from "@/lib/utils";

export function relativeTr(iso: string | null | undefined, now: number): string {
  if (!iso) return "henüz yok";
  const diff = Math.max(0, now - Date.parse(iso));
  const min = Math.floor(diff / 60_000);
  if (min < 1) return "az önce";
  if (min < 60) return `${min} dk önce`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} sa önce`;
  return `${Math.floor(h / 24)} gün önce`;
}

const focusRing = "outline-none focus-visible:ring-3 focus-visible:ring-ring/50";

function useNow(intervalMs = 30_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

/**
 * Duyurulacak metin: yalnızca duyuru durumu değişince güncellenir (aynı metin yeniden çizilince okunmaz).
 * Durum, React'in "önceki değere göre durum ayarlama" kalıbıyla çizim sırasında izlenir.
 */
function useSyncAnnouncement(state: AnnounceState | null, pending: number): string {
  const [last, setLast] = useState<AnnounceState | null>(state);
  const [message, setMessage] = useState("");
  if (state !== null && state !== last) {
    setLast(state);
    setMessage(syncAnnouncement(last, state, pending) ?? "");
  }
  return message;
}

export function SyncStatusPill({ householdId, className }: { householdId: string; className?: string }) {
  const status = useSyncStatus();
  const pending = usePendingCount(householdId) ?? 0;
  const meta = useSyncMeta();
  const online = useOnline();
  const now = useNow();
  const announcement = useSyncAnnouncement(announceState(status.phase, online), pending);
  // Sayfa açılırken boş olarak yerinde durmalı; içerik sonradan değişince okunur.
  const live = (
    <span role="status" className="sr-only">
      {announcement}
    </span>
  );

  if (status.phase === "auth") {
    return (
      <>
        <Link
          href="/giris?next=/tur"
          data-testid="sync-status"
          data-pending={pending}
          className={cn(
            "inline-flex min-h-11 items-center gap-1.5 rounded-full border border-destructive/40 bg-destructive/10 px-3 text-sm text-destructive",
            focusRing,
            className,
          )}
        >
          <LogIn className="size-4" aria-hidden />
          Giriş gerekli{pending ? ` · ${pending} bekliyor` : ""}
        </Link>
        {live}
      </>
    );
  }

  let icon = <Cloud className="size-4" aria-hidden />;
  let text: string;
  let tone = "text-muted-foreground";
  if (!online) {
    icon = <CloudOff className="size-4" aria-hidden />;
    text = pending ? `Çevrimdışı · ${pending} değişiklik bekliyor` : "Çevrimdışı";
    tone = "text-warning-foreground dark:text-warning";
  } else if (status.phase === "syncing") {
    icon = <Loader2 className="size-4 animate-spin" aria-hidden />;
    text = pending ? `Eşitleniyor · ${pending} değişiklik` : "Eşitleniyor…";
  } else if (status.phase === "error") {
    icon = <AlertTriangle className="size-4" aria-hidden />;
    text = pending ? `Eşitlenemedi · ${pending} bekliyor` : "Eşitlenemedi";
    tone = "text-destructive";
  } else if (pending > 0) {
    icon = <RefreshCw className="size-4" aria-hidden />;
    text = `${pending} değişiklik bekliyor`;
  } else {
    text = meta?.lastSyncAt ? `Eşitlendi · ${relativeTr(meta.lastSyncAt, now)}` : "Henüz eşitlenmedi";
  }

  return (
    <>
      <button
        type="button"
        onClick={() => void syncNow()}
        disabled={!online || status.phase === "syncing"}
        title={status.error ?? "Şimdi eşitle"}
        aria-label={`${text}. Şimdi eşitle`}
        data-testid="sync-status"
        data-pending={pending}
        data-phase={online ? status.phase : "offline"}
        className={cn("inline-flex min-h-11 items-center gap-1.5 rounded-full border bg-background px-3 text-sm", tone, focusRing, className)}
      >
        {icon}
        <span>{text}</span>
      </button>
      {live}
    </>
  );
}
