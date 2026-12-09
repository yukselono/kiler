"use client";

/** Aranabilir katalog kalemi listesi (barkodla eklenen ürünü bir kalemle eşlemek için). */
import { Check, Search } from "lucide-react";
import { useMemo, useState } from "react";
import type { OfflineCatalogItem } from "@/lib/offline/db";
import { filterCatalog } from "@/lib/offline/suggest";
import { cn } from "@/lib/utils";

const MAX_RESULTS = 60;

export function CatalogSearch({
  catalog,
  suggestions,
  value,
  onChange,
}: {
  catalog: readonly OfflineCatalogItem[];
  suggestions: readonly OfflineCatalogItem[];
  value: string | null;
  onChange: (item: OfflineCatalogItem) => void;
}) {
  const [query, setQuery] = useState("");
  const results = useMemo(() => filterCatalog(catalog, query).slice(0, MAX_RESULTS), [catalog, query]);
  const showSuggestions = !query && suggestions.length > 0;

  const row = (c: OfflineCatalogItem, testId = "catalog-option") => (
    <li key={`${testId}-${c.id}`}>
      <button
        type="button"
        onClick={() => onChange(c)}
        aria-pressed={value === c.id}
        data-testid={testId}
        className={cn(
          "flex min-h-12 w-full items-center gap-3 rounded-xl border px-3 py-2 text-left",
          value === c.id ? "border-primary bg-primary/10" : "bg-background hover:bg-muted",
        )}
      >
        <span className="min-w-0 flex-1">
          <span className="block text-sm leading-snug font-medium">{c.name}</span>
          <span className="block text-xs text-muted-foreground">
            {c.category}
            {c.unit === "kcal" ? "" : ` · ${c.unit}`}
          </span>
        </span>
        {value === c.id ? <Check className="size-5 shrink-0 text-primary" aria-hidden /> : null}
      </button>
    </li>
  );

  return (
    <div className="space-y-3">
      <label className="relative block">
        <span className="sr-only">Kalem ara</span>
        <Search className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Kalem ara: su, konserve, pil…"
          data-testid="catalog-search"
          className="h-12 w-full rounded-xl border bg-background pr-3 pl-10 text-base"
        />
      </label>
      {showSuggestions ? (
        <div>
          <p className="mb-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">Öneriler</p>
          <ul className="space-y-1.5">{suggestions.map((c) => row(c, "catalog-suggestion"))}</ul>
        </div>
      ) : null}
      <ul className="max-h-[45dvh] space-y-1.5 overflow-y-auto overscroll-contain" aria-label="Katalog kalemleri">
        {results.map((c) => row(c))}
        {results.length === 0 ? <li className="p-3 text-sm text-muted-foreground">Eşleşen kalem yok.</li> : null}
      </ul>
    </div>
  );
}
