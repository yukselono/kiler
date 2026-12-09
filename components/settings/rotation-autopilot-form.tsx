"use client";

import { useState } from "react";
import { setRotationAutopilotAction } from "@/app/(app)/ayarlar/donen-kiler/actions";
import { SwitchRow } from "@/components/app/form";
import { useAction } from "@/components/app/use-action";

export function RotationAutopilotForm({ householdId, initial, writable }: { householdId: string; initial: boolean; writable: boolean }) {
  const [enabled, setEnabled] = useState(initial);
  const { pending, run } = useAction();
  return (
    <SwitchRow
      label="Otomatik pilot"
      description={enabled ? "Açık: bu ayın miktarları henüz eklenmediyse bir sonraki açılışta eklenir." : "Kapalı: yenileme miktarlarını plan sayfasından elle ekleyin."}
      checked={enabled}
      disabled={!writable || pending}
      onCheckedChange={(next) => {
        const before = enabled;
        setEnabled(next);
        run(() => setRotationAutopilotAction(householdId, next), {
          success: next ? "Otomatik pilot açıldı." : "Otomatik pilot kapatıldı.",
          onError: () => setEnabled(before),
        });
      }}
    />
  );
}
