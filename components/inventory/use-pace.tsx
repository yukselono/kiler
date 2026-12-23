"use client";

import { Pencil } from "lucide-react";
import { useState } from "react";
import { setUseRateAction } from "@/app/(app)/envanter/actions";
import { TextInput } from "@/components/app/form";
import { parseDecimal } from "@/components/app/household-editors";
import { useAction } from "@/components/app/use-action";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerDescription, DrawerFooter, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { formatNumber } from "@/lib/i18n/tr";
import { paceDigits } from "@/lib/inventory/use-rate";

/** Lot sayfası: ürünün aylık tüketim hızını değiştirir (SPEC §5.21). Aynı ürünün bütün kayıtları için geçerlidir. */
export function UsePaceEditor({ lotId, title, perMonth, estimate, unit, custom }: { lotId: string; title: string; perMonth: number; estimate: number; unit: string; custom: boolean }) {
  const { pending, run } = useAction();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);

  function save(next: number | null) {
    void run(() => setUseRateAction(lotId, next), {
      success: next === null ? "Tahmine dönüldü." : "Tüketim hızı kaydedildi.",
      errorToast: false,
      onError: setError,
      onSuccess: () => setOpen(false),
      undo: { action: () => setUseRateAction(lotId, custom ? perMonth : null) },
    });
  }

  return (
    <>
      <Button
        variant="ghost"
        className="h-11 shrink-0"
        onClick={() => {
          setValue(formatNumber(perMonth, custom ? 2 : paceDigits(perMonth)).replace(/\./g, ""));
          setError(null);
          setOpen(true);
        }}
      >
        <Pencil /> Değiştir
      </Button>
      <Drawer open={open} onOpenChange={setOpen}>
        <DrawerContent>
          <DrawerHeader>
            <DrawerTitle>Ayda ne kadar tüketiyorsunuz?</DrawerTitle>
            <DrawerDescription>
              {title}, evdeki herkes için toplam. Tahminimiz ayda {formatNumber(estimate, paceDigits(estimate))} {unit}.
            </DrawerDescription>
          </DrawerHeader>
          <form
            className="contents"
            onSubmit={(e) => {
              e.preventDefault();
              const n = parseDecimal(value);
              if (!n || n <= 0) return setError("Sıfırdan büyük bir sayı girin.");
              save(n);
            }}
          >
            <div className="px-4">
              <div className="flex items-center gap-3">
                <TextInput aria-label={`Ayda tüketilen (${unit})`} aria-invalid={!!error} aria-describedby={error ? "hiz-hata" : undefined} inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} />
                <span className="shrink-0 text-muted-foreground">{unit} / ay</span>
              </div>
              {error ? (
                <p id="hiz-hata" role="alert" className="mt-2 text-sm text-destructive">
                  {error}
                </p>
              ) : null}
            </div>
            <DrawerFooter>
              <Button type="submit" className="h-12" disabled={pending}>
                Kaydet
              </Button>
              {custom ? (
                <Button type="button" variant="outline" className="h-12" disabled={pending} onClick={() => save(null)}>
                  Tahmine dön
                </Button>
              ) : null}
            </DrawerFooter>
          </form>
        </DrawerContent>
      </Drawer>
    </>
  );
}
