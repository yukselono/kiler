"use client";

/**
 * Tur modu (SPEC §5.5) — tamamen cihazdaki veriden (Dexie) çalışır; ilk ziyaretten sonra çevrimdışı da.
 *
 * Konum, adres çubuğundaki `/tur/{konumId}`'den okunur. Konum değiştirmek `history.pushState` ile
 * yapılır (Next.js yönlendiricisiyle bütünleşik): sunucuya istek gitmez, geri tuşu çalışır.
 * Değişiklikler kuyruğa yazılır ve arka planda eşitlenir (lib/offline/sync.ts).
 */
import { CloudDownload, Eye, Loader2, MapPinX, WifiOff } from "lucide-react";
import { usePathname } from "next/navigation";
import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useOnline } from "@/components/app/offline-banner";
import { getOfflineDb } from "@/lib/offline/db";
import {
  locationStats,
  tourLotsAt,
  useCatalog,
  useLocations,
  useOfflineStore,
  usePendingLotIds,
  useSyncMeta,
  useSyncStatus,
  useTourData,
  useTourState,
} from "@/lib/offline/hooks";
import { endTour, summarizeTour, visitLocation } from "@/lib/offline/tour";
import { LabelScanDrawer } from "./label-scan";
import { LocationPicker } from "./location-picker";
import { LocationView } from "./location-view";
import { useSyncToasts } from "./sync-agent";
import { SyncLogButton } from "./sync-log";
import { SyncStatusPill } from "./sync-status";
import { TourSummaryView } from "./tour-summary";
import { useTourActions } from "./use-tour-actions";

export type TourRole = "owner" | "editor" | "viewer";

const EMPTY_SET: ReadonlySet<string> = new Set();

