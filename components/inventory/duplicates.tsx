"use client";

/** Aynı ürünün ayrı kayıtları: tek dokunuşla birleştirme (SPEC §5.4). */
import { ChevronDown, Layers } from "lucide-react";
import { mergeDuplicatesAction, undoMergeAction } from "@/app/(app)/envanter/actions";
import { useAction } from "@/components/app/use-action";
import { Button } from "@/components/ui/button";

export interface DuplicateSummary {
  id: string;
  title: string;
  /** "4 kayıt → 24 kutu" */
  amount: string;
  /** Fişte yazan ad: aynı kalemin farklı ürünleri ayırt edilsin */
  receipt: string | null;
  /** "Kiler · Kas 2027" */
  where: string;
  /** Bu tarihe katılacak tarihsiz kayıt sayısı */
  undated: number;
}

export function DuplicatesCard({ groups }: { groups: DuplicateSummary[] }) {
  const { pending, run } = useAction();
  if (!groups.length) return null;

  function merge() {
    void run(() => mergeDuplicatesAction(), {
      success: (r) => (r.products ? `${r.products} ürün tek kayda indi.` : "Birleştirilecek kayıt kalmadı."),
      undo: (r) => (r.products ? { action: () => undoMergeAction(r.prev), success: "Kayıtlar yeniden ayrıldı." } : undefined),
    });
  }

  return (
    <details className="group rounded-[1.375rem] bg-card dark:border" data-testid="duplicates">
      <summary className="flex min-h-16 cursor-pointer list-none items-center gap-3 rounded-[1.375rem] px-4 py-2.5 hover:bg-muted lg:px-6 [&::-webkit-details-marker]:hidden">
        <Layers className="size-6 shrink-0 text-primary" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block font-medium">{groups.length} ürün ayrı kayıtlarda</span>
          <span className="block text-sm text-muted-foreground">Ürünü ve yeri aynı</span>
        </span>
        <ChevronDown className="size-5 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="border-t">
        <ul className="divide-y">
          {groups.map((g) => (
            <li key={g.id} className="flex items-baseline justify-between gap-3 px-4 py-3 lg:px-6">
              <span className="min-w-0">
                <span className="block leading-snug font-medium break-words">{g.title}</span>
                {g.receipt ? <span className="block text-sm break-words text-muted-foreground">Fişte: {g.receipt}</span> : null}
                <span className="block text-sm text-muted-foreground">{g.where}</span>
                {g.undated ? <span className="block text-sm text-muted-foreground">{g.undated} tarihsiz kayıt dahil</span> : null}
              </span>
              <span className="shrink-0 text-right tabular-nums">{g.amount}</span>
            </li>
          ))}
        </ul>
        <div className="px-4 pt-1 pb-4 lg:px-6">
          <Button variant="outline" className="h-12 w-full sm:w-auto" disabled={pending} onClick={merge}>
            <Layers /> Birleştir
          </Button>
        </div>
      </div>
    </details>
  );
}
