import { ChevronRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/app/page-header";
import { SearchBox } from "@/components/search/search-box";
import { requireMember } from "@/lib/dal";
import { todayInTz } from "@/lib/dates";
import { db } from "@/lib/db/client";
import { SEARCH_MIN_LENGTH, searchHousehold } from "@/lib/services/search";

export const metadata: Metadata = { title: "Ara" };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function SearchPage({ searchParams }: PageProps<"/ara">) {
  const ctx = await requireMember("/ara");
  const q = one((await searchParams).q).trim().slice(0, 100);
  const groups = await searchHousehold(db, ctx.householdId, q, todayInTz(ctx.household.timezone));

  return (
    <div className="space-y-4">
      <PageHeader title="Ara" />
      <SearchBox key={ctx.householdId} initial={q} />
      {q.length < SEARCH_MIN_LENGTH ? (
        <p className="text-sm text-muted-foreground">Stokta, katalogda, konumlarda, alışveriş listesinde, siparişlerde ve sayfalarda arar.</p>
      ) : groups.length === 0 ? (
        <p className="rounded-2xl border bg-card p-4 text-sm" data-testid="search-empty">
          “{q}” için sonuç yok. Farklı ya da daha kısa bir sözcük deneyin.
        </p>
      ) : (
        groups.map((g) => (
          <section key={g.id} aria-labelledby={`ara-${g.id}`} className="space-y-2" data-testid={`search-group-${g.id}`}>
            <h2 id={`ara-${g.id}`} className="text-sm font-semibold text-muted-foreground">
              {g.title}
            </h2>
            <ul className="divide-y rounded-2xl border bg-card">
              {g.hits.map((h) => (
                <li key={h.key}>
                  <Link href={h.href} className="flex min-h-14 items-center gap-3 px-4 py-2 transition-colors hover:bg-muted">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{h.title}</span>
                      {h.detail ? <span className="block truncate text-sm text-muted-foreground">{h.detail}</span> : null}
                    </span>
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
            {g.more ? <p className="px-1 text-xs text-muted-foreground">ve {g.more} sonuç daha: aramayı daraltın.</p> : null}
          </section>
        ))
      )}
    </div>
  );
}
