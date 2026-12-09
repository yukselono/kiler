"use client";

/**
 * Ürün alanları (yeni ürün ve düzenleme): marka, ad, paket, paket kalorisi, valf tipi (yalnızca ocak/kartuş
 * kalemlerinde), barkod. Paket kalorisi kalori hedefini paket sayısına çevirirken kullanılır (SPEC §5.3).
 */
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { updateProductAction } from "@/app/(app)/envanter/product-actions";
import { Field, FormError, NativeSelect, TextInput } from "@/components/app/form";
import { parseDecimal } from "@/components/app/household-editors";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerDescription, DrawerFooter, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { VALVE_TYPES, type ValveType, valveTypeLabel } from "@/lib/engine/valve";

export interface ProductFieldsValue {
  brand: string;
  name: string;
  barcode: string;
  packSize: string;
  packUnit: string;
  kcalPerPack: string;
  valveType: string;
}

export const EMPTY_PRODUCT: ProductFieldsValue = { brand: "", name: "", barcode: "", packSize: "", packUnit: "", kcalPerPack: "", valveType: "" };

const PACK_UNITS = ["L", "ml", "kg", "g", "adet", "Wh", "mAh", "kcal"];

export function productFieldsFrom(p: {
  brand: string | null;
  name: string;
  barcode?: string | null;
  packSize: number | null;
  packUnit: string | null;
  kcalPerPack?: number | null;
  valveType?: string | null;
}): ProductFieldsValue {
  const dec = (n: number | null | undefined) => (n != null ? String(n).replace(".", ",") : "");
  return {
    brand: p.brand ?? "",
    name: p.name,
    barcode: p.barcode ?? "",
    packSize: dec(p.packSize),
    packUnit: p.packUnit ?? "",
    kcalPerPack: dec(p.kcalPerPack),
    valveType: p.valveType ?? "",
  };
}

/** Form değerini sunucu işlemi girdisine çevirir; hata varsa mesaj. */
export function productPayload(v: ProductFieldsValue):
  | { ok: true; data: { brand: string | null; name: string; barcode: string | null; packSize: number | null; packUnit: string | null; kcalPerPack: number | null; valveType: ValveType | null } }
  | { ok: false; error: string } {
  if (!v.name.trim()) return { ok: false, error: "Ürün adını yazın." };
  const packSize = v.packSize.trim() ? parseDecimal(v.packSize) : null;
  if (v.packSize.trim() && !(packSize && packSize > 0)) return { ok: false, error: "Paket boyutu geçersiz." };
  if (packSize && !v.packUnit) return { ok: false, error: "Paket birimini seçin." };
  const kcal = v.kcalPerPack.trim() ? parseDecimal(v.kcalPerPack) : null;
  if (v.kcalPerPack.trim() && !(kcal && kcal > 0)) return { ok: false, error: "Paket kalorisi geçersiz." };
  const barcode = v.barcode.trim();
  if (barcode && !/^\d{8,14}$/.test(barcode)) return { ok: false, error: "Barkod 8–14 haneli olmalı." };
  return {
    ok: true,
    data: {
      brand: v.brand.trim() || null,
      name: v.name.trim(),
      barcode: barcode || null,
      packSize,
      packUnit: packSize ? v.packUnit : null,
      kcalPerPack: kcal,
      valveType: (VALVE_TYPES as readonly string[]).includes(v.valveType) ? (v.valveType as ValveType) : null,
    },
  };
}

