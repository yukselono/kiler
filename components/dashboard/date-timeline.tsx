/**
 * Pano: tarih çizelgesi (SPEC §5.21). Her satır bir lot: bugünden son tarihine uzanan çubuk, koyu bölümü tüketme zamanı.
 * Altında tüketilecek ve yenilenecekler, sonra sıradakiler. Bilgi yalnızca renkle verilmez: tarih ve öneri yazıyla da durur.
 */
import Link from "next/link";
import { formatLotDate, MONTHS_LONG_TR, parseIso } from "@/lib/dates";
import { timelineScale, type TimelineScale } from "@/lib/dashboard/timeline";
import { formatNumber } from "@/lib/i18n/tr";
import { remainingText } from "@/lib/inventory/status";
import type { Dashboard } from "@/lib/services/dashboard";
import { cn } from "@/lib/utils";
import { swipeGutter } from "@/lib/swipe";
import { SwipeLot } from "@/components/inventory/swipe-lot";
import { AddToListButton } from "./add-to-list-button";
import { CardHead, PanoCard } from "./pano-card";

type Entry = Dashboard["timeline"][number];

const SOON_DAYS = 30;
const SHOWN = 5;
const SHOWN_DUE = 4;

const monthText = (iso: string) => {
  const { y, m } = parseIso(iso);
  return `${MONTHS_LONG_TR[m - 1]} ${y}`;
};
const amount = (e: Entry) => `${formatNumber(e.quantity, 2)} ${e.unit}`;

function Row({ e, scale }: { e: Entry; scale: TimelineScale }) {
  const start = scale.at(e.start);
  const end = Math.max(scale.at(e.expiry), 1.5);
  return (
    <li>
      <Link href={`/envanter/${e.lotId}`} className="block py-2.5" data-testid="timeline-row">
        <span className="flex items-baseline justify-between gap-3">
          <span className="min-w-0 leading-snug break-words">
            <span className="font-medium">{e.title}</span> <span className="text-sm whitespace-nowrap text-muted-foreground">{amount(e)}</span>
          </span>
          <span className="shrink-0 text-sm tabular-nums">{formatLotDate(e.expiry, e.datePrecision)}</span>
        </span>
        <span className="relative mt-2 block h-2 rounded-full bg-muted" aria-hidden>
          <span className="absolute inset-y-0 left-0 rounded-full bg-primary/30" style={{ width: `${end}%` }} />
          {start < end ? (
            <span className={cn("absolute inset-y-0 rounded-full", e.due ? "bg-warning" : "bg-primary")} style={{ left: `${start}%`, width: `${end - start}%` }} />
          ) : null}
        </span>
      </Link>
    </li>
  );
}

function dueNote(e: Entry): string {
  if (e.kind === "replace") return "Yenisini alın";
  if (e.tooMany) return "Normal hızla yetişmez; sık kullanın ya da bağışlayın";
  return "Kullanmaya başlayın";
}

function DueRow({ e, writable }: { e: Entry; writable: boolean }) {
  return (
    <SwipeLot
      lotId={e.lotId}
      title={e.title}
      status={e.status}
      amount={amount(e)}
      disabled={!writable}
      contentClassName={cn("flex min-h-16 items-center justify-between gap-3 py-2.5", swipeGutter)}
      data-testid="timeline-due"
    >
      <Link href={`/envanter/${e.lotId}`} className="block min-h-11 min-w-0">
        <span className="block leading-snug font-medium break-words">{e.title}</span>
        <span className="block text-sm text-muted-foreground">
          {amount(e)}
          {e.locationName ? ` · ${e.locationName}` : ""}
        </span>
        <span className={cn("block text-sm", e.daysLeft <= SOON_DAYS && "font-medium")}>
          {dueNote(e)} · <span className="whitespace-nowrap">{e.daysLeft === 0 ? "bugün son gün" : `${remainingText(e.daysLeft)} kaldı`}</span>
        </span>
      </Link>
      {/* Yetişmeyecek ürünün yenisi önerilmez */}
      {writable && !e.tooMany ? <AddToListButton title={e.title} item={{ catalogItemId: e.catalogItemId, quantity: e.quantity, unit: e.unit }} /> : null}
    </SwipeLot>
  );
}

