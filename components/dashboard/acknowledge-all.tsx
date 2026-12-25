"use client";

import { CheckCheck } from "lucide-react";
import { acknowledgeAllAlertsAction, restoreAlertsAction } from "@/app/(app)/pano/actions";
import { useAction } from "@/components/app/use-action";
import { Button } from "@/components/ui/button";

/** Açık uyarıların hepsini birlikte kapatır (SPEC §7.2); ertelenmiş uyarılar kalır. */
export function AcknowledgeAll({ ids }: { ids: string[] }) {
  const { pending, run } = useAction();
  if (ids.length < 2) return null;
  return (
    <Button
      variant="outline"
      className="h-12 w-full sm:w-auto"
      disabled={pending}
      data-testid="ack-all"
      onClick={() =>
        void run(() => acknowledgeAllAlertsAction(ids), {
          success: (prev) => (prev.length ? `${prev.length} uyarı kapatıldı.` : "Açık uyarı kalmadı."),
          undo: (prev) => (prev.length ? { action: () => restoreAlertsAction(prev), success: "Geri alındı; uyarılar yeniden açık." } : undefined),
        })
      }
    >
      <CheckCheck /> Hepsini gördüm ({ids.length})
    </Button>
  );
}
