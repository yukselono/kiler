/** Pano: "Bugün" kartı. İlk işler açık durur; kalanlar ve bu haftanın kontrolleri tek dokunuşla açılır. */
import type { TodoItem } from "@/lib/dashboard/today";
import { cn } from "@/lib/utils";
import { CardHead, PanoCard } from "./pano-card";
import { TodayRow } from "./today-row";

const SHOWN = 4;

export function TodayCard({ due, upcoming, writable, className }: { due: TodoItem[]; upcoming: TodoItem[]; writable: boolean; className?: string }) {
  const shown = due.slice(0, SHOWN);
  const rest = due.slice(SHOWN);
  const more = [...rest, ...upcoming];
  return (
    <PanoCard id="kontroller" labelledBy="bugun" className={cn("md:flex md:flex-col", className)}>
      <CardHead id="bugun" title="Bugün" action={due.length ? <span className="text-sm text-muted-foreground">{due.length} iş</span> : null} />
      {shown.length ? (
        // Yandaki kart daha uzunsa satırlar kartı eşit doldurur
        <ul className="divide-y md:flex md:grow md:flex-col md:*:shrink-0 md:*:grow md:*:content-center">
          {shown.map((i) => (
            <TodayRow key={i.key} item={i} writable={writable} />
          ))}
        </ul>
      ) : (
        <p className="text-muted-foreground">Bugün yapılacak iş yok.</p>
      )}
      {more.length ? (
        <details className="group border-t">
          <summary className="flex min-h-12 cursor-pointer items-center font-medium text-primary">
            {rest.length ? `${rest.length} iş daha${upcoming.length ? `, bu hafta ${upcoming.length} kontrol` : ""}` : `Bu hafta ${upcoming.length} kontrol`}
          </summary>
          <ul className="divide-y">
            {more.map((i) => (
              <TodayRow key={i.key} item={i} writable={writable} />
            ))}
          </ul>
        </details>
      ) : null}
    </PanoCard>
  );
}
