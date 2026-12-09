"use client";

/**
 * Senkron geçmişi: sunucunun kaydedemediği ya da başka biriyle aynı anda değiştirilen kayıtlar
 * (lib/offline/sync-log.ts). Günlük boşken hiçbir şey göstermez; doluysa durum düğmesinin yanında
 * küçük bir düğme çıkar, dokununca liste ve "Temizle" açılır.
 */
import { CircleX, GitMerge, History, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerDescription, DrawerFooter, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { DEFAULT_TZ } from "@/lib/dates";
import { getOfflineDb, type SyncLogEntry } from "@/lib/offline/db";
import { useSyncLog } from "@/lib/offline/hooks";
import { clearSyncLog, SYNC_LOG_LIMIT } from "@/lib/offline/sync-log";
import { cn } from "@/lib/utils";

const timeFormat = new Intl.DateTimeFormat("tr-TR", { dateStyle: "medium", timeStyle: "short", timeZone: DEFAULT_TZ });

function formatAt(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : timeFormat.format(d);
}

export function SyncLogButton({ className }: { className?: string }) {
  const entries = useSyncLog();
  const [open, setOpen] = useState(false);
  const [clearing, setClearing] = useState(false);

  if (!entries?.length) return null;
  const rejected = entries.filter((e) => e.kind === "rejected").length;

  async function clear() {
    setClearing(true);
    try {
      await clearSyncLog(getOfflineDb());
      setOpen(false);
      toast.success("Senkron geçmişi temizlendi.");
    } catch {
      toast.error("Senkron geçmişi temizlenemedi. Sayfayı yenileyip tekrar deneyin.");
    } finally {
      setClearing(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-label={`Senkron geçmişi: ${entries.length} kayıt${rejected ? `, ${rejected} tanesi kaydedilemedi` : ""}`}
        data-testid="sync-log-button"
        className={cn(
          "inline-flex min-h-11 items-center gap-1.5 rounded-full border bg-background px-3 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
          rejected ? "border-destructive/40 text-destructive" : "text-muted-foreground",
          className,
        )}
      >
        <History className="size-4" aria-hidden />
        Geçmiş
        <span className="rounded-full bg-muted px-1.5 text-xs font-medium tabular-nums text-foreground">{entries.length}</span>
      </button>
      <Drawer open={open} onOpenChange={setOpen}>
        <DrawerContent data-testid="sync-log">
          <DrawerHeader>
            <DrawerTitle>Senkron geçmişi</DrawerTitle>
            <DrawerDescription>
              Kaydedilemeyen ya da başka biriyle aynı anda değiştirdiğiniz kayıtlar. Bu cihazda son {SYNC_LOG_LIMIT} kayıt tutulur.
            </DrawerDescription>
          </DrawerHeader>
          <ul className="max-h-[55dvh] divide-y overflow-y-auto px-4">
            {entries.map((e) => (
              <SyncLogItem key={e.id} entry={e} />
            ))}
          </ul>
          <DrawerFooter className="flex-row">
            <Button variant="outline" className="h-12 flex-1" disabled={clearing} aria-busy={clearing} onClick={() => void clear()}>
              <Trash2 aria-hidden /> Temizle
            </Button>
            <Button className="h-12 flex-1" onClick={() => setOpen(false)}>
              Kapat
            </Button>
          </DrawerFooter>
        </DrawerContent>
      </Drawer>
    </>
  );
}

function SyncLogItem({ entry: e }: { entry: SyncLogEntry }) {
  const rejected = e.kind === "rejected";
  const Icon = rejected ? CircleX : GitMerge;
  return (
    <li className="flex gap-3 py-3">
      <Icon className={cn("mt-0.5 size-5 shrink-0", rejected ? "text-destructive" : "text-warning")} aria-hidden />
      <div className="min-w-0 space-y-0.5">
        <p className="font-medium">
          {e.title} <span className="font-normal text-muted-foreground">· {e.change}</span>
        </p>
        <p className="text-sm">
          {/* Renk tek ipucu olmasın: tür metinle de yazılır. */}
          <span className={cn("font-semibold", rejected && "text-destructive")}>{rejected ? "Kaydedilemedi: " : "Çakışma: "}</span>
          {e.message}
        </p>
        <p className="text-xs text-muted-foreground">
          <time dateTime={e.at}>{formatAt(e.at)}</time>
        </p>
      </div>
    </li>
  );
}
