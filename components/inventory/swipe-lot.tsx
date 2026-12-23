"use client";

import { Ban, Utensils } from "lucide-react";
import type { ComponentProps } from "react";
import { consumeLotAction, updateLotAction } from "@/app/(app)/envanter/actions";
import { SwipeRow } from "@/components/app/swipe-row";
import { useAction } from "@/components/app/use-action";

export type SwipeLotStatus = "active" | "opened" | "in_bag";

/** Stok satırı: sağa "Tüketildi", sola "Atıldı". Kaydın tamamı için geçerlidir; "Geri al" önceki durumuna döndürür. */
export function SwipeLot({
  lotId,
  title,
  status,
  amount,
  ...props
}: { lotId: string; title: string; status: SwipeLotStatus; amount: string } & Omit<ComponentProps<typeof SwipeRow>, "right" | "left">) {
  const { run } = useAction();
  const mark = (to: "consumed" | "discarded", text: string) => () =>
    run(() => consumeLotAction(lotId, { status: to }), {
      success: `${title} (${amount}) ${text}.`,
      undo: { action: () => updateLotAction(lotId, { status }), success: "Geri alındı; yeniden stokta." },
    });
  return <SwipeRow right={{ label: "Tüketildi", icon: Utensils, run: mark("consumed", "tüketildi") }} left={{ label: "Atıldı", icon: Ban, run: mark("discarded", "atıldı") }} {...props} />;
}
