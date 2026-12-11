"use client";

/**
 * Sipariş çekmeceleri (SPEC §5.7):
 * - Teslim al: stoğa geçirme çekmecesi (`StockDrawer`) → lot oluşur, satır "geldi" olur; elle yazılmış satır seçilen
 *   kaleme bağlanır. Zaten stokta olan ya da envantere girmeyen ürün stoğa eklenmeden teslim alınır.
 * - Satırı düzenle: ad, adet, tutar, teslim tarihi, katalog kalemi.
 * - Siparişi düzenle: site, sipariş no, tarih, not.
 */
import { useState } from "react";
import { updateOrderAction, updateOrderLineAction } from "@/app/(app)/siparisler/actions";
import { Field, FormError, TextArea, TextInput } from "@/components/app/form";
import { parseDecimal } from "@/components/app/household-editors";
import { useAction } from "@/components/app/use-action";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerDescription, DrawerFooter, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { orderStockDefaults, suggestItem } from "@/lib/catalog/picker";
import { CatalogPicker, type PickerItem } from "./catalog-picker";
import { type StockCatalogItem, StockDrawer } from "./stock-drawer";

export type OrderCatalogItem = StockCatalogItem;

export interface OrderLineView {
  id: string;
  title: string;
  quantity: number;
  amount: number | null;
  eta: string | null;
  receivedOn: string | null;
  catalogItemId: string | null;
  itemName: string | null;
}