/** "/tur/abc" → "abc"; "/tur" → null */
export function locationFromPath(pathname: string | null): string | null {
  const m = pathname?.match(/^\/tur\/([^/?#]+)\/?$/);
  return m ? decodeURIComponent(m[1]) : null;
}

export function TourApp({
  householdId,
  householdName,
  userId,
  role,
  today,
  aiLabel = false,
}: {
  householdId: string;
  householdName: string;
  userId: string;
  role: TourRole;
  today: string;
  /** Fotoğraftan etiket okuma açık mı (ANTHROPIC_API_KEY) */
  aiLabel?: boolean;
}) {
  const store = useOfflineStore(householdId, userId);
  const ready = store.status === "ready";
  useSyncToasts();
  const online = useOnline();
  const sync = useSyncStatus();
  const meta = useSyncMeta();
  const data = useTourData(ready);
  const locations = useLocations(ready);
  const catalog = useCatalog(ready);
  const tour = useTourState(ready);
  const pendingLotIds = usePendingLotIds(householdId) ?? EMPTY_SET;
  const canEdit = role !== "viewer";
  const actions = useTourActions({ householdId, userId, today, canEdit });

  const pathname = usePathname();
  const locationId = locationFromPath(pathname);
  const [view, setView] = useState<"tour" | "summary">("tour");
  const [scanOpen, setScanOpen] = useState(false);

  const go = useCallback((id: string | null) => {
    const url = id ? `/tur/${id}` : "/tur";
    if (window.location.pathname !== url) window.history.pushState(null, "", url);
    setView("tour");
    window.scrollTo({ top: 0 });
  }, []);

  const location = locationId ? (locations?.find((l) => l.id === locationId) ?? null) : null;

  useEffect(() => {
    if (ready && location && canEdit) void visitLocation(getOfflineDb(), householdId, location.id);
  }, [ready, location, householdId, canEdit]);

  const stats = useMemo(() => (data ? locationStats(data) : new Map()), [data]);
  const lotsHere = useMemo(() => (data && location ? tourLotsAt(data, location.id) : []), [data, location]);
  const unlocated = useMemo(() => (data ? tourLotsAt(data, null) : []), [data]);
  const visited = useMemo(() => new Set(tour && !tour.endedAt ? tour.visitedLocationIds : []), [tour]);
  const activeTour = tour && !tour.endedAt ? tour : null;
  const summary = useMemo(
    () => (activeTour && data && locations ? summarizeTour(activeTour, data.lots, locations, data.catalogById) : null),
    [activeTour, data, locations],
  );

  const neverSynced = !meta?.lastSyncAt;
  const loading = !ready || data === undefined || locations === undefined || catalog === undefined || meta === undefined;

  let body: ReactNode;
  if (store.status === "unsupported") {
    body = <Notice icon={<MapPinX className="size-6" aria-hidden />} title="Tur modu bu tarayıcıda çalışamıyor" text={store.error} />;
  } else if (sync.phase === "forbidden") {
    body = <Notice icon={<MapPinX className="size-6" aria-hidden />} title="Bu haneye erişiminiz yok" text={sync.error ?? "Sayfayı yenileyin."} />;
  } else if (loading || (neverSynced && (locations?.length ?? 0) === 0)) {
    body =
      !online && neverSynced && !loading ? (
        <Notice
          icon={<WifiOff className="size-6" aria-hidden />}
          title="İlk kullanım için bağlantı gerekli"
          text="Tur modunu çevrimdışı kullanabilmek için önce bir kez internete bağlıyken açın; hanenin verileri cihaza indirilir."
        />
      ) : (
        <div className="flex flex-col items-center gap-3 py-16 text-center text-sm text-muted-foreground" role="status">
          {neverSynced && !loading ? <CloudDownload className="size-8" aria-hidden /> : <Loader2 className="size-8 animate-spin" aria-hidden />}
          {neverSynced && !loading ? "Hanenin verileri cihaza indiriliyor…" : "Tur hazırlanıyor…"}
          {sync.phase === "error" && sync.error ? <p className="text-destructive">{sync.error}</p> : null}
        </div>
      );
  } else if (view === "summary") {
    body = summary ? (
      <TourSummaryView
        summary={summary}
        onContinue={() => setView("tour")}
        onFinish={() => {
          void endTour(getOfflineDb()).then(() => {
            toast.success("Tur tamamlandı. Teşekkürler!");
            go(null);
          });
        }}
      />
    ) : (
      <div className="space-y-3">
        <p className="text-sm text-muted-foreground">Bu turda henüz bir işlem yapılmadı.</p>
        <button type="button" onClick={() => setView("tour")} className="min-h-12 w-full rounded-xl border font-medium">
          Tura dön
        </button>
      </div>
    );
  } else if (locationId && !location) {
    body = (
      <div className="space-y-4">
        <Notice
          icon={<MapPinX className="size-6" aria-hidden />}
          title="Konum bulunamadı"
          text="Bu konum silinmiş ya da başka bir haneye ait olabilir."
        />
        <button type="button" onClick={() => go(null)} className="min-h-12 w-full rounded-xl border font-medium">
          Konumlara dön
        </button>
      </div>
    );
  } else if (location && data && locations && catalog) {
    body = (
      <LocationView
        householdId={householdId}
        aiLabel={aiLabel}
        location={location}
        locations={locations}
        lots={lotsHere}
        unlocated={unlocated}
        catalog={catalog}
        tour={activeTour}
        pendingLotIds={pendingLotIds}
        today={today}
        actions={actions}
        onBack={() => go(null)}
        onSummary={() => setView("summary")}
      />
    );
  } else {
    body = (
      <LocationPicker
        locations={locations ?? []}
        stats={stats}
        visited={visited}
        unlocated={unlocated.length}
        hasActivity={!!activeTour && (activeTour.visitedLocationIds.length > 0 || activeTour.verifiedLotIds.length > 0)}
        onSelect={(l) => go(l.id)}
        onScan={() => setScanOpen(true)}
        onSummary={() => setView("summary")}
      />
    );
  }

  return (
    <div className="space-y-4" data-testid="tour-app" data-ready={ready && !loading ? "true" : "false"}>
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight">{view === "summary" ? "Tur özeti" : "Tur modu"}</h1>
          <p className="truncate text-sm text-muted-foreground">{householdName}</p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <SyncLogButton />
          <SyncStatusPill householdId={householdId} />
        </div>
      </header>

      {!canEdit ? (
        <p className="flex items-center gap-2 rounded-xl border bg-muted/50 px-3 py-2 text-sm">
          <Eye className="size-4 shrink-0" aria-hidden />
          İzleyici rolündesiniz: tur modunda yalnızca görüntüleyebilirsiniz.
        </p>
      ) : null}

      {body}

      <LabelScanDrawer
        open={scanOpen}
        onClose={() => setScanOpen(false)}
        onLocation={(l) => {
          setScanOpen(false);
          toast.success(`${l.name} açıldı`);
          go(l.id);
        }}
      />
    </div>
  );
}

function Notice({ icon, title, text }: { icon: ReactNode; title: string; text: string }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed px-6 py-10 text-center" role="status">
      <span className="text-muted-foreground">{icon}</span>
      <p className="font-semibold">{title}</p>
      <p className="text-sm text-muted-foreground">{text}</p>
    </div>
  );
}
