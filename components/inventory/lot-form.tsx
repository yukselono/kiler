"use client";

import { CalendarDays, Minus, Pencil, Plus, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { createLotAction, updateLotAction } from "@/app/(app)/envanter/actions";
import { createProductAction, itemForLinkAction } from "@/app/(app)/envanter/product-actions";
import { ChoiceChips, Field, FormError, inputClass, NativeSelect, StickyActions, TextArea, TextInput } from "@/components/app/form";
import { parseDecimal } from "@/components/app/household-editors";
import { type DateValue, MonthYearPicker } from "@/components/app/month-year-picker";
import { showSettledToast } from "@/components/app/settled-toast";
import { useAction } from "@/components/app/use-action";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import type { ActionResult } from "@/lib/actions/result";
import { formatLotDate } from "@/lib/dates";
import { STOVE_RULE, VALVE_CONSUMABLE_RULES } from "@/lib/engine/valve";
import { dateTypeHelp, dateTypeLabel, formatNumber } from "@/lib/i18n/tr";
import { productTitle } from "@/lib/inventory/title";
import type { SettledListItem } from "@/lib/list-settle";
import { fillFromLink, type LinkProduct } from "@/lib/product-link";
import type { ReceiptCategory } from "@/lib/receipt/lines";
import { LinkFill } from "./link-fill";
import { EMPTY_PRODUCT, ProductEditDrawer, ProductFields, productFieldsFrom, productPayload } from "./product-editor";

export interface CatalogOption {
  id: string;
  name: string;
  category: string;
  unit: string;
  dateTypeDefault: "STT" | "TETT" | "SKT" | "none";
  packSize: number | null;
  packUnit: string | null;
  /** Ocak/kartuş kalemlerinde katalog valf tipi */
  valveType?: string | null;
  ruleKey?: string | null;
  /** Hanenin kendi açtığı kalem */
  custom?: boolean;
}
export interface ProductOption {
  id: string;
  catalogItemId: string | null;
  brand: string | null;
  name: string;
  packSize: number | null;
  packUnit: string | null;
  kcalPerPack?: number | null;
  valveType?: string | null;
  barcode?: string | null;
  /** null: genel ürün (düzenlenemez) */
  householdId?: string | null;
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
/** Bağlantıdaki ürüne uyan kalem yok: kaydederken açılır */
const NEW_ITEM = "__new_item__";

export function LotForm({
  catalog,
  products,
  locations,
  today,
  initial,
  link,
}: {
  catalog: CatalogOption[];
  products: ProductOption[];
  locations: { id: string; name: string }[];
  today: string;
  initial?: Partial<LotFormValue>;
  /** Ürün bağlantısından doldurma; yapay zekâ kapalıysa null */
  link?: { householdId: string; focus: boolean } | null;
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
  const [newProduct, setNewProduct] = useState(EMPTY_PRODUCT);
  // Düzenlenen ürünlerin yerel kopyası (sayfa yenilenmeden listede görünsün)
  const [productEdits, setProductEdits] = useState<Record<string, ProductOption>>({});
  const [editOpen, setEditOpen] = useState(false);
  const [productChoice, setProductChoice] = useState<string>(initial?.productId ?? "");
  const [newItem, setNewItem] = useState<{ name: string; category: ReceiptCategory } | null>(null);
  const [itemFromLink, setItemFromLink] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { pending, run } = useAction();
  const set = (patch: Partial<LotFormValue>) => setV((x) => ({ ...x, ...patch }));

  const item = catalog.find((c) => c.id === v.catalogItemId) ?? null;
  const itemProducts = products.map((p) => productEdits[p.id] ?? p).filter((p) => p.catalogItemId === v.catalogItemId);
  const selectedProduct = itemProducts.find((p) => p.id === productChoice) ?? null;
  const ruleKey = item?.ruleKey ?? "";
  const showValve = !!item?.valveType || ruleKey === STOVE_RULE || VALVE_CONSUMABLE_RULES.has(ruleKey);
  const unitOptions = Array.from(new Set([item?.unit, v.unit, ...UNITS].filter(Boolean) as string[]));
  const categories = useMemo(() => {
    const map = new Map<string, CatalogOption[]>();
    for (const c of catalog) map.set(c.category, [...(map.get(c.category) ?? []), c]);
    return [...map.entries()];
  }, [catalog]);

  function chooseItem(id: string) {
    const c = catalog.find((x) => x.id === id);
    setItemFromLink(false);
    // Bağlantıdan ya da elle girilen yeni ürün, kalem değişince kaybolmasın; birimi de onun paketidir
    const keep = productChoice === NEW_PRODUCT && !!newProduct.name.trim();
    if (!keep) setProductChoice("");
    set({
      catalogItemId: id,
      productId: null,
      unit: keep ? v.unit : (c?.unit ?? v.unit),
      dateType: editing || id === NEW_ITEM ? v.dateType : (c?.dateTypeDefault ?? "none"),
    });
  }

  /** Okunan ürünü forma yazar; miktar ve kalem değiştiyse söyler. */
  function fill(p: LinkProduct): string[] {
    const f = fillFromLink(p, editing ? { quantity: v.quantity, unit: v.unit } : null);
    // Kullanıcının seçtiği kalem kalır; fişten belirsiz adla açılmış hane kalemi ise ürüne göre değişir
    const keepItem = !!item && !itemFromLink && !(editing && item.custom);
    const matched = keepItem ? item : (catalog.find((c) => c.id === p.catalogItemId) ?? null);
    const dateDefault = matched ? matched.dateTypeDefault : p.category === "Gıda" || p.category === "Su" ? "TETT" : p.category === "Sağlık" ? "SKT" : "none";
    setNewItem({ name: p.name, category: p.category });
    setItemFromLink(!keepItem);
    setProductChoice(NEW_PRODUCT);
    setNewProduct(productFieldsFrom({ ...f, url: p.url }));
    set({
      catalogItemId: matched?.id ?? NEW_ITEM,
      productId: null,
      quantity: f.quantity,
      unit: f.unit,
      dateType: editing && (v.expiresOn || v.dateType !== "none") ? v.dateType : dateDefault,
      ...(!editing && v.price == null && p.price != null ? { price: p.price } : {}),
    });
    const notes: string[] = [];
    if (editing && (f.quantity !== v.quantity || f.unit !== v.unit)) {
      notes.push(`Miktar ${formatNumber(v.quantity, 2)} ${v.unit} yerine ${formatNumber(f.quantity, 2)} ${f.unit} oldu, çünkü paketin içinde birden çok var.`);
    }
    if (editing && !keepItem && item) notes.push(`Kalem “${item.name}” yerine “${matched?.name ?? p.name}” oldu.`);
    return notes;
  }

  function submit() {
    setError(null);
    if (!v.catalogItemId) return setError("Bir kalem seçin.");
    if (!(v.quantity >= 0)) return setError("Miktar geçersiz.");
    const np = productChoice === NEW_PRODUCT ? productPayload(newProduct) : null;
    if (np && !np.ok) return setError(np.error);
    // Önce ürün (paket kalorisi ve valf tipiyle), sonra lot; ikisi tek işlem gibi çalıştırılır.
    void run(
      async (): Promise<ActionResult<{ id: string; conflicts: string[]; settled: SettledListItem[] }>> => {
        let catalogItemId = v.catalogItemId;
        if (catalogItemId === NEW_ITEM && newItem) {
          const opened = await itemForLinkAction({ ...newItem, unit: v.unit, lotId: initial?.id ?? null });
          if (!opened.ok) return opened;
          catalogItemId = opened.data;
        }
        let productId = productChoice && productChoice !== NEW_PRODUCT ? productChoice : null;
        if (np?.ok) {
          const created = await createProductAction({ catalogItemId, ...np.data });
          if (!created.ok) return created;
          productId = created.data;
          setProductChoice(created.data);
          setNewProduct(EMPTY_PRODUCT);
        }
        const base = {
          catalogItemId,
          productId,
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
        if (editing && initial?.id) {
          const res = await updateLotAction(initial.id, base, initial.version);
          return res.ok ? { ok: true, data: { id: initial.id, conflicts: res.data, settled: [] } } : res;
        }
        const res = await createLotAction({ ...base, orderLineId: initial?.orderLineId ?? null });
        return res.ok ? { ok: true, data: { ...res.data, conflicts: [] } } : res;
      },
      {
        onError: setError,
        success: (d) => (d.conflicts.length ? null : editing ? "Lot güncellendi." : "Stoğa eklendi."),
        onSuccess: (d) => {
          if (d.conflicts.length) toast.warning(`Bu alanlar başka biri tarafından da değiştirilmişti: ${d.conflicts.join(", ")}. Sizin değeriniz kaydedildi.`);
          showSettledToast(d.settled);
          router.push(`/envanter/${d.id}`);
        },
      },
    );
  }

  const dateValue: DateValue = v.expiresOn ? { iso: v.expiresOn, precision: v.datePrecision ?? "day" } : null;

  return (
    <div className="space-y-5" data-testid="lot-form">
      {link ? <LinkFill householdId={link.householdId} autoFocus={link.focus} exclude={editing && firstItem?.custom ? firstItem.id : null} onFill={fill} /> : null}

      <Field label="Kalem" htmlFor="lot-item" hint={v.catalogItemId === NEW_ITEM ? "Katalogda karşılığı yok; kayıt bu adla size özel bir kalemde durur." : item ? `Birim: ${item.unit}${item.packSize ? ` · paket ${item.packSize} ${item.packUnit ?? ""}` : ""}` : "Ne ekliyorsunuz?"}>
        <select
          id="lot-item"
          className={inputClass}
          value={v.catalogItemId}
          onChange={(e) => chooseItem(e.target.value)}
        >
          <option value="">Kalem seçin…</option>
          {newItem && (itemFromLink || v.catalogItemId === NEW_ITEM) ? (
            <option value={NEW_ITEM}>
              Yeni kalem: {newItem.name} ({newItem.category})
            </option>
          ) : null}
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
                label: [
                  productTitle(p),
                  p.packSize ? `${formatNumber(p.packSize, 2)} ${p.packUnit ?? ""}` : "",
                  p.kcalPerPack ? `· ${formatNumber(p.kcalPerPack, 0)} kcal` : "",
                ]
                  .filter(Boolean)
                  .join(" "),
              })),
              { value: NEW_PRODUCT, label: "+ Yeni ürün…" },
            ]}
          />
        </Field>
      ) : null}

      {selectedProduct?.householdId ? (
        <>
          <Button type="button" variant="ghost" className="h-11 px-2" onClick={() => setEditOpen(true)} data-testid="product-edit">
            <Pencil /> Ürünü düzenle (paket, kalori{showValve ? ", valf" : ""})
          </Button>
          {editOpen ? (
            <ProductEditDrawer
              key={selectedProduct.id}
              productId={selectedProduct.id}
              initial={productFieldsFrom(selectedProduct)}
              open={editOpen}
              onOpenChange={setEditOpen}
              showValve={showValve}
              catalogValve={item?.valveType}
              onSaved={(f) => {
                const d = productPayload(f);
                if (d.ok) setProductEdits((m) => ({ ...m, [selectedProduct.id]: { ...selectedProduct, ...d.data } }));
              }}
            />
          ) : null}
        </>
      ) : null}

      {productChoice === NEW_PRODUCT ? (
        <div className="rounded-xl border p-3">
          <ProductFields idPrefix="np" value={newProduct} onChange={setNewProduct} showValve={showValve} catalogValve={item?.valveType} />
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
