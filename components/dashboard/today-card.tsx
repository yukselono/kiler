/** Pano: "Bugün" kartı. İlk işler açık durur; kalanlar ve bu haftanın kontrolleri tek dokunuşla açılır. */
import Link from "next/link";
import { CheckDoneButton } from "@/components/inventory/lot-actions";
import { Button } from "@/components/ui/button";
import type { TodoItem } from "@/lib/dashboard/today";
import { cn } from "@/lib/utils";
import { CardHead, PanoCard } from "./pano-card";

const SHOWN = 4;

function Row({ item, writable }: { item: TodoItem; writable: boolean }) {
  const a = item.action;
  return (
    <li className="flex min-h-16 items-center justify-between gap-3 py-2.5">
      <span className="min-w-0">
        <span className="block leading-snug font-medium break-words">{item.title}</span>
        <span className={cn("block text-sm", item.late ? "text-destructive" : "text-muted-foreground")}>{item.note}</span>
      </span>
      {a.type === "link" ? (
        <Button asChild variant="secondary" className="h-12 rounded-lg px-4 text-base">
          <Link href={a.href} aria-label={`${a.label}: ${item.title}`}>
            {a.label}
          </Link>
        </Button>
      ) : writable ? (
        <CheckDoneButton checkId={a.checkId} label={a.label} subject={item.title} />
      ) : null}
    </li>
  );
}

export function TodayCard({ due, upcoming, writable, className }: { due: TodoItem[]; upcoming: TodoItem[]; writable: boolean; className?: string }) {
  const shown = due.slice(0, SHOWN);
  const rest = due.slice(SHOWN);
  const more = [...rest, ...upcoming];
  return (
    <PanoCard id="kontroller" labelledBy="bugun" className={className}>
      <CardHead id="bugun" title="Bugün" action={due.length ? <span className="text-sm text-muted-foreground">{due.length} iş</span> : null} />
      {shown.length ? (
        <ul className="divide-y">
          {shown.map((i) => (
            <Row key={i.key} item={i} writable={writable} />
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
              <Row key={i.key} item={i} writable={writable} />
            ))}
          </ul>
        </details>
      ) : null}
    </PanoCard>
  );
}
