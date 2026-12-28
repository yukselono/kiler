"use client";

import { Pencil } from "lucide-react";
import { useState } from "react";
import { setUnitSizeAction } from "@/app/(app)/envanter/product-actions";
import { FormError, NativeSelect, TextInput } from "@/components/app/form";
import { parseDecimal } from "@/components/app/household-editors";
import { useAction } from "@/components/app/use-action";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerDescription, DrawerFooter, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { formatNumber, formatQuantity } from "@/lib/i18n/tr";
import { amountText } from "@/lib/inventory/amount-text";
import type { UnitSizeInput } from "@/lib/services/products";

type SizeUnit = UnitSizeInput["unit"];

/** Ürün sayfası: "6 adet"in bir adedi kaç litre, kilo ya da Wh? Aynı ürünün bütün kayıtları için geçerlidir. */
export function UnitSizeEditor({ lotId, title, quantity, unit, size, known, units }: { lotId: string; title: string; quantity: number; unit: string; size: { value: number; unit: SizeUnit } | null; known: boolean; units: SizeUnit[] }) {
  const { pending, run } = useAction();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [sizeUnit, setSizeUnit] = useState<SizeUnit>(units[0]);
  const [error, setError] = useState<string | null>(null);
  const n = parseDecimal(value);

  return (
    <>
      <Button
        variant="ghost"
        className="-ml-2.5 h-11 px-2.5"
        onClick={() => {
          setValue(known && size ? formatNumber(size.value, 3).replace(/\./g, "") : "");
          setSizeUnit(size?.unit ?? units[0]);
          setError(null);
          setOpen(true);
        }}
        data-testid="unit-size-edit"
      >
        <Pencil /> {known ? "Boyutu değiştir" : "Boyutu gir"}
      </Button>
      <Drawer open={open} onOpenChange={setOpen}>
        <DrawerContent>
          <form
            className="mx-auto w-full max-w-md overflow-y-auto"
            onSubmit={(e) => {
              e.preventDefault();
              if (!n || n <= 0) return setError("Sıfırdan büyük bir sayı girin.");
              void run(() => setUnitSizeAction(lotId, { size: n, unit: sizeUnit }), {
                success: "Boyut kaydedildi. Toplam ve plan yenilendi.",
                errorToast: false,
                onError: setError,
                onSuccess: () => setOpen(false),
              });
            }}
          >
            <DrawerHeader>
              <DrawerTitle>Bir {unit} ne kadar?</DrawerTitle>
              <DrawerDescription>{title}. Çoklu paketi bir {unit} sayıyorsanız paketin toplamını yazın: 6 × 1,5 L için 9 L.</DrawerDescription>
            </DrawerHeader>
            <div className="space-y-3 px-4">
              <div className="grid grid-cols-[1fr_6rem] gap-2">
                <TextInput aria-label={`Bir ${unit} ne kadar`} inputMode="decimal" autoComplete="off" autoFocus value={value} onChange={(e) => setValue(e.target.value)} />
                <NativeSelect aria-label="Birim" value={sizeUnit} onChange={(e) => setSizeUnit(e.target.value as SizeUnit)} options={units.map((u) => ({ value: u, label: u }))} />
              </div>
              {/* Yanlış boyut burada göze çarpsın */}
              <p className="min-h-5 text-sm tabular-nums" aria-live="polite">
                {n && n > 0 ? (
                  <>
                    {formatQuantity(quantity, unit)} × {formatQuantity(n, sizeUnit)} = <strong className="font-semibold">{amountText({ value: quantity * n, unit: sizeUnit, approx: false })}</strong>
                  </>
                ) : null}
              </p>
              <FormError message={error} />
            </div>
            <DrawerFooter>
              <Button type="submit" className="h-12" disabled={pending || !n} data-testid="unit-size-save">
                {pending ? "Kaydediliyor…" : "Kaydet"}
              </Button>
            </DrawerFooter>
          </form>
        </DrawerContent>
      </Drawer>
    </>
  );
}
