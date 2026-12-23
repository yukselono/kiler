"use client";

import { BellOff, Check } from "lucide-react";
import { acknowledgeAlertAction, type AlertPreviousState, restoreAlertAction, snoozeAlertAction } from "@/app/(app)/pano/actions";
import type { SwipeAction } from "@/components/app/swipe-row";
import { useAction } from "@/components/app/use-action";
import type { ActionResult } from "@/lib/actions/result";

const SNOOZE = 7;

/** Uyarı satırı: sağa "Gördüm", sola bir hafta ertele. Uyarı silinmez; ikisi de geri alınabilir. */
export function useAlertSwipe(id: string): { right: SwipeAction; left: SwipeAction } {
  const { run } = useAction();
  const act = (fn: () => Promise<ActionResult<AlertPreviousState | null>>, ok: string) => () =>
    run(fn, {
      success: ok,
      undo: (prev) => (prev ? { action: () => restoreAlertAction(id, prev), success: "Geri alındı; uyarı yeniden açık." } : undefined),
    });
  return {
    right: { label: "Gördüm", icon: Check, run: act(() => acknowledgeAlertAction(id), "Tamam, kapatıldı.") },
    left: { label: `${SNOOZE} gün ertele`, icon: BellOff, calm: true, run: act(() => snoozeAlertAction(id, SNOOZE), `${SNOOZE} gün ertelendi.`) },
  };
}
