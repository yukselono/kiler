"use client";

/**
 * Stoğa geçirme çekmecesi: miktar, son tarih ve konum → lot oluşur. Üç yerden açılır:
 * - Sipariş satırı teslim alınınca (SPEC §5.7): satır "geldi" olur (`ReceiveDrawer`).
 * - Alışveriş listesinde alınan kalemden (SPEC §5.6).
 * - Plandaki kalemden (SPEC §5.4).
 * Satır elle yazılmışsa (katalog kalemine bağlı değilse) önce kalem seçilir; adı bir kaleme uyuyorsa seçili gelir.
 */
import { Minus, PackageCheck, Plus } from "lucide-react";
import { type ReactNode, useState } from "react";
import { createLotAction } from "@/app/(app)/envanter/actions";
import { Field, FormError, NativeSelect, TextInput } from "@/components/app/form";
import { parseDecimal } from "@/components/app/household-editors";
import { type DateValue, MonthYearPicker } from "@/components/app/month-year-picker";
import { showSettledToast } from "@/components/app/settled-toast";
import { useAction } from "@/components/app/use-action";
import { DateTypeChips } from "@/components/tur/date-drawer";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerDescription, DrawerFooter, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import type { StockDefaults } from "@/lib/catalog/picker";
import { formatLotDate } from "@/lib/dates";
import { formatNumber } from "@/lib/i18n/tr";
import { type DatedType, defaultDateType, roundQty } from "@/lib/offline/view";
import { CatalogPicker, type PickerItem } from "./catalog-picker";

export interface StockCatalogItem extends PickerItem {
  unit: string;
  dateTypeDefault: "STT" | "TETT" | "SKT" | "none";
  packSize: number | null;
  packUnit: string | null;
}

interface StockDrawerProps {
  title: string;
  /** Stoğa geçen kalem; elle yazılmış satırda öneri ya da null */
  item: StockCatalogItem | null;
  /** Verilirse kalem çekmecede seçilebilir (katalog kalemine bağlı olmayan satır) */
  choices?: readonly StockCatalogItem[];
  /** Kalem aramasına önerilen metin */
  query?: string;
  /** Seçilen kalem için miktar önerisi */
  defaultsFor: (item: StockCatalogItem) => StockDefaults;
  /** Lotun karşıladığı satır; plandan doğrudan eklemede yok */
  source?: { orderLineId: string } | { listItemId: string };
  /** Acil çanta planından eklenen stok çantaya girer */
  inBag?: boolean;
  /** Bildirim; `orderReceived`: bir sipariş satırı da teslim alındı */
  success: (item: StockCatalogItem, orderReceived: boolean) => string;
  /** Stoğa eklemeden bitirmek için düğme (envanterde karşılığı olmayan ürün) */
  skip?: { label: string; pending: boolean; onSkip: () => void };
  locations: { id: string; name: string }[];
  today: string;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}

export function StockDrawer(props: StockDrawerProps) {
  const { title, choices, query, skip, open, onOpenChange } = props;
  const [item, setItem] = useState(props.item);
  const picker = choices ? (
    <div className="space-y-1.5">
      <p className="text-sm font-medium">Envanterdeki kalem</p>
      <CatalogPicker
        items={choices}
        value={item?.id ?? null}
        initialQuery={query}
        label="Envanterdeki kalem"
        placeholder="Kalem seçin"
        description="Ürün bu kalemin stoğuna eklenir."
        clearable={false}
        onChange={(id) => setItem(choices.find((c) => c.id === id) ?? null)}
      />
    </div>
  ) : null;
  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent className="max-h-[92dvh]">
        <DrawerHeader>
          <DrawerTitle>{title}</DrawerTitle>
          <DrawerDescription>
            {item
              ? `${item.name} stoğuna eklenir. ${item.dateTypeDefault !== "none" ? "Ambalajdaki son tarihi seçin (çoğunda ay/yıl yeterli)." : ""}`
              : "Bu satır elle yazılmış. Envanterde hangi kaleme ekleneceğini seçin."}
          </DrawerDescription>
        </DrawerHeader>
        {item ? (
          // Kalem değişince miktar ve tarih önerileri yeniden kurulur
          <StockForm key={item.id} {...props} item={item} picker={picker} />
        ) : (
          <>
            <div className="px-4 pb-2">{picker}</div>
            <DrawerFooter>
              <SkipButton skip={skip} />
              <Button variant="outline" className="h-12" disabled={skip?.pending} onClick={() => onOpenChange(false)}>
                Vazgeç
              </Button>
            </DrawerFooter>
          </>
        )}
      </DrawerContent>
    </Drawer>
  );
}

function SkipButton({ skip, disabled = false }: { skip: StockDrawerProps["skip"]; disabled?: boolean }) {
  return skip ? (
    <Button variant="ghost" className="h-12" disabled={disabled || skip.pending} onClick={skip.onSkip}>
      {skip.label}
    </Button>
  ) : null;
}

function StockForm({
  item,
  picker,
  defaultsFor,
  source,
  inBag = false,
  success,
  skip,
  locations,
  today,
  onOpenChange,
}: Omit<StockDrawerProps, "item"> & { item: StockCatalogItem; picker: ReactNode }) {
  const defaults = defaultsFor(item);
  const tracksDate = item.dateTypeDefault !== "none";
  const [quantity, setQuantity] = useState(String(defaults.quantity).replace(".", ","));
  const [dateType, setDateType] = useState<DatedType>(defaultDateType(null, item));
  const [date, setDate] = useState<DateValue>(null);
  const [locationId, setLocationId] = useState(locations.length === 1 ? locations[0].id : "");
  const [error, setError] = useState<string | null>(null);
  const { pending, run } = useAction();
  const qty = parseDecimal(quantity);
  const sourceId = !source ? item.id : "orderLineId" in source ? source.orderLineId : source.listItemId;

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
          status: inBag ? "in_bag" : "active",
          acquiredOn: today,
          ...source,
        }),
      {
        success: (d) => success(item, d.orderReceived),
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
    <>
      <div className="space-y-5 overflow-y-auto px-4 pb-2" data-testid="stock-drawer">
        {picker}
        <Field label={`Miktar (${defaults.unit})`} htmlFor={`stk-qty-${sourceId}`} hint={defaults.step > 1 ? `Her dokunuş bir paket: ${formatNumber(defaults.step, 2)} ${defaults.unit}` : undefined}>
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" size="icon-lg" className="size-12" aria-label="Azalt" onClick={() => bump(-1)}>
              <Minus />
            </Button>
            <TextInput
              id={`stk-qty-${sourceId}`}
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
              <span className="font-normal text-muted-foreground" data-testid="stock-date">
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
          <Field label="Konum" htmlFor={`stk-loc-${sourceId}`}>
            <NativeSelect
              id={`stk-loc-${sourceId}`}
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
        <Button className="h-12" disabled={pending || skip?.pending} onClick={save} data-testid="stock-save">
          <PackageCheck /> {pending ? "Kaydediliyor…" : "Stoğa ekle"}
        </Button>
        <SkipButton skip={skip} disabled={pending} />
        <Button variant="outline" className="h-12" disabled={pending || skip?.pending} onClick={() => onOpenChange(false)}>
          Vazgeç
        </Button>
      </DrawerFooter>
    </>
  );
}
