"use client";

/**
 * Kamp ocağı valf tipi (SPEC §6.4): kartuş hedefinde yalnızca ocağa uyan kartuşlar sayılır.
 * Hane bilgileri sayfasında kendi bölümü; seçim hemen kaydedilir.
 */
import { useRef, useState } from "react";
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
  const [open, setOpen] = useState(false);
  const listRef = useRef<HTMLFieldSetElement>(null);
  const { pending, run } = useAction();

  /** Düğme kaybolunca klavye odağı seçili seçeneğe geçer. */
  function expand() {
    setOpen(true);
    requestAnimationFrame(() => listRef.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus());
  }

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

  const current = options.find((o) => o.value === value);

  return (
    <section aria-labelledby="hh-stove-valve">
      <SectionTitle id="hh-stove-valve">Kamp ocağı valf tipi</SectionTitle>
      <div className={cn(settingsCard, "space-y-4")}>
        <p className="text-sm text-muted-foreground">
          Stokta yalnızca ocağınıza uyan kartuşlar sayılır. Tip, ocağın üzerinde ya da kutusunda yazar. Seçiminiz hemen
          kaydedilir.
        </p>
        {/* Telefonda beş seçenek yerine seçili olan görünür; dokununca hepsi açılır. */}
        <div>
          {!open ? (
            <button
              type="button"
              aria-expanded={false}
              onClick={expand}
              className="flex min-h-12 w-full items-center gap-3 rounded-xl border bg-background px-4 py-2.5 text-left hover:bg-muted lg:hidden"
            >
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium">{current?.label}</span>
                <span className="block text-sm text-muted-foreground">{current?.description}</span>
              </span>
              <span className="shrink-0 text-sm font-medium text-primary">{writable ? "Değiştir" : "Tümünü gör"}</span>
            </button>
          ) : null}
          <fieldset ref={listRef} disabled={!writable || pending} className={cn("min-w-0", !open && "max-lg:hidden")}>
            <legend className="sr-only">Kamp ocağı valf tipi</legend>
            <ChoiceChips<Choice>
              ariaLabel="Kamp ocağı valf tipi"
              options={options}
              value={value}
              onChange={(v) => choose(v as Choice)}
            />
          </fieldset>
        </div>
      </div>
    </section>
  );
}

function isValve(v: string | null | undefined): v is ValveType {
  return !!v && (VALVE_TYPES as readonly string[]).includes(v);
}
