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
    <section className="mt-8 space-y-4" aria-labelledby="hh-stove-valve">
      <div>
        <h2 id="hh-stove-valve" className="text-lg font-semibold">
          Kamp ocağı valf tipi
        </h2>
        <p className="text-sm text-muted-foreground">
          Kartuş ve ocak valf tipi eşleşmeli. Stokta yalnızca ocağınıza uyan kartuşlar sayılır; uymayanlar için uyarı
          gösterilir. Tipi ocağın üzerinden ya da kutusundan öğrenebilirsiniz.
        </p>
      </div>
      <fieldset disabled={!writable || pending} className="min-w-0">
        <legend className="sr-only">Kamp ocağı valf tipi</legend>
        <ChoiceChips<Choice>
          ariaLabel="Kamp ocağı valf tipi"
          options={options}
          value={value}
          onChange={(v) => choose(v as Choice)}
        />
      </fieldset>
    </section>
  );
}

function isValve(v: string | null | undefined): v is ValveType {
  return !!v && (VALVE_TYPES as readonly string[]).includes(v);
}
