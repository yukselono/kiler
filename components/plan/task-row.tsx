"use client";

/** Plandaki görev ("Yapılacak"): stok değil iştir, dokununca yapıldı işaretlenir (SPEC §5.3). */
import { Check } from "lucide-react";
import { setTaskDoneAction } from "@/app/(app)/plan/pref-actions";
import { useAction } from "@/components/app/use-action";
import { formatDateTr } from "@/lib/dates";
import { cn } from "@/lib/utils";
import type { TargetRowData } from "./target-row";

export function TaskRow({ t, writable, className }: { t: TargetRowData; writable: boolean; className?: string }) {
  const { pending, run } = useAction();
  const done = t.gap <= 0;
  // İçe aktarılan tabloda "Tamam" yazan görev, işaretle değil envanterdeki kayıtla tamamdır
  const fixed = done && !t.taskDoneOn;
  const set = (value: boolean) =>
    void run(() => setTaskDoneAction(t.catalogItemId, value), {
      success: value ? "Yapıldı olarak işaretlendi." : "İşaret kaldırıldı.",
      undo: value ? () => ({ action: () => setTaskDoneAction(t.catalogItemId, false), success: "Geri alındı; görev yeniden yapılacaklarda." }) : undefined,
    });

  return (
    <li data-testid="task-row" className={className}>
      <button
        type="button"
        role="checkbox"
        aria-checked={done}
        disabled={!writable || fixed || pending}
        onClick={() => set(!done)}
        className="flex min-h-16 w-full items-center gap-3 px-4 py-2.5 text-left enabled:hover:bg-muted focus-visible:-outline-offset-2 lg:px-6"
      >
        <span
          className={cn(
            "flex size-11 shrink-0 items-center justify-center rounded-lg",
            done ? "bg-primary/15 text-primary" : "border-2 border-muted-foreground/40",
            pending && "opacity-50",
          )}
          aria-hidden
        >
          {done ? <Check className="size-5" /> : null}
        </span>
        <span className="min-w-0 flex-1">
          <span className={cn("block leading-snug font-medium break-words", done && "text-muted-foreground")}>{t.name}</span>
          <span className="block text-sm text-muted-foreground">
            {t.taskDoneOn ? `Yapıldı · ${formatDateTr(t.taskDoneOn)}` : fixed ? "Yapıldı · envanterdeki kayıttan" : t.reason}
          </span>
        </span>
      </button>
    </li>
  );
}
