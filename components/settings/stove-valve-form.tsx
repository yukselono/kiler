"use client";

/**
 * Kamp ocağı valf tipi (SPEC §6.4): kartuş hedefinde yalnızca ocağa uyan kartuşlar sayılır.
 * Hane bilgileri sayfasında kendi bölümü; seçim hemen kaydedilir.
 */
import { useState } from "react";
import { saveStoveValveAction } from "@/app/(app)/ayarlar/hane/stove-actions";
import { ChoiceChips } from "@/components/app/form";
import { VALVE_TYPES, type ValveType, valveTypeHelp, valveTypeLabel } from "@/lib/engine/valve";
import { useAction } from "@/components/app/use-action";
import { cn } from "@/lib/utils";
import { SectionTitle, settingsCard } from "./settings-header";

const UNKNOWN = "bilinmiyor";
type Choice = ValveType | typeof UNKNOWN;

export function StoveValveForm({
  householdId,
  initial,
  catalogDefault,
  writable,
}: {
  householdId: string;
  initial: string | null;
  /** Katalogdaki kamp ocağının valf tipi (seçim yapılmazsa bu varsayılır) */
  catalogDefault: string | null;
  writable: boolean;
}) {
  const [value, setValue] = useState<Choice>(isValve(initial) ? initial : UNKNOWN);
  const { pending, run } = useAction();

  function choose(next: Choice) {
    if (next === value) return;
    const prev = value;
    setValue(next);
    run(() => saveStoveValveAction({ householdId, stoveValveType: next === UNKNOWN ? null : next }), {
      success: "Ocak valf tipi kaydedildi.",
      onError: () => setValue(prev),
    });
  }

  const fallback = isValve(catalogDefault) ? valveTypeLabel[catalogDefault] : null;
  const options = [
    ...VALVE_TYPES.map((v) => ({ value: v as Choice, label: valveTypeLabel[v], description: valveTypeHelp[v] })),
    {
      value: UNKNOWN as Choice,
      label: "Bilmiyorum",
      description: fallback ? `Katalog varsayılanı kullanılır: ${fallback}.` : "Kartuşlar valf tipine bakılmadan sayılır.",
    },
  ];

  return (
    <section aria-labelledby="hh-stove-valve">
      <SectionTitle id="hh-stove-valve">Kamp ocağı valf tipi</SectionTitle>
      <div className={cn(settingsCard, "space-y-4")}>
        <p className="text-sm text-muted-foreground">
          Kartuş ve ocak valf tipi eşleşmeli. Stokta yalnızca ocağınıza uyan kartuşlar sayılır; uymayanlar için uyarı
          gösterilir. Tipi ocağın üzerinden ya da kutusundan öğrenebilirsiniz. Seçiminiz hemen kaydedilir.
        </p>
        <fieldset disabled={!writable || pending} className="min-w-0">
          <legend className="sr-only">Kamp ocağı valf tipi</legend>
          <ChoiceChips<Choice>
            ariaLabel="Kamp ocağı valf tipi"
            options={options}
            value={value}
            onChange={(v) => choose(v as Choice)}
          />
        </fieldset>
      </div>
    </section>
  );
}

function isValve(v: string | null | undefined): v is ValveType {
  return !!v && (VALVE_TYPES as readonly string[]).includes(v);
}