export function ProductFields({
  idPrefix,
  value,
  onChange,
  showValve,
  catalogValve,
}: {
  idPrefix: string;
  value: ProductFieldsValue;
  onChange: (v: ProductFieldsValue) => void;
  /** Ocak ya da kartuş kalemi: valf tipi alanı gösterilir */
  showValve: boolean;
  catalogValve?: string | null;
}) {
  const set = (patch: Partial<ProductFieldsValue>) => onChange({ ...value, ...patch });
  const catalogValveLabel = catalogValve && (VALVE_TYPES as readonly string[]).includes(catalogValve) ? valveTypeLabel[catalogValve as ValveType] : null;
  return (
    <div className="grid grid-cols-2 gap-2">
      <Field label="Marka" htmlFor={`${idPrefix}-brand`}>
        <TextInput id={`${idPrefix}-brand`} value={value.brand} maxLength={80} onChange={(e) => set({ brand: e.target.value })} />
      </Field>
      <Field label="Ürün adı" htmlFor={`${idPrefix}-name`}>
        <TextInput id={`${idPrefix}-name`} value={value.name} maxLength={120} onChange={(e) => set({ name: e.target.value })} />
      </Field>
      <Field label="Paket" htmlFor={`${idPrefix}-size`}>
        <TextInput id={`${idPrefix}-size`} inputMode="decimal" placeholder="5" value={value.packSize} onChange={(e) => set({ packSize: e.target.value })} />
      </Field>
      <Field label="Paket birimi" htmlFor={`${idPrefix}-unit`}>
        <NativeSelect
          id={`${idPrefix}-unit`}
          value={value.packUnit}
          onChange={(e) => set({ packUnit: e.target.value })}
          placeholder="—"
          options={Array.from(new Set([...PACK_UNITS, ...(value.packUnit ? [value.packUnit] : [])])).map((u) => ({ value: u, label: u }))}
        />
      </Field>
      <Field
        label="Paket kalorisi (kcal)"
        htmlFor={`${idPrefix}-kcal`}
        className="col-span-2"
        hint="İsteğe bağlı. Etiketteki 100 g kalorisi × paket gramı ÷ 100. Girilirse kalori hedefi bu ürünün paketine göre hesaplanır."
      >
        <TextInput
          id={`${idPrefix}-kcal`}
          inputMode="decimal"
          placeholder="Ör. 1400"
          value={value.kcalPerPack}
          onChange={(e) => set({ kcalPerPack: e.target.value.replace(/[^\d.,]/g, "") })}
        />
      </Field>
      {showValve ? (
        <Field
          label="Valf tipi"
          htmlFor={`${idPrefix}-valve`}
          className="col-span-2"
          hint={`Kartuş ve ocak valf tipi eşleşmeli.${catalogValveLabel ? ` Boşsa katalog varsayılanı: ${catalogValveLabel}.` : ""}`}
        >
          <NativeSelect
            id={`${idPrefix}-valve`}
            value={value.valveType}
            onChange={(e) => set({ valveType: e.target.value })}
            placeholder="Katalog varsayılanı"
            options={VALVE_TYPES.map((v) => ({ value: v, label: valveTypeLabel[v] }))}
          />
        </Field>
      ) : null}
      <Field label="Barkod" htmlFor={`${idPrefix}-barcode`} className="col-span-2">
        <TextInput id={`${idPrefix}-barcode`} inputMode="numeric" value={value.barcode} onChange={(e) => set({ barcode: e.target.value.replace(/\D/g, "") })} />
      </Field>
    </div>
  );
}

/** Seçili ürünü düzenleme çekmecesi (yalnızca hanenin kendi ürünleri). */
export function ProductEditDrawer({
  productId,
  initial,
  open,
  onOpenChange,
  showValve,
  catalogValve,
  onSaved,
}: {
  productId: string;
  initial: ProductFieldsValue;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  showValve: boolean;
  catalogValve?: string | null;
  onSaved: (v: ProductFieldsValue) => void;
}) {
  const [value, setValue] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function save() {
    const p = productPayload(value);
    if (!p.ok) return setError(p.error);
    setError(null);
    startTransition(async () => {
      const res = await updateProductAction(productId, p.data);
      if (!res.ok) return setError(res.error);
      if (res.data.warning) toast.warning(res.data.warning);
      else toast.success("Ürün güncellendi.");
      onSaved(value);
      onOpenChange(false);
    });
  }

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent className="max-h-[92dvh]">
        <DrawerHeader>
          <DrawerTitle>Ürünü düzenle</DrawerTitle>
          <DrawerDescription>Değişiklik bu ürüne bağlı tüm lotlarda geçerlidir.</DrawerDescription>
        </DrawerHeader>
        <div className="space-y-3 overflow-y-auto px-4">
          <fieldset disabled={pending} className="min-w-0">
            <ProductFields idPrefix="pe" value={value} onChange={setValue} showValve={showValve} catalogValve={catalogValve} />
          </fieldset>
          <FormError message={error} />
        </div>
        <DrawerFooter>
          <Button className="h-12" onClick={save} disabled={pending} data-testid="product-edit-save">
            {pending ? "Kaydediliyor…" : "Kaydet"}
          </Button>
          <Button variant="outline" className="h-12" onClick={() => onOpenChange(false)} disabled={pending}>
            Vazgeç
          </Button>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
}
