/**
 * Pano: tarih çizelgesi (SPEC §5.21). Her satır bir lot: bugünden son tarihine uzanan çubuk, koyu bölümü tüketme zamanı.
 * Altında tüketilecek ve yenilenecekler, sonra sıradakiler; geniş ekranda bunlar yandaki kart olur (`panoLayout`).
 * Bilgi yalnızca renkle verilmez: tarih ve öneri yazıyla da durur.
 */
import Link from "next/link";
import { formatLotDate, MONTHS_LONG_TR, parseIso } from "@/lib/dates";
import { CONSUME_ROWS, NEXT_ROWS, type PanoLayout, TIMELINE_ROWS } from "@/lib/dashboard/pano-layout";
import { SOON_DAYS, splitTimeline, timelineScale, type TimelineScale } from "@/lib/dashboard/timeline";
import { formatNumber } from "@/lib/i18n/tr";
import { remainingText } from "@/lib/inventory/status";
import type { Dashboard } from "@/lib/services/dashboard";
import { cn } from "@/lib/utils";
import { swipeGutter } from "@/lib/swipe";
import { SwipeLot } from "@/components/inventory/swipe-lot";
import { AddToListButton } from "./add-to-list-button";
import { CardHead, ownCardFromMd, PanoCard } from "./pano-card";

type Entry = Dashboard["timeline"][number];

const monthText = (iso: string) => {
  const { y, m } = parseIso(iso);
  return `${MONTHS_LONG_TR[m - 1]} ${y}`;
};
/** Telefonda alt başlık, geniş ekranda kartın başlığı */
const cardTitle = "font-semibold md:mb-2 md:text-[1.1875rem] md:leading-7 md:tracking-tight";

const amount = (e: Entry) => `${formatNumber(e.quantity, 2)} ${e.unit}`;

function Row({ e, scale, className }: { e: Entry; scale: TimelineScale; className?: string }) {
  const start = scale.at(e.start);
  const end = Math.max(scale.at(e.expiry), 1.5);
  return (
    <li className={className}>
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

export function DateTimeline({ entries, today, writable, layout }: { entries: Entry[]; today: string; writable: boolean; layout: PanoLayout }) {
  if (!entries.length) return null;
  const scale = timelineScale(today, entries.map((e) => e.expiry));
  const { due, next } = splitTimeline(entries);
  // Geniş ekranda çizelge yandaki kartlar kadar uzar: fazladan satırlar telefonda "… kayıt daha"nın içindedir
  const wide = Math.max(layout.rows, TIMELINE_ROWS);
  const rest = entries.slice(TIMELINE_ROWS);
  const restWide = entries.length - wide;
  const moreDue = due.slice(CONSUME_ROWS);
  return (
    <PanoCard labelledBy="cizelge" className="md:contents">
      <div data-testid="date-timeline" className={cn(ownCardFromMd, "md:[grid-area:chart]")}>
        <CardHead id="cizelge" title="Tarih çizelgesi" action={<span className="text-sm text-muted-foreground">{entries.length} kayıt</span>} />
        <div className="relative h-6 shrink-0 border-b text-sm text-muted-foreground" aria-hidden>
          <span className="absolute left-0">Bugün</span>
          {scale.ticks.map((t) => (
            <span key={t.at} className="absolute -translate-x-1/2 tabular-nums" style={{ left: `${t.at}%` }}>
              {t.label}
            </span>
          ))}
        </div>
        <ul className="md:flex md:flex-1 md:flex-col md:justify-between">
          {entries.slice(0, wide).map((e, i) => (
            <Row key={e.lotId} e={e} scale={scale} className={i >= TIMELINE_ROWS ? "max-md:hidden" : undefined} />
          ))}
        </ul>
        {rest.length ? (
          <details className={restWide > 0 ? undefined : "md:hidden"}>
            <summary className="flex min-h-12 cursor-pointer items-center font-medium text-primary">
              <span className="md:hidden">{rest.length} kayıt daha</span>
              <span className="max-md:hidden">{restWide} kayıt daha</span>
            </summary>
            <ul>
              {rest.map((e, i) => (
                <Row key={e.lotId} e={e} scale={scale} className={i < wide - TIMELINE_ROWS ? "md:hidden" : undefined} />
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
        <div className={cn("mt-4 border-t pt-4 md:mt-0 md:border-t-0", ownCardFromMd, "md:[grid-area:next]")} data-testid="timeline-next">
        {due.length ? (
          <>
            <h3 className={cardTitle}>Tüketin ve yenileyin</h3>
            <ul className="divide-y">
              {due.slice(0, CONSUME_ROWS).map((e) => (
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
          <div className={cn(due.length > 0 && "mt-3", "md:flex md:flex-1 md:flex-col", !layout.next && "md:hidden")}>
            <h3 className={cardTitle}>{due.length ? "Sıradakiler" : "Şimdilik acele yok, sıradakiler"}</h3>
            <ul className="mt-1 flex flex-col gap-1.5 md:mt-0 md:flex-1 md:gap-0 md:divide-y">
              {next.slice(0, Math.max(layout.next, NEXT_ROWS)).map((e, i) => (
                <li key={e.lotId} className={cn("flex items-baseline justify-between gap-3 md:min-h-12 md:shrink-0 md:grow md:items-center md:py-2", i >= NEXT_ROWS && "max-md:hidden")}>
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
