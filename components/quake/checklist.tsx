"use client";

import { Check, MessageSquare, Phone } from "lucide-react";
import Link from "next/link";
import { useSyncExternalStore } from "react";
import { telHref } from "@/lib/family-card/types";
import type { QuakeStep } from "@/lib/quake/checklist";
import { cn } from "@/lib/utils";

/** İşaretler yalnızca bu cihazda (localStorage), depreme göre ayrı tutulur. */
const EVENT = "kiler-deprem-liste";

function subscribe(cb: () => void) {
  window.addEventListener("storage", cb);
  window.addEventListener(EVENT, cb);
  return () => {
    window.removeEventListener("storage", cb);
    window.removeEventListener(EVENT, cb);
  };
}

function useDone(key: string): [Set<string>, (id: string) => void] {
  const raw = useSyncExternalStore(
    subscribe,
    () => {
      try {
        return localStorage.getItem(key) ?? "";
      } catch {
        return "";
      }
    },
    () => "",
  );
  const done = new Set(raw ? raw.split(",") : []);
  const toggle = (id: string) => {
    const next = new Set(done);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    try {
      localStorage.setItem(key, [...next].join(","));
    } catch {
      /* gizli pencere: işaret tutulmaz */
    }
    window.dispatchEvent(new Event(EVENT));
  };
  return [done, toggle];
}

export function QuakeChecklist({ steps, storageKey }: { steps: QuakeStep[]; storageKey: string }) {
  const [done, toggle] = useDone(storageKey);
  const count = steps.filter((s) => done.has(s.id)).length;
  return (
    <div className="space-y-2">
      <p className="text-sm text-muted-foreground" aria-live="polite">
        {count} / {steps.length} adım tamam
      </p>
      <ol className="space-y-2" data-testid="quake-checklist">
        {steps.map((s) => {
          const on = done.has(s.id);
          return (
            <li key={s.id} className={cn("rounded-xl border bg-card p-3", on && "border-primary/40 bg-primary/5")}>
              <div className="flex items-start gap-3">
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={on}
                  aria-label={s.title}
                  onClick={() => toggle(s.id)}
                  className={cn(
                    "mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full border-2",
                    on ? "border-primary bg-primary text-primary-foreground" : "border-muted-foreground/40",
                  )}
                  data-testid="quake-step"
                >
                  {on ? <Check className="size-4" aria-hidden /> : null}
                </button>
                <div className="min-w-0 flex-1 space-y-1.5">
                  <p className={cn("font-medium", on && "text-muted-foreground line-through")}>{s.title}</p>
                  <p className="text-sm text-muted-foreground">{s.text}</p>
                  {s.facts.length ? (
                    <dl className="space-y-1 text-sm">
                      {s.facts.map((f) => {
                        const tel = f.phone ? telHref(f.phone) : null;
                        return (
                          <div key={f.label} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <dt className="text-muted-foreground">{f.label}:</dt>
                            <dd className={cn("font-medium", !f.value && "font-normal italic text-muted-foreground")}>
                              {f.value ?? f.missing}
                            </dd>
                            {tel ? (
                              <dd className="flex gap-1">
                                <a href={tel} className="inline-flex min-h-9 items-center gap-1 rounded-lg border px-2 text-primary hover:bg-muted">
                                  <Phone className="size-3.5" aria-hidden /> Ara
                                </a>
                                <a
                                  href={tel.replace(/^tel:/, "sms:")}
                                  className="inline-flex min-h-9 items-center gap-1 rounded-lg border px-2 text-primary hover:bg-muted"
                                >
                                  <MessageSquare className="size-3.5" aria-hidden /> SMS
                                </a>
                              </dd>
                            ) : null}
                          </div>
                        );
                      })}
                    </dl>
                  ) : null}
                  {s.link ? (
                    <Link href={s.link.href} className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline-offset-2 hover:underline">
                      {s.link.label} →
                    </Link>
                  ) : null}
                </div>
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
