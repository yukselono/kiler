"use client";

/**
 * Sipariş çekmeceleri (SPEC §5.7):
 * - Teslim al: kaleme bağlı satır için miktar, tarih türü, ay/yıl ve konum → lot oluşur, satır "geldi" olur.
 * - Satırı düzenle: ad, adet, tutar, teslim tarihi, katalog kalemi.
 * - Siparişi düzenle: site, sipariş no, tarih, not.
 */
import { Minus, PackageCheck, Plus } from "lucide-react";
import { useState } from "react";
import { createLotAction } from "@/app/(app)/envanter/actions";
import { updateOrderAction, updateOrderLineAction } from "@/app/(app)/siparisler/actions";
import { Field, FormError, NativeSelect, TextArea, TextInput } from "@/components/app/form";
import { parseDecimal } from "@/components/app/household-editors";
import { type DateValue, MonthYearPicker } from "@/components/app/month-year-picker";
import { showSettledToast } from "@/components/app/settled-toast";
import { useAction } from "@/components/app/use-action";
import { DateTypeChips } from "@/components/tur/date-drawer";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerDescription, DrawerFooter, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { formatLotDate } from "@/lib/dates";
import { formatNumber } from "@/lib/i18n/tr";
import { receiveDefaults } from "@/lib/catalog/picker";
import { type DatedType, defaultDateType, roundQty } from "@/lib/offline/view";
import { CatalogPicker, type PickerItem } from "./catalog-picker";

export interface OrderCatalogItem extends PickerItem {
  unit: string;
  dateTypeDefault: "STT" | "TETT" | "SKT" | "none";
  packSize: number | null;
  packUnit: string | null;
}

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
  locations,
  today,
  open,
  onOpenChange,
}: {
  line: OrderLineView;
  item: OrderCatalogItem;
  locations: { id: string; name: string }[];
  today: string;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const defaults = receiveDefaults(item, line.quantity);
  const tracksDate = item.dateTypeDefault !== "none";
  const [quantity, setQuantity] = useState(String(defaults.quantity).replace(".", ","));
  const [dateType, setDateType] = useState<DatedType>(defaultDateType(null, item));
  const [date, setDate] = useState<DateValue>(null);
  const [locationId, setLocationId] = useState(locations.length === 1 ? locations[0].id : "");
  const [error, setError] = useState<string | null>(null);
  const { pending, run } = useAction();
  const qty = parseDecimal(quantity);

  function bump(dir: 1 | -1) {
    const next = roundQty((qty ?? 0) + dir * defaults.step);
    setQuantity(String(Math.max(defaults.step, next)).replace(".", ","));
  }

  function save() {
    if (!qty || qty <= 0) return setError("Geçerli bir miktar girin.");
    setError(null);
    run(
      () =>
        createLotAction({
          catalogItemId: item.id,
          quantity: qty,
          unit: defaults.unit,
          dateType: tracksDate ? dateType : "none",
          expiresOn: tracksDate ? (date?.iso ?? null) : null,
          datePrecision: tracksDate && date ? date.precision : null,
          locationId: locationId || null,
          status: "active",
          acquiredOn: today,
          orderLineId: line.id,
        }),
      {
        success: `${item.name} stoğa eklendi; satır teslim alındı.`,
        errorToast: false,
        onError: setError,
        onSuccess: (d) => {
          showSettledToast(d.settled);
          onOpenChange(false);
        },
      },
    );
  }

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent className="max-h-[92dvh]">
        <DrawerHeader>
          <DrawerTitle>Teslim alındı: {line.title}</DrawerTitle>
          <DrawerDescription>
            {item.name} stoğuna eklenir. {tracksDate ? "Ambalajdaki son tarihi seçin (çoğunda ay/yıl yeterli)." : ""}
          </DrawerDescription>
        </DrawerHeader>
        <div className="space-y-5 overflow-y-auto px-4 pb-2" data-testid="receive-drawer">
          <Field label={`Miktar (${defaults.unit})`} htmlFor={`rcv-qty-${line.id}`} hint={defaults.step > 1 ? `Her dokunuş bir paket: ${formatNumber(defaults.step, 2)} ${defaults.unit}` : undefined}>
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" size="icon-lg" className="size-12" aria-label="Azalt" onClick={() => bump(-1)}>
                <Minus />
              </Button>
              <TextInput
                id={`rcv-qty-${line.id}`}
                inputMode="decimal"
                className="text-center tabular-nums"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
              />
              <Button type="button" variant="outline" size="icon-lg" className="size-12" aria-label="Artır" onClick={() => bump(1)}>
                <Plus />
              </Button>
            </div>
          </Field>

          {tracksDate ? (
            <section className="space-y-3" aria-label="Son tarih">
              <p className="text-sm font-medium">
                Son tarih{" "}
                <span className="font-normal text-muted-foreground" data-testid="receive-date">
                  {date ? `· ${formatLotDate(date.iso, date.precision)}` : "(isteğe bağlı)"}
                </span>
              </p>
              <DateTypeChips value={dateType} onChange={setDateType} />
              <MonthYearPicker value={date} today={today} onSelect={setDate} />
              {date ? (
                <Button type="button" variant="ghost" className="h-11" onClick={() => setDate(null)}>
                  Tarihi temizle
                </Button>
              ) : null}
            </section>
          ) : null}

          {locations.length ? (
            <Field label="Konum" htmlFor={`rcv-loc-${line.id}`}>
              <NativeSelect
                id={`rcv-loc-${line.id}`}
                value={locationId}
                onChange={(e) => setLocationId(e.target.value)}
                placeholder="Konum seçilmedi"
                options={locations.map((l) => ({ value: l.id, label: l.name }))}
              />
            </Field>
          ) : null}
          <FormError message={error} />
        </div>
        <DrawerFooter>
          <Button className="h-12" disabled={pending} onClick={save} data-testid="receive-save">
            <PackageCheck /> {pending ? "Kaydediliyor…" : "Stoğa ekle"}
          </Button>
          <Button variant="outline" className="h-12" disabled={pending} onClick={() => onOpenChange(false)}>
            Vazgeç
          </Button>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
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
          <DrawerDescription>Kaleme bağlı satır teslim alınınca stoğa eklenir.</DrawerDescription>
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
