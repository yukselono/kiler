"use client";

/** Envanterde olup plana sayılmayan kayıtlar: doğru kaleme bağlama ya da hedefin birimiyle miktar girme (SPEC §5.4). */
import { ChevronDown, Link2, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { updateLotAction } from "@/app/(app)/envanter/actions";
import { countLotTowardAction, hideSuggestionAction } from "@/app/(app)/plan/actions";
import { TextInput } from "@/components/app/form";
import { parseDecimal } from "@/components/app/household-editors";
import { showSettledToast } from "@/components/app/settled-toast";
import { useAction } from "@/components/app/use-action";
import { Button } from "@/components/ui/button";
import { formatNumber } from "@/lib/i18n/tr";
import type { UncountedLot } from "@/lib/plan/uncounted";

/** `showItem`: hangi plan kalemine sayılacağı da yazılır (kalemin kendi satırında gereksiz). */
export function UncountedRow({ u, writable, showItem }: { u: UncountedLot; writable: boolean; showItem?: boolean }) {
  const { pending, run } = useAction();
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const amount = `${formatNumber(u.quantity, 2)} ${u.unit}`;
  const inputId = `say-${u.lotId}-${showItem ? "k" : "s"}`;

  function count() {
    void run(() => countLotTowardAction(u.lotId, u.itemId), {
      success: `${u.title} artık bu kaleme sayılıyor.`,
      undo: (d) => ({ action: () => updateLotAction(u.lotId, d.prev), success: "Kayıt eski kalemine döndü." }),
      onSuccess: (d) => showSettledToast(d.settled),
    });
  }

  function hide() {
    void run(() => hideSuggestionAction(u.lotId, u.itemId), {
      success: "Öneri gizlendi.",
      undo: { action: () => hideSuggestionAction(u.lotId, u.itemId, false), success: "Öneri geri geldi." },
    });
  }

  function saveAmount() {
    const n = parseDecimal(value);
    if (n === null || n <= 0) return setError("Geçerli bir miktar girin.");
    setError(null);
    void run(() => updateLotAction(u.lotId, { quantity: n, unit: u.askUnit }), {
      success: `${u.title}: ${formatNumber(n, 2)} ${u.askUnit} olarak sayılıyor.`,
      undo: { action: () => updateLotAction(u.lotId, { quantity: u.quantity, unit: u.unit }) },
    });
  }

  return (
    <div className="space-y-2" data-testid="uncounted-row" data-reason={u.reason}>
      <p className="leading-snug">
        <span className="font-medium">{u.title}</span>
        <span className="text-muted-foreground">
          {" "}
          · {amount}
          {u.location ? ` · ${u.location}` : ""}
        </span>
      </p>
      <p className="text-sm text-muted-foreground">
        {u.reason === "item"
          ? showItem
            ? `Plandaki “${u.itemName}” kalemine sayılsın mı?`
            : "Envanterde ayrı bir kalemde duruyor. Buraya sayılsın mı?"
          : `${amount} kaç ${u.askUnit} ediyor, bilinmiyor.${writable ? " Ambalajda yazan toplamı girin." : ""}`}
      </p>
      {!writable ? null : u.reason === "item" ? (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" className="h-11" disabled={pending} onClick={count}>
            <Link2 /> Bu kaleme say
          </Button>
          <Button variant="ghost" className="h-11" disabled={pending} onClick={hide}>
            Öneriyi gizle
          </Button>
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveAmount();
          }}
        >
          <div className="flex items-center gap-2">
            <TextInput id={inputId} aria-label={`${u.title}: toplam ${u.askUnit}`} inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} className="max-w-28" />
            <span className="text-sm text-muted-foreground">{u.askUnit}</span>
            <Button type="submit" variant="outline" className="h-12" disabled={pending}>
              Kaydet
            </Button>
          </div>
          {error ? (
            <p role="alert" className="pt-1 text-sm text-destructive">
              {error}
            </p>
          ) : null}
        </form>
      )}
    </div>
  );
}

/** Planın üstünde tek satır; dokununca kayıtlar açılır. */
export function UncountedCard({ items, writable }: { items: UncountedLot[]; writable: boolean }) {
  if (!items.length) return null;
  return (
    <details className="group order-1 rounded-[1.375rem] bg-card dark:border" data-testid="plan-uncounted">
      <summary className="flex min-h-16 cursor-pointer list-none items-center gap-3 rounded-[1.375rem] px-4 py-2.5 hover:bg-muted lg:px-6 [&::-webkit-details-marker]:hidden">
        <TriangleAlert className="size-6 shrink-0 text-warning-foreground dark:text-warning" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block font-medium">{items.length} kayıt plana sayılmıyor</span>
          <span className="block text-sm text-muted-foreground">Envanterde var, planda eksik görünüyor</span>
        </span>
        <ChevronDown className="size-5 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <ul className="divide-y border-t">
        {items.map((u) => (
          <li key={u.lotId} className="px-4 py-4 lg:px-6">
            <UncountedRow u={u} writable={writable} showItem />
          </li>
        ))}
      </ul>
    </details>
  );
}
