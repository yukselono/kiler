"use client";

import { CheckCircle2, LifeBuoy } from "lucide-react";
import { quakeCheckinAction } from "@/app/(app)/deprem/actions";
import { useAction } from "@/components/app/use-action";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** "İyiyim / Yardım lazım": seçili durum vurgulanır; değişince diğer üyelere bildirim gider. */
export function QuakeCheckin({ quakeId, status }: { quakeId: string; status: "safe" | "help" | null }) {
  const { pending, run } = useAction();
  const send = (next: "safe" | "help") =>
    void run(() => quakeCheckinAction(quakeId, next), {
      success: (d) =>
        next === status
          ? "Durumunuz zaten kayıtlı."
          : d.notified
            ? "Durumunuz kaydedildi ve ailenize bildirildi."
            : "Durumunuz kaydedildi. Diğer üyeler bu sayfada görür.",
    });
  return (
    <div className="grid grid-cols-2 gap-2">
      <Button
        className={cn("h-14 text-base", status === "safe" && "ring-2 ring-primary ring-offset-2 ring-offset-background")}
        variant={status === "safe" ? "default" : "outline"}
        disabled={pending}
        aria-pressed={status === "safe"}
        onClick={() => send("safe")}
        data-testid="quake-safe"
      >
        <CheckCircle2 /> İyiyim
      </Button>
      <Button
        className={cn("h-14 text-base", status === "help" && "ring-2 ring-destructive ring-offset-2 ring-offset-background")}
        variant={status === "help" ? "destructive" : "outline"}
        disabled={pending}
        aria-pressed={status === "help"}
        onClick={() => send("help")}
        data-testid="quake-help"
      >
        <LifeBuoy /> Yardım lazım
      </Button>
    </div>
  );
}
