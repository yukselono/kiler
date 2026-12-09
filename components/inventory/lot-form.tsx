"use client";

import { CalendarDays, Minus, Plus, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { createLotAction, updateLotAction } from "@/app/(app)/envanter/actions";
import { ChoiceChips, Field, FormError, inputClass, NativeSelect, StickyActions, TextArea, TextInput } from "@/components/app/form";
import { parseDecimal } from "@/components/app/household-editors";
import { type DateValue, MonthYearPicker } from "@/components/app/month-year-picker";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { formatLotDate } from "@/lib/dates";
import { dateTypeHelp, dateTypeLabel } from "@/lib/i18n/tr";
import { cn } from "@/lib/utils";

export interface CatalogOption {
  id: string;
  name: string;
  category: string;
  unit: string;
  dateTypeDefault: "STT" | "TETT" | "SKT" | "none";
  packSize: number | null;
  packUnit: string | null;
}
export interface ProductOption {
  id: string;
  catalogItemId: string | null;
  brand: string | null;
  name: string;
  packSize: number | null;
  packUnit: string | null;
}
export interface LotFormValue {
  id?: string;
  version?: number;
  catalogItemId: string;
  productId: string | null;
  locationId: string | null;
  quantity: number;
  unit: string;
  dateType: "STT" | "TETT" | "SKT" | "check" | "none";
  expiresOn: string | null;
  datePrecision: "day" | "month" | "year" | null;
  status: "active" | "opened" | "consumed" | "discarded" | "donated" | "in_bag";
  useWithinDaysAfterOpen: number | null;
  price: number | null;
  note: string | null;
  /** Siparişten teslim alınan satır (lot oluşunca satır "teslim alındı" olur) */
  orderLineId?: string | null;
}

const UNITS = ["adet", "L", "ml", "kg", "g", "paket", "kutu", "şişe", "rulo", "koli", "Wh", "mAh", "görev"];
const NEW_PRODUCT = "__new__";

export function LotForm({
  catalog,
  products,
  locations,
  today,
  initial,
}: {
  catalog: CatalogOption[];
  products: ProductOption[];
  locations: { id: string; name: string }[];
  today: string;
  initial?: Partial<LotFormValue>;
}) {
  const router = useRouter();
  const editing = !!initial?.id;
  const firstItem = catalog.find((c) => c.id === initial?.catalogItemId) ?? null;
  const [v, setV] = useState<LotFormValue>({
    catalogItemId: initial?.catalogItemId ?? "",
    productId: initial?.productId ?? null,
    locationId: initial?.locationId ?? null,
    quantity: initial?.quantity ?? 1,
    unit: initial?.unit ?? firstItem?.unit ?? "adet",
    dateType: initial?.dateType ?? firstItem?.dateTypeDefault ?? "none",
    expiresOn: initial?.expiresOn ?? null,
    datePrecision: initial?.datePrecision ?? null,
    status: initial?.status ?? "active",
    useWithinDaysAfterOpen: initial?.useWithinDaysAfterOpen ?? null,
    price: initial?.price ?? null,
    note: initial?.note ?? null,
  });
  const [newProduct, setNewProduct] = useState({ brand: "", name: "", barcode: "", packSize: "", packUnit: "" });
  const [productChoice, setProductChoice] = useState<string>(initial?.productId ?? "");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const set = (patch: Partial<LotFormValue>) => setV((x) => ({ ...x, ...patch }));

  const item = catalog.find((c) => c.id === v.catalogItemId) ?? null;
  const itemProducts = products.filter((p) => p.catalogItemId === v.catalogItemId);
  const unitOptions = useMemo(() => Array.from(new Set([item?.unit, v.unit, ...UNITS].filter(Boolean) as string[])), [item, v.unit]);
  const categories = useMemo(() => {
    const map = new Map<string, CatalogOption[]>();
    for (const c of catalog) map.set(c.category, [...(map.get(c.category) ?? []), c]);
    return [...map.entries()];
  }, [catalog]);

  function chooseItem(id: string) {
    const c = catalog.find((x) => x.id === id);
    setProductChoice("");
    set({
      catalogItemId: id,
      productId: null,
      unit: c?.unit ?? v.unit,
      dateType: editing ? v.dateType : (c?.dateTypeDefault ?? "none"),
    });
  }

  function submit() {
    setError(null);
    if (!v.catalogItemId) return setError("Bir kalem seçin.");
    if (!(v.quantity >= 0)) return setError("Miktar geçersiz.");
    if (productChoice === NEW_PRODUCT && !newProduct.name.trim()) return setError("Yeni ürünün adını yazın.");
    startTransition(async () => {
      const base = {
        catalogItemId: v.catalogItemId,
        productId: productChoice && productChoice !== NEW_PRODUCT ? productChoice : null,
        locationId: v.locationId,
        quantity: v.quantity,
        unit: v.unit,
        dateType: v.dateType,
        expiresOn: v.dateType === "none" ? null : v.expiresOn,
        datePrecision: v.dateType === "none" || !v.expiresOn ? null : v.datePrecision,
        status: v.status,
        useWithinDaysAfterOpen: v.status === "opened" ? v.useWithinDaysAfterOpen : null,
        price: v.price,
        note: v.note?.trim() || null,
      };
      const orderLineId = initial?.orderLineId ?? null;
      if (editing && initial?.id) {
        const res = await updateLotAction(initial.id, base, initial.version);
        if (!res.ok) return setError(res.error);
        if (res.data.length) toast.warning(`Bu alanlar başka biri tarafından da değiştirilmişti: ${res.data.join(", ")}. Sizin değeriniz kaydedildi.`);
        else toast.success("Lot güncellendi.");
        router.push(`/envanter/${initial.id}`);
        return;
      }
      const res = await createLotAction({
        ...base,
        orderLineId,
        newProduct:
          productChoice === NEW_PRODUCT
            ? {
                brand: newProduct.brand || null,
                name: newProduct.name,
                barcode: newProduct.barcode || null,
                packSize: parseDecimal(newProduct.packSize),
                packUnit: newProduct.packUnit || null,
              }
            : null,
      });
      if (!res.ok) return setError(res.error);
      toast.success("Stoğa eklendi.");
      router.push(`/envanter/${res.data}`);
    });
  }

  const dateValue: DateValue = v.expiresOn ? { iso: v.expiresOn, precision: v.datePrecision ?? "day" } : null;

  return (
    <div className="space-y-5" data-testid="lot-form">
      <Field label="Kalem" htmlFor="lot-item" hint={item ? `Birim: ${item.unit}${item.packSize ? ` · paket ${item.packSize} ${item.packUnit ?? ""}` : ""}` : "Ne ekliyorsunuz?"}>
        <select
          id="lot-item"
          className={cn(inputClass, "appearance-auto")}
          value={v.catalogItemId}
          onChange={(e) => chooseItem(e.target.value)}
        >
          <option value="">Kalem seçin…</option>
          {categories.map(([cat, items]) => (
            <optgroup key={cat} label={cat}>
              {items.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </Field>

      {v.catalogItemId ? (
        <Field label="Ürün (isteğe bağlı)" htmlFor="lot-product" hint="Marka, gramaj ve barkod; paket yuvarlamada kullanılır.">
          <NativeSelect
            id="lot-product"
            value={productChoice}
            onChange={(e) => setProductChoice(e.target.value)}
            placeholder="Ürün belirtmeden"
            options={[
              ...itemProducts.map((p) => ({
                value: p.id,
                label: [p.brand, p.name, p.packSize ? `${p.packSize} ${p.packUnit ?? ""}` : ""].filter(Boolean).join(" "),
              })),
              { value: NEW_PRODUCT, label: "+ Yeni ürün…" },
            ]}
          />
        </Field>
      ) : null}

      {productChoice === NEW_PRODUCT ? (
        <div className="grid grid-cols-2 gap-2 rounded-xl border p-3">
          <Field label="Marka" htmlFor="np-brand">
            <TextInput id="np-brand" value={newProduct.brand} onChange={(e) => setNewProduct((p) => ({ ...p, brand: e.target.value }))} />
          </Field>
          <Field label="Ürün adı" htmlFor="np-name">
            <TextInput id="np-name" value={newProduct.name} onChange={(e) => setNewProduct((p) => ({ ...p, name: e.target.value }))} />
          </Field>
          <Field label="Paket" htmlFor="np-size">
            <TextInput id="np-size" inputMode="decimal" placeholder="5" value={newProduct.packSize} onChange={(e) => setNewProduct((p) => ({ ...p, packSize: e.target.value }))} />
          </Field>
          <Field label="Paket birimi" htmlFor="np-unit">
            <NativeSelect
              id="np-unit"
              value={newProduct.packUnit}
              onChange={(e) => setNewProduct((p) => ({ ...p, packUnit: e.target.value }))}
              placeholder="—"
              options={["L", "ml", "kg", "g", "adet", "Wh", "mAh", "kcal"].map((u) => ({ value: u, label: u }))}
            />
          </Field>
          <Field label="Barkod" htmlFor="np-barcode" className="col-span-2">
            <TextInput id="np-barcode" inputMode="numeric" value={newProduct.barcode} onChange={(e) => setNewProduct((p) => ({ ...p, barcode: e.target.value.replace(/\D/g, "") }))} />
          </Field>
        </div>
      ) : null}

      <div className="grid grid-cols-[1fr_auto] items-end gap-2">
        <Field label="Miktar" htmlFor="lot-qty">
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" size="icon-lg" className="size-12" aria-label="Azalt" onClick={() => set({ quantity: Math.max(0, round(v.quantity - 1)) })}>
              <Minus />
            </Button>
            <TextInput
              id="lot-qty"
              inputMode="decimal"
              className="text-center tabular-nums"
              value={String(v.quantity).replace(".", ",")}
              onChange={(e) => set({ quantity: parseDecimal(e.target.value) ?? 0 })}
            />
            <Button type="button" variant="outline" size="icon-lg" className="size-12" aria-label="Artır" onClick={() => set({ quantity: round(v.quantity + 1) })}>
              <Plus />
            </Button>
          </div>
        </Field>
        <Field label="Birim" htmlFor="lot-unit">
          <NativeSelect id="lot-unit" className="w-28" value={v.unit} onChange={(e) => set({ unit: e.target.value })} options={unitOptions.map((u) => ({ value: u, label: u }))} />
        </Field>
      </div>

      <Field label="Tarih türü" hint={dateTypeHelp[v.dateType]}>
        <ChoiceChips
          ariaLabel="Tarih türü"
          options={(["TETT", "STT", "SKT", "check", "none"] as const).map((t) => ({ value: t, label: dateTypeLabel[t] }))}
          value={v.dateType}
          onChange={(t) => set({ dateType: t as LotFormValue["dateType"] })}
        />
      </Field>

      {v.dateType !== "none" ? (
        <Field label="Tarih" hint="Ambalajda gün yazmıyorsa yalnızca ay/yıl seçin.">
          <div className="flex gap-2">
            <Button type="button" variant="outline" className="h-12 flex-1 justify-start text-base" onClick={() => setPickerOpen(true)} data-testid="lot-date-button">
              <CalendarDays /> {v.expiresOn ? formatLotDate(v.expiresOn, v.datePrecision) : "Tarih seç"}
            </Button>
            {v.expiresOn ? (
              <Button type="button" variant="ghost" size="icon-lg" className="size-12" aria-label="Tarihi temizle" onClick={() => set({ expiresOn: null, datePrecision: null })}>
                <X />
              </Button>
            ) : null}
          </div>
        </Field>
      ) : null}

      <Field label="Konum" htmlFor="lot-location">
        <NativeSelect
          id="lot-location"
          value={v.locationId ?? ""}
          onChange={(e) => set({ locationId: e.target.value || null })}
          placeholder="Konum seçilmedi"
          options={locations.map((l) => ({ value: l.id, label: l.name }))}
        />
      </Field>

      <Field label="Durum">
        <ChoiceChips
          ariaLabel="Durum"
          options={[
            { value: "active", label: "Stokta" },
            { value: "opened", label: "Açıldı" },
            { value: "in_bag", label: "Acil çantada" },
          ]}
          value={["active", "opened", "in_bag"].includes(v.status) ? v.status : "active"}
          onChange={(s) => set({ status: s as LotFormValue["status"] })}
        />
      </Field>
      {v.status === "opened" ? (
        <Field label="Açıldıktan sonra kaç gün içinde tüketilmeli?" htmlFor="lot-within" hint="Ambalajın üzerindeki bilgiye göre.">
          <TextInput
            id="lot-within"
            inputMode="numeric"
            value={v.useWithinDaysAfterOpen ?? ""}
            onChange={(e) => set({ useWithinDaysAfterOpen: e.target.value ? Number(e.target.value.replace(/\D/g, "")) : null })}
          />
        </Field>
      ) : null}

      <div className="grid grid-cols-2 gap-2">
        <Field label="Fiyat (₺)" htmlFor="lot-price">
          <TextInput id="lot-price" inputMode="decimal" value={v.price != null ? String(v.price).replace(".", ",") : ""} onChange={(e) => set({ price: parseDecimal(e.target.value) })} />
        </Field>
      </div>
      <Field label="Not" htmlFor="lot-note">
        <TextArea id="lot-note" value={v.note ?? ""} onChange={(e) => set({ note: e.target.value })} maxLength={500} />
      </Field>

      <FormError message={error} />
      <StickyActions>
        <Button type="button" variant="outline" className="h-12 flex-1" onClick={() => router.back()} disabled={pending}>
          Vazgeç
        </Button>
        <Button type="button" className="h-12 flex-[2]" onClick={submit} disabled={pending} data-testid="lot-save">
          {pending ? "Kaydediliyor…" : editing ? "Kaydet" : "Stoğa ekle"}
        </Button>
      </StickyActions>

      <Drawer open={pickerOpen} onOpenChange={setPickerOpen}>
        <DrawerContent>
          <DrawerHeader>
            <DrawerTitle>Son tarih</DrawerTitle>
            <DrawerDescription>Yıl seçili; aya dokunmanız yeterli.</DrawerDescription>
          </DrawerHeader>
          <div className="px-4 pb-8">
            <MonthYearPicker
              value={dateValue}
              today={today}
              onSelect={(d) => {
                set({ expiresOn: d.iso, datePrecision: d.precision });
                setPickerOpen(false);
              }}
            />
          </div>
        </DrawerContent>
      </Drawer>
    </div>
  );
}

function round(n: number) {
  return Math.round(n * 1000) / 1000;
}