export function DateTimeline({ entries, today, writable, className }: { entries: Entry[]; today: string; writable: boolean; className?: string }) {
  if (!entries.length) return null;
  const scale = timelineScale(today, entries.map((e) => e.expiry));
  // Son 30 gün, "Gördüm" denmiş olsa da burada kalır
  const soon = (e: Entry) => e.daysLeft <= SOON_DAYS;
  const due = entries.filter((e) => soon(e) || (e.due && !e.hidden));
  const next = entries
    .filter((e) => !e.due && !soon(e))
    .sort((a, b) => a.start.localeCompare(b.start))
    .slice(0, 3);
  const rest = entries.slice(SHOWN);
  const moreDue = due.slice(SHOWN_DUE);
  return (
    <PanoCard labelledBy="cizelge" className={className}>
      <CardHead id="cizelge" title="Tarih çizelgesi" action={<span className="text-sm text-muted-foreground">{entries.length} kayıt</span>} />
      <div data-testid="date-timeline">
        <div className="relative h-6 border-b text-sm text-muted-foreground" aria-hidden>
          <span className="absolute left-0">Bugün</span>
          {scale.ticks.map((t) => (
            <span key={t.at} className="absolute -translate-x-1/2 tabular-nums" style={{ left: `${t.at}%` }}>
              {t.label}
            </span>
          ))}
        </div>
        <ul>
          {entries.slice(0, SHOWN).map((e) => (
            <Row key={e.lotId} e={e} scale={scale} />
          ))}
        </ul>
        {rest.length ? (
          <details>
            <summary className="flex min-h-12 cursor-pointer items-center font-medium text-primary">{rest.length} kayıt daha</summary>
            <ul>
              {rest.map((e) => (
                <Row key={e.lotId} e={e} scale={scale} />
              ))}
            </ul>
          </details>
        ) : null}
        <p className="flex flex-wrap gap-x-4 gap-y-1 pt-1 text-sm text-muted-foreground" aria-hidden>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-5 rounded-full bg-primary/30" /> Bekleyebilir
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-5 rounded-full bg-primary" /> Tüketme zamanı
          </span>
          {entries.some((e) => e.due) ? (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-5 rounded-full bg-warning" /> Şimdi
            </span>
          ) : null}
        </p>
      </div>

      {due.length || next.length ? (
        <div className="mt-4 border-t pt-4">
        {due.length ? (
          <>
            <h3 className="font-semibold">Tüketin ve yenileyin</h3>
            <ul className="divide-y">
              {due.slice(0, SHOWN_DUE).map((e) => (
                <DueRow key={e.lotId} e={e} writable={writable} />
              ))}
            </ul>
            {moreDue.length ? (
              <details>
                <summary className="flex min-h-12 cursor-pointer items-center font-medium text-primary">{moreDue.length} ürün daha</summary>
                <ul className="divide-y">
                  {moreDue.map((e) => (
                    <DueRow key={e.lotId} e={e} writable={writable} />
                  ))}
                </ul>
              </details>
            ) : null}
          </>
        ) : null}
        {next.length ? (
          <div className={cn(due.length > 0 && "mt-3")}>
            <h3 className="font-semibold">{due.length ? "Sıradakiler" : "Şimdilik acele yok, sıradakiler"}</h3>
            <ul className="mt-1 space-y-1.5">
              {next.map((e) => (
                <li key={e.lotId} className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 break-words">
                    {e.title} <span className="text-sm whitespace-nowrap text-muted-foreground">{amount(e)}</span>
                  </span>
                  <span className="shrink-0 text-sm text-muted-foreground">{monthText(e.start)}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        </div>
      ) : null}
    </PanoCard>
  );
}
