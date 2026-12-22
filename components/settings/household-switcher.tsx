"use client";

import { Check, Home } from "lucide-react";
import { switchHouseholdAction } from "@/app/(app)/ayarlar/actions";
import { roleLabel } from "@/lib/i18n/tr";
import { cn } from "@/lib/utils";
import { useAction } from "@/components/app/use-action";

export interface HouseholdOption {
  id: string;
  name: string;
  role: keyof typeof roleLabel;
}

/** Birden çok haneye üye olan kullanıcı için etkin hane seçimi. */
export function HouseholdSwitcher({ households, currentId }: { households: HouseholdOption[]; currentId: string }) {
  const { pending, run } = useAction();
  return (
    <div role="radiogroup" aria-label="Etkin hane" aria-busy={pending} className="overflow-hidden rounded-[1.375rem] bg-card dark:border">
      {households.map((h, i) => {
        const active = h.id === currentId;
        return (
          <button
            key={h.id}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={pending}
            onClick={() => {
              if (active) return;
              run(() => switchHouseholdAction(h.id), { success: `Etkin hane: ${h.name}` });
            }}
            className={cn(
              // Kapsayıcı overflow-hidden: odak çerçevesi içeride çizilir.
              "flex min-h-16 w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-muted focus-visible:-outline-offset-2 disabled:opacity-60",
              i > 0 && "border-t",
            )}
          >
            <span
              className={cn(
                "flex size-10 shrink-0 items-center justify-center rounded-xl",
                active ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
              )}
            >
              <Home className="size-5" aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{h.name}</span>
              <span className="block text-sm text-muted-foreground">{roleLabel[h.role]}</span>
            </span>
            {active ? <Check className="size-5 text-primary" aria-label="Etkin" /> : null}
          </button>
        );
      })}
    </div>
  );
}
