"use client";

/** Plandaki eksik kapandığı halde listede kalan satırlar (SPEC §5.6). */
import { ListChecks } from "lucide-react";
import { applyListFitsAction, undoListFitsAction } from "@/app/(app)/liste/actions";
import { useAction } from "@/components/app/use-action";
import { Button } from "@/components/ui/button";
import { formatNumber } from "@/lib/i18n/tr";
import type { ListFit } from "@/lib/services/list-fit";

export function ListFitCard({ fits }: { fits: ListFit[] }) {
  const { pending, run } = useAction();
  if (!fits.length) return null;
  const amount = (n: number, unit: string) => `${formatNumber(n, 2)} ${unit}`;

  function apply() {
    void run(() => applyListFitsAction(), {
      success: "Liste plana göre güncellendi.",
      undo: (u) => ({ action: () => undoListFitsAction(u), success: "Liste eski haline döndü." }),
    });
  }

  return (
    <section aria-labelledby="liste-uyum" className="mb-5 rounded-[1.375rem] bg-card p-4 lg:p-6 dark:border" data-testid="list-fit">
      <h2 id="liste-uyum" className="text-[1.1875rem] leading-tight font-semibold tracking-tight">
        Listede fazlası var
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">Stoğunuza göre plan için bu kadarı gerekmiyor.</p>
      <ul className="mt-2 divide-y">
        {fits.map((f) => (
          <li key={f.id} className="flex items-baseline justify-between gap-3 py-2.5">
            <span className="min-w-0 leading-snug font-medium break-words">{f.title}</span>
            <span className="shrink-0 text-right text-sm tabular-nums">
              {f.needed > 0 ? `${amount(f.quantity, f.unit)} → ${amount(f.needed, f.unit)}` : `${amount(f.quantity, f.unit)} → gerekmiyor`}
            </span>
          </li>
        ))}
      </ul>
      <Button variant="outline" className="mt-2 h-12 w-full sm:w-auto" disabled={pending} onClick={apply}>
        <ListChecks /> Listeyi güncelle
      </Button>
    </section>
  );
}
