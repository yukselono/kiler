import { ArrowRightLeft, ChevronRight, Pencil, Plus, Utensils } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/app/page-header";
import { ACTIVITY_KINDS, type ActivityKind, activityKindLabel, groupActivity } from "@/lib/activity/describe";
import { requireMember } from "@/lib/dal";
import { addDays, formatDateTr, todayInTz } from "@/lib/dates";
import { db } from "@/lib/db/client";
import { cn } from "@/lib/utils";
import { activityMembers, listActivity } from "@/lib/services/activity";

export const metadata: Metadata = { title: "Son hareketler" };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? null;

const kindIcon = { ekleme: Plus, tuketim: Utensils, tasima: ArrowRightLeft, guncelleme: Pencil } satisfies Record<ActivityKind, unknown>;

/** Bir grupta adları tek tek yazılan en fazla ürün */
const GROUP_PREVIEW = 6;

export default async function ActivityPage({ searchParams }: PageProps<"/hareketler">) {
  const ctx = await requireMember("/hareketler");
  const sp = await searchParams;
  const tz = ctx.household.timezone;
  const rawKind = one(sp.tur);
  const kind = (ACTIVITY_KINDS as readonly string[]).includes(rawKind ?? "") ? (rawKind as ActivityKind) : null;
  const members = await activityMembers(db, ctx.householdId);
  const rawUser = one(sp.kisi);
  const userId = members.some((m) => m.id === rawUser) ? rawUser : null;
  const before = Number(one(sp.once)) || null;
  const page = await listActivity(db, ctx.householdId, { kind, userId, before });
  const groups = groupActivity(page.entries);

  const today = todayInTz(tz);
  const yesterday = addDays(today, -1);
  const dayOf = (d: Date) => todayInTz(tz, d);
  const dayLabel = (iso: string) => (iso === today ? "Bugün" : iso === yesterday ? "Dün" : formatDateTr(iso));
  const time = (d: Date) => d.toLocaleTimeString("tr-TR", { timeZone: tz, hour: "2-digit", minute: "2-digit" });
  const days = new Map<string, typeof groups>();
  for (const g of groups) days.set(dayOf(g.at), [...(days.get(dayOf(g.at)) ?? []), g]);

  const href = (patch: Record<string, string | null>) => {
    const p = new URLSearchParams();
    const next = { tur: kind, kisi: userId, ...patch };
    for (const [k, v] of Object.entries(next)) if (v) p.set(k, v);
    const s = p.toString();
    return s ? `/hareketler?${s}` : "/hareketler";
  };
  const chip = (active: boolean) =>
    cn(
      "inline-flex min-h-11 items-center rounded-full border px-4 text-sm transition-colors",
      active ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted",
    );

  return (
    <div className="space-y-4">
      <PageHeader title="Son hareketler" description="Kim neyi ekledi, tüketti ya da taşıdı." />

      <nav aria-label="Hareket türü" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
        <Link href={href({ tur: null, once: null })} className={chip(!kind)} aria-current={!kind ? "page" : undefined}>
          Tümü
        </Link>
        {ACTIVITY_KINDS.map((k) => (
          <Link key={k} href={href({ tur: k, once: null })} className={chip(kind === k)} aria-current={kind === k ? "page" : undefined}>
            {activityKindLabel[k]}
          </Link>
        ))}
      </nav>
      {members.length > 1 ? (
        <nav aria-label="Kişi" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
          <Link href={href({ kisi: null, once: null })} className={chip(!userId)} aria-current={!userId ? "page" : undefined}>
            Herkes
          </Link>
          {members.map((m) => (
            <Link key={m.id} href={href({ kisi: m.id, once: null })} className={chip(userId === m.id)} aria-current={userId === m.id ? "page" : undefined}>
              {m.label}
            </Link>
          ))}
        </nav>
      ) : null}

      {groups.length === 0 ? (
        <p className="rounded-2xl border border-dashed p-6 text-center text-sm text-muted-foreground" data-testid="activity-empty">
          {before ? "Daha eski hareket yok." : kind || userId ? "Bu süzgece uyan hareket yok." : "Henüz hareket yok. Stoğa ürün eklendikçe burada görünür."}
        </p>
      ) : (
        [...days.entries()].map(([day, list]) => (
          <section key={day} aria-labelledby={`gun-${day}`} className="space-y-2">
            <h2 id={`gun-${day}`} className="text-sm font-semibold text-muted-foreground">
              {dayLabel(day)}
            </h2>
            <ol className="divide-y rounded-2xl border bg-card" data-testid="activity-list">
              {list.map((g) => {
                const Icon = kindIcon[g.kind];
                const first = g.entries[0];
                const many = g.entries.length > 1;
                return (
                  <li key={g.id} className="flex gap-3 px-4 py-3" data-testid="activity-row">
                    <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
                      <Icon className="size-4" aria-hidden />
                    </span>
                    <div className="min-w-0 flex-1 space-y-1">
                      {many ? (
                        <>
                          <p>
                            <span className="font-medium">{g.entries.length} ürün</span> {first.verb}
                            {g.kind === "tasima" ? <span className="text-muted-foreground"> → {first.detail.split(" → ").at(-1)}</span> : null}
                          </p>
                          <ul className="space-y-0.5 text-sm">
                            {g.entries.slice(0, GROUP_PREVIEW).map((e) => (
                              <li key={e.id} className="truncate">
                                {e.href ? (
                                  <Link href={e.href} className="underline-offset-2 hover:underline">
                                    {e.title}
                                  </Link>
                                ) : (
                                  e.title
                                )}
                                {e.detail && g.kind !== "tasima" ? <span className="text-muted-foreground"> · {e.detail}</span> : null}
                              </li>
                            ))}
                            {g.entries.length > GROUP_PREVIEW ? (
                              <li className="text-muted-foreground">ve {g.entries.length - GROUP_PREVIEW} ürün daha</li>
                            ) : null}
                          </ul>
                        </>
                      ) : (
                        <>
                          <p>
                            {first.href ? (
                              <Link href={first.href} className="font-medium underline-offset-2 hover:underline">
                                {first.title}
                              </Link>
                            ) : (
                              <span className="font-medium">{first.title}</span>
                            )}{" "}
                            {first.verb}
                          </p>
                          {first.detail ? <p className="text-sm text-muted-foreground">{first.detail}</p> : null}
                        </>
                      )}
                      <p className="text-xs text-muted-foreground">
                        {g.who} · <time dateTime={g.at.toISOString()}>{time(g.at)}</time>
                      </p>
                    </div>
                  </li>
                );
              })}
            </ol>
          </section>
        ))
      )}

      {page.nextBefore ? (
        <Link
          href={href({ once: String(page.nextBefore) })}
          className="flex min-h-12 items-center justify-center gap-1 rounded-xl border bg-card text-sm font-medium hover:bg-muted"
          data-testid="activity-more"
        >
          Daha eski hareketler <ChevronRight className="size-4" aria-hidden />
        </Link>
      ) : null}
    </div>
  );
}
