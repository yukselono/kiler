"use client";

/** Tur özeti (SPEC §5.5 adım 6): doğrulanan lotlar, girilen tarihler, tarihi eksik kalanlar. */
import { CalendarCheck, CalendarX, CheckCircle2, PackagePlus } from "lucide-react";
import type { ReactNode } from "react";
import type { TourSummary } from "@/lib/offline/tour";

function Stat({ icon, label, value, testId }: { icon: ReactNode; label: string; value: number; testId: string }) {
  return (
    <div className="rounded-2xl border bg-card p-4">
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        {icon}
        {label}
      </div>
      <p className="mt-1 text-3xl font-semibold tabular-nums" data-testid={testId}>
        {value}
      </p>
    </div>
  );
}

export function TourSummaryView({
  summary,
  onContinue,
  onFinish,
}: {
  summary: TourSummary;
  onContinue: () => void;
  onFinish: () => void;
}) {
  return (
    <div className="space-y-5" data-testid="tour-summary">
      <div className="grid grid-cols-2 gap-3">
        <Stat icon={<CheckCircle2 className="size-4 text-success" aria-hidden />} label="Doğrulanan lot" value={summary.verified} testId="summary-verified" />
        <Stat icon={<CalendarCheck className="size-4 text-primary" aria-hidden />} label="Girilen tarih" value={summary.dated} testId="summary-dated" />
        <Stat icon={<PackagePlus className="size-4" aria-hidden />} label="Eklenen lot" value={summary.added} testId="summary-added" />
        <Stat
          icon={<CalendarX className="size-4 text-warning-foreground dark:text-warning" aria-hidden />}
          label="Tarihi eksik (turda)"
          value={summary.undatedVisited}
          testId="summary-undated"
        />
      </div>

      <p className="text-sm text-muted-foreground">
        Hanenin tamamında tarihi eksik <strong className="text-foreground">{summary.undatedAll}</strong> lot var.
      </p>

      {summary.locations.length > 0 ? (
        <section>
          <h2 className="mb-2 text-sm font-semibold text-muted-foreground">Bakılan konumlar</h2>
          <ul className="divide-y rounded-2xl border bg-card">
            {summary.locations.map((l) => (
              <li key={l.locationId} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                <span className="font-medium">{l.name}</span>
                <span className="text-right text-muted-foreground tabular-nums">
                  {l.verified}/{l.total} doğrulandı
                  {l.undated ? <span className="block text-warning-foreground dark:text-warning">{l.undated} tarihsiz</span> : null}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <p className="text-sm text-muted-foreground">Bu turda henüz bir konuma bakılmadı.</p>
      )}

      <div className="flex gap-2">
        <button type="button" onClick={onContinue} className="flex min-h-12 flex-1 items-center justify-center rounded-xl border bg-background font-medium hover:bg-muted">
          Tura devam et
        </button>
        <button
          type="button"
          onClick={onFinish}
          data-testid="finish-tour"
          className="flex min-h-12 flex-1 items-center justify-center rounded-xl bg-primary font-semibold text-primary-foreground"
        >
          Turu bitir
        </button>
      </div>
    </div>
  );
}