export function ReceiveDrawer({
  line,
  item,
  catalog,
  skip,
  locations,
  today,
  open,
  onOpenChange,
}: {
  line: OrderLineView;
  /** Satırın bağlı olduğu kalem; elle yazılmış satırda null (çekmecede seçilir) */
  item: OrderCatalogItem | null;
  catalog: readonly OrderCatalogItem[];
  skip: { pending: boolean; onSkip: () => void };
  locations: { id: string; name: string }[];
  today: string;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  return (
    <StockDrawer
      title={`Teslim alındı: ${line.title}`}
      item={item ?? suggestItem(catalog, line.title)}
      choices={item ? undefined : catalog}
      query={line.title}
      skip={{ label: "Stoğa eklemeden teslim al", ...skip }}
      defaultsFor={(i) => orderStockDefaults(i, line)}
      source={{ orderLineId: line.id }}
      success={(i) => `${i.name} stoğa eklendi; satır teslim alındı.`}
      locations={locations}
      today={today}
      open={open}
      onOpenChange={onOpenChange}
    />
  );
}

export function LineEditDrawer({
  line,
  items,
  open,
  onOpenChange,
}: {
  line: OrderLineView;
  items: readonly PickerItem[];
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const [form, setForm] = useState({
    title: line.title,
    quantity: String(line.quantity).replace(".", ","),
    amount: line.amount != null ? String(line.amount).replace(".", ",") : "",
    eta: line.eta ?? "",
    catalogItemId: line.catalogItemId,
  });
  const [error, setError] = useState<string | null>(null);
  const { pending, run } = useAction();

  function save() {
    const quantity = parseDecimal(form.quantity);
    if (!form.title.trim()) return setError("Ürün adını yazın.");
    if (!quantity || quantity <= 0) return setError("Adet sıfırdan büyük olmalı.");
    const amount = form.amount.trim() ? parseDecimal(form.amount) : null;
    if (form.amount.trim() && (amount === null || amount < 0)) return setError("Tutar geçersiz.");
    setError(null);
    run(
      () =>
        updateOrderLineAction(line.id, {
          title: form.title.trim(),
          quantity,
          amount,
          eta: form.eta || null,
          catalogItemId: form.catalogItemId,
        }),
      { success: "Satır güncellendi.", errorToast: false, onError: setError, onSuccess: () => onOpenChange(false) },
    );
  }

  const id = (k: string) => `le-${k}-${line.id}`;
  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent className="max-h-[92dvh]">
        <DrawerHeader>
          <DrawerTitle>Satırı düzenle</DrawerTitle>
          <DrawerDescription>Katalog kalemini bağlarsanız teslim alırken seçili gelir.</DrawerDescription>
        </DrawerHeader>
        <div className="space-y-3 overflow-y-auto px-4 pb-2">
          <Field label="Ürün" htmlFor={id("title")}>
            <TextInput id={id("title")} value={form.title} maxLength={200} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Adet" htmlFor={id("qty")}>
              <TextInput id={id("qty")} inputMode="decimal" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} />
            </Field>
            <Field label="Tutar ₺" htmlFor={id("amount")}>
              <TextInput id={id("amount")} inputMode="decimal" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />
            </Field>
          </div>
          <Field label="Tahmini teslim" htmlFor={id("eta")}>
            <TextInput id={id("eta")} type="date" value={form.eta} onChange={(e) => setForm({ ...form, eta: e.target.value })} />
          </Field>
          <div className="space-y-1.5">
            <p className="text-sm font-medium">Katalog kalemi</p>
            <CatalogPicker items={items} value={form.catalogItemId} initialQuery={form.title} onChange={(catalogItemId) => setForm({ ...form, catalogItemId })} />
          </div>
          <FormError message={error} />
        </div>
        <DrawerFooter>
          <Button className="h-12" disabled={pending} onClick={save} data-testid="line-edit-save">
            {pending ? "Kaydediliyor…" : "Kaydet"}
          </Button>
          <Button variant="outline" className="h-12" disabled={pending} onClick={() => onOpenChange(false)}>
            Vazgeç
          </Button>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
}

export function OrderEditDrawer({
  order,
  open,
  onOpenChange,
}: {
  order: { id: string; site: string; orderNo: string | null; orderedOn: string | null; note: string | null };
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const [form, setForm] = useState({ site: order.site, orderNo: order.orderNo ?? "", orderedOn: order.orderedOn ?? "", note: order.note ?? "" });
  const [error, setError] = useState<string | null>(null);
  const { pending, run } = useAction();

  function save() {
    setError(null);
    run(
      () =>
        updateOrderAction(order.id, {
          site: form.site.trim(),
          orderNo: form.orderNo.trim() || null,
          orderedOn: form.orderedOn || null,
          note: form.note.trim() || null,
        }),
      { success: "Sipariş güncellendi.", errorToast: false, onError: setError, onSuccess: () => onOpenChange(false) },
    );
  }

  const id = (k: string) => `oe-${k}-${order.id}`;
  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent className="max-h-[92dvh]">
        <DrawerHeader>
          <DrawerTitle>Siparişi düzenle</DrawerTitle>
          <DrawerDescription>Satırları kendi &quot;Düzenle&quot; düğmeleriyle değiştirin.</DrawerDescription>
        </DrawerHeader>
        <div className="space-y-3 overflow-y-auto px-4 pb-2">
          <Field label="Site / mağaza" htmlFor={id("site")}>
            <TextInput id={id("site")} value={form.site} maxLength={80} onChange={(e) => setForm({ ...form, site: e.target.value })} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Sipariş no" htmlFor={id("no")}>
              <TextInput id={id("no")} value={form.orderNo} maxLength={80} onChange={(e) => setForm({ ...form, orderNo: e.target.value })} />
            </Field>
            <Field label="Sipariş tarihi" htmlFor={id("date")}>
              <TextInput id={id("date")} type="date" value={form.orderedOn} onChange={(e) => setForm({ ...form, orderedOn: e.target.value })} />
            </Field>
          </div>
          <Field label="Not" htmlFor={id("note")}>
            <TextArea id={id("note")} value={form.note} maxLength={500} onChange={(e) => setForm({ ...form, note: e.target.value })} />
          </Field>
          <FormError message={error} />
        </div>
        <DrawerFooter>
          <Button className="h-12" disabled={pending} onClick={save}>
            {pending ? "Kaydediliyor…" : "Kaydet"}
          </Button>
          <Button variant="outline" className="h-12" disabled={pending} onClick={() => onOpenChange(false)}>
            Vazgeç
          </Button>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
}
