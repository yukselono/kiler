"use client";

/** Bütçe planı denetimleri: aylık bütçe, tahmini fiyat, "Bu ayı listeye ekle". */
import { ListPlus, Save } from "lucide-react";
import { useId, useState } from "react";
import { addBudgetMonthToListAction, saveMonthlyBudgetAction, savePriceEstimateAction } from "@/app/(app)/plan/butce/actions";
import { Field, TextInput } from "@/components/app/form";
import { useAction } from "@/components/settings/use-action";
import { Button } from "@/components/ui/button";
import { formatNumber } from "@/lib/i18n/tr";
import { parseMoneyInput } from "@/lib/plan/budget";

const show = (n: number | null) => (n == null ? "" : formatNumber(n, 2));

export function MonthlyBudgetForm({ householdId, initial }: { householdId: string; initial: number | null }) {
  const [text, setText] = useState(show(initial));
  const { pending, run } = useAction();
  const value = parseMoneyInput(text);
  const error = value != null && Number.isNaN(value) ? "Tutarı rakamla yazın (ör. 2.500)." : null;
  return (
    <form
      noValidate
      className="flex items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (error) return;
        run(() => saveMonthlyBudgetAction(householdId, value), { success: value ? "Aylık bütçe kaydedildi." : "Aylık bütçe kaldırıldı." });
      }}
    >
      <Field label="Aylık hazırlık bütçesi (₺)" htmlFor="aylik-butce" error={error} className="min-w-0 flex-1">
        <TextInput id="aylik-butce" inputMode="decimal" autoComplete="off" placeholder="ör. 2.500" value={text} aria-invalid={!!error} onChange={(e) => setText(e.target.value)} />
      </Field>
      <Button type="submit" className="h-12" disabled={pending || !!error}>
        <Save aria-hidden /> Kaydet
      </Button>
    </form>
  );
}

export function PriceEstimateInput({
  householdId,
  catalogItemId,
  itemName,
  unitLabel,
  initial,
}: {
  householdId: string;
  catalogItemId: string;
  itemName: string;
  unitLabel: string;
  initial: number | null;
}) {
  const id = useId();
  const [text, setText] = useState(show(initial));
  const { pending, run } = useAction();
  const value = parseMoneyInput(text);
  const invalid = value != null && Number.isNaN(value);
  return (
    <form
      noValidate
      className="flex items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (invalid) return;
        run(() => savePriceEstimateAction(householdId, catalogItemId, value), { success: "Tahmini fiyat kaydedildi." });
      }}
    >
      <label htmlFor={id} className="sr-only">
        {itemName}: bir {unitLabel} için tahmini fiyat (₺)
      </label>
      <TextInput
        id={id}
        inputMode="decimal"
        autoComplete="off"
        placeholder="₺ / birim"
        className="h-11 w-28"
        value={text}
        aria-invalid={invalid}
        onChange={(e) => setText(e.target.value)}
      />
      <Button type="submit" variant="outline" className="h-11" disabled={pending || invalid}>
        Kaydet
      </Button>
    </form>
  );
}

export function AddMonthToListButton({ householdId, planId }: { householdId: string; planId: string }) {
  const { pending, run } = useAction();
  return (
    <Button
      type="button"
      className="h-12 w-full"
      disabled={pending}
      onClick={() =>
        run(() => addBudgetMonthToListAction(householdId, planId), {
          success: (r) => (r.added || r.updated ? `Listeye eklendi: ${r.added} yeni, ${r.updated} güncellendi.` : "Bu ayın alımları zaten listede."),
        })
      }
    >
      <ListPlus aria-hidden /> Bu ayı listeye ekle
    </Button>
  );
}
