"use client";

import { Check, CheckCheck, ExternalLink, PackageCheck, PackagePlus, Pencil, Plus, Share2, ShoppingCart, Trash2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  addManualListItemAction,
  clearCheckedAction,
  createOrderFromListAction,
  deleteListItemAction,
  renameStoreAction,
  restoreListItemAction,
  toggleListItemAction,
  updateListItemAction,
} from "@/app/(app)/liste/actions";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { Field, TextArea, TextInput } from "@/components/app/form";
import { StoreInput } from "@/components/app/store-input";
import { useStartParam } from "@/components/app/use-start-param";
import { type RunOptions, useAction } from "@/components/app/use-action";
import { parseDecimal } from "@/components/app/household-editors";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerDescription, DrawerFooter, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import type { ActionResult } from "@/lib/actions/result";
import { listStockDefaults, suggestItem } from "@/lib/catalog/picker";
import { formatDateTr } from "@/lib/dates";
import { formatNumber } from "@/lib/i18n/tr";
import { cn } from "@/lib/utils";
import { type StockCatalogItem, StockDrawer } from "./stock-drawer";

export interface ListRow {
  id: string;
  catalogItemId: string | null;
  title: string;
  quantity: number;
  unit: string;
  store: string;
  link: string | null;
  note: string | null;
  checked: boolean;
  /** Alındı işaretlendiği gün */
  checkedOn: string | null;
  /** Alındıktan sonra stoğa da girdi */
  stocked: boolean;
  /** Geçmiş alışverişlerde gösterilir: stoğa girdi ya da üzerinden uzun süre geçti */
  past: boolean;
  priority: "kritik" | "onemli" | "iyi" | "doktora" | null;
}

const priorityRank = { kritik: 0, onemli: 1, iyi: 2, doktora: 3 } as const;

/** "Alındı" bildirimi bu kadar açık kalır: "Stoğa ekle"ye dokunmaya yetecek süre. */
const BOUGHT_TOAST_MS = 8000;

export function ShoppingList({
  items,
  writable,
  today,
  catalog,
  locations,
}: {
  items: ListRow[];
  writable: boolean;
  today: string;
  /** Alınan kalemi stoğa geçirmek için */
  catalog: StockCatalogItem[];
  locations: { id: string; name: string }[];
}) {
  const { pending, run: runAction } = useAction();
  const [editing, setEditing] = useState<ListRow | null>(null);
  const [ordering, setOrdering] = useState<{ store: string; ids: string[] } | null>(null);
  const [adding, setAdding] = useState(false);
  const [renaming, setRenaming] = useState<{ store: string; count: number } | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [stocking, setStocking] = useState<ListRow | null>(null);
  const boughtToast = useRef<string | number | null>(null);
  // Panodaki "+" menüsünden gelindiyse form açık başlar
  useStartParam("ekle", () => writable && setAdding(true));

  const open = items.filter((i) => !i.checked);
  const bought = items.filter((i) => i.checked && !i.past);
  const past = items.filter((i) => i.checked && i.past);
  const groups = useMemo(() => {
    const map = new Map<string, ListRow[]>();
    for (const i of open) map.set(i.store, [...(map.get(i.store) ?? []), i]);
    for (const [k, v] of map)
      map.set(
        k,
        v.sort((a, b) => (priorityRank[a.priority ?? "iyi"] ?? 2) - (priorityRank[b.priority ?? "iyi"] ?? 2) || a.title.localeCompare(b.title, "tr")),
      );
    return [...map.entries()].sort((a, b) => (a[0] === "Diğer" ? 1 : b[0] === "Diğer" ? -1 : a[0].localeCompare(b[0], "tr")));
  }, [open]);
  // Hanenin listede kullandığı mağaza adları: alanlarda öneri olarak çıkar
  const knownStores = useMemo(() => Array.from(new Set(items.map((i) => i.store))), [items]);

  // Elle yazılan satır da stoğa geçer (kalem çekmecede seçilir); stoğa girmeyen görevler hariç
  const stockable = (r: ListRow) => writable && (!r.catalogItemId || catalog.some((c) => c.id === r.catalogItemId));

  function dismissBoughtToast() {
    if (boughtToast.current !== null) toast.dismiss(boughtToast.current);
    boughtToast.current = null;
  }
  // Bildirimdeki düğme bu sayfadaki çekmeceyi açar: sayfadan çıkınca bildirim de kapanır
  useEffect(() => dismissBoughtToast, []);

  /** Tik atılan satır sayfanın altına gider: nereye gittiğini söyler, stoğa eklemeyi önerir. */
  function showBoughtToast(r: ListRow) {
    dismissBoughtToast(); // art arda tik atılırken bildirimler yığılmasın
    boughtToast.current = toast.success(`“${r.title}” alındı.`, {
      description: "Alınanlar bölümüne taşındı.",
      duration: BOUGHT_TOAST_MS,
      action: stockable(r) ? { label: "Stoğa ekle", onClick: () => setStocking(r) } : undefined,
    });
  }

  const run: Run = (fn, ok, after, extra) => void runAction(fn, { success: ok, onSuccess: after ? () => after() : undefined, ...extra });

  async function share() {
    const text = groups
      .map(([store, rows]) => `${store}\n${rows.map((r) => `• ${r.title} — ${formatNumber(r.quantity, 2)} ${r.unit}${r.link ? ` (${r.link})` : ""}`).join("\n")}`)
      .join("\n\n");
    const body = `Kiler alışveriş listesi\n\n${text}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: "Alışveriş listesi", text: body });
        return;
      }
      await navigator.clipboard.writeText(body);
      toast.success("Liste panoya kopyalandı.");
    } catch {
      /* paylaşım iptal edildi */
    }
  }

  return (
    <div className="space-y-5" data-testid="shopping-list">
      <div className="flex flex-wrap gap-2">
        {open.length ? (
          <Button variant="outline" className="h-11" onClick={share}>
            <Share2 /> Paylaş
          </Button>
        ) : null}
        {writable ? (
          <Button variant="outline" className="h-11" onClick={() => setAdding(true)}>
            <Plus /> Elle ekle
          </Button>
        ) : null}
        <Button asChild variant="ghost" className="h-11">
          <Link href="/siparisler">
            <ShoppingCart /> Siparişler
          </Link>
        </Button>
        {bought.length || past.length ? (
          <Button asChild variant="ghost" className="h-11">
            <Link href="#alinanlar">
              <CheckCheck /> Alınanlar{bought.length ? ` (${bought.length})` : ""}
            </Link>
          </Button>
        ) : null}
      </div>

      {open.length === 0 ? (
        <div className="space-y-2 rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
          <p>Listede alınacak bir şey yok.</p>
          <p>
            Eksikleri{" "}
            <Link href="/plan?goster=eksik" className="font-medium text-primary underline-offset-2 hover:underline">
              plan sayfasından
            </Link>{" "}
            ekleyebilirsiniz.
          </p>
        </div>
      ) : (
        groups.map(([store, rows]) => (
          <section key={store} className="space-y-2" aria-labelledby={`store-${store}`}>
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1">
                <h2 id={`store-${store}`} className="truncate text-lg font-semibold">
                  {store} <span className="text-sm font-normal text-muted-foreground">({rows.length})</span>
                </h2>
                {writable ? (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-11 shrink-0 text-muted-foreground"
                    aria-label={`“${store}” adını değiştir`}
                    title="Nereden alınacağını değiştir"
                    onClick={() => setRenaming({ store, count: rows.length })}
                  >
                    <Pencil className="size-4" />
                  </Button>
                ) : null}
              </div>
              {writable ? (
                <Button variant="ghost" className="h-11 px-2" onClick={() => setOrdering({ store, ids: rows.map((r) => r.id) })}>
                  <ShoppingCart /> Sipariş verdim
                </Button>
              ) : null}
            </div>
            <ul className="divide-y rounded-xl border bg-card">
              {rows.map((r) => (
                <li key={r.id} className="flex items-center gap-2 p-2" data-testid="list-item">
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={false}
                    aria-label={`${r.title} alındı`}
                    disabled={!writable || pending}
                    onClick={() => run(() => toggleListItemAction(r.id, true), undefined, () => showBoughtToast(r))}
                    className="flex size-11 shrink-0 items-center justify-center rounded-lg border-2 border-muted-foreground/40 hover:border-primary disabled:opacity-50"
                  />
                  <button type="button" className="min-h-11 min-w-0 flex-1 rounded-md py-1 text-left" onClick={() => writable && setEditing(r)} disabled={!writable}>
                    <span className="block font-medium">
                      {r.title}
                      {r.priority === "kritik" ? <span className="ml-2 text-xs font-semibold text-destructive">Kritik</span> : null}
                    </span>
                    <span className="block text-sm tabular-nums text-muted-foreground">
                      {formatNumber(r.quantity, 2)} {r.unit}
                      {r.note ? ` · ${r.note}` : ""}
                    </span>
                  </button>
                  {r.link ? (
                    <a href={r.link} target="_blank" rel="noopener noreferrer" className="flex size-11 items-center justify-center text-muted-foreground" aria-label="Ürün bağlantısı">
                      <ExternalLink className="size-4" />
                    </a>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        ))
      )}

      {bought.length || past.length ? (
        <div id="alinanlar" className="scroll-mt-4 space-y-5">
          {bought.length ? (
            <section className="space-y-2" aria-labelledby="bought-title" data-testid="list-bought">
              <div className="flex items-center justify-between">
                <h2 id="bought-title" className="text-lg font-semibold">
                  Alınanlar <span className="text-sm font-normal text-muted-foreground">({bought.length})</span>
                </h2>
                {writable ? (
                  <Button variant="ghost" className="h-11 px-2" disabled={pending} onClick={() => setConfirmClear(true)}>
                    <Trash2 /> Temizle
                  </Button>
                ) : null}
              </div>
              <p className="text-sm text-muted-foreground">
                Eve gelince “Stoğa ekle” ile envantere geçirin. Stoğa giren kalemler geçmiş alışverişlere taşınır; eklemedikleriniz de iki hafta sonra oraya geçer.
              </p>
              <DoneList rows={bought} writable={writable} pending={pending} run={run} onStock={setStocking} stockable={stockable} />
            </section>
          ) : null}
          {past.length ? (
            <details data-testid="list-history">
              <summary className="min-h-11 cursor-pointer py-2 font-semibold">Geçmiş alışverişler ({past.length})</summary>
              <div className="mt-2 space-y-4">
                {byDay(past).map(([day, rows]) => (
                  <section key={day ?? "-"} className="space-y-2">
                    <h3 className="text-sm font-medium text-muted-foreground">{day ? formatDateTr(day) : "Tarih yok"}</h3>
                    <DoneList rows={rows} writable={writable} pending={pending} run={run} onStock={setStocking} stockable={stockable} />
                  </section>
                ))}
              </div>
            </details>
          ) : null}
        </div>
      ) : null}

      <ConfirmDialog
        open={confirmClear}
        onOpenChange={setConfirmClear}
        title="Alınanlar listeden silinsin mi?"
        description={`Stoğa eklemediğiniz ${bought.length} kalem silinir ve geçmiş alışverişlerde görünmez. Envantere gireceklere önce “Stoğa ekle” deyin; bu işlem geri alınamaz.`}
        confirmLabel="Listeden sil"
        destructive
        pending={pending}
        onConfirm={() => run(() => clearCheckedAction(bought.map((r) => r.id)), "Alınanlar temizlendi.", () => setConfirmClear(false))}
      />
      {stocking ? (
        <StockDrawer
          key={stocking.id}
          title={`Stoğa ekle: ${stocking.title}`}
          item={stocking.catalogItemId ? (catalog.find((c) => c.id === stocking.catalogItemId) ?? null) : suggestItem(catalog, stocking.title)}
          choices={stocking.catalogItemId ? undefined : catalog}
          query={stocking.title}
          defaultsFor={(i) => listStockDefaults(i, stocking)}
          source={{ listItemId: stocking.id }}
          success={(i, orderReceived) => `${i.name} stoğa eklendi${orderReceived ? "; sipariş satırı da teslim alındı" : ""}.`}
          locations={locations}
          today={today}
          open
          onOpenChange={(o) => !o && setStocking(null)}
        />
      ) : null}
      <EditDrawer row={editing} onClose={() => setEditing(null)} run={run} pending={pending} stores={knownStores} />
      <OrderDrawer value={ordering} onClose={() => setOrdering(null)} run={run} pending={pending} today={today} />
      <AddDrawer open={adding} onClose={() => setAdding(false)} run={run} pending={pending} stores={knownStores} />
      <RenameStoreDrawer value={renaming} onClose={() => setRenaming(null)} run={run} pending={pending} stores={knownStores} />
    </div>
  );
}

type Run = <T>(fn: () => Promise<ActionResult<T>>, ok?: string, after?: () => void, extra?: Pick<RunOptions<T>, "undo">) => void;

/** Alındığı güne göre gruplar; satırlar en yeniden eskiye sıralı gelir. */
function byDay(rows: ListRow[]): [string | null, ListRow[]][] {
  const days = new Map<string | null, ListRow[]>();
  for (const r of rows) days.set(r.checkedOn, [...(days.get(r.checkedOn) ?? []), r]);
  return [...days];
}

function DoneList({
  rows,
  writable,
  pending,
  run,
  stockable,
  onStock,
}: {
  rows: ListRow[];
  writable: boolean;
  pending: boolean;
  run: Run;
  stockable: (r: ListRow) => boolean;
  onStock: (r: ListRow) => void;
}) {
  return (
    <ul className="divide-y rounded-xl border">
      {rows.map((r) => (
        <li key={r.id} className="flex items-center gap-2 p-2" data-testid="done-item">
          <button
            type="button"
            role="checkbox"
            aria-checked
            aria-label={`${r.title} alınmadı olarak işaretle`}
            disabled={!writable || pending}
            onClick={() => run(() => toggleListItemAction(r.id, false))}
            className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground disabled:opacity-50"
          >
            <Check className="size-5" />
          </button>
          <span className="min-w-0 flex-1">
            <span className="block text-muted-foreground line-through">{r.title}</span>
            <span className="block text-xs text-muted-foreground">
              {formatNumber(r.quantity, 2)} {r.unit}
              {r.note ? ` · ${r.note}` : ""}
            </span>
          </span>
          {r.stocked ? (
            <span className="flex shrink-0 items-center gap-1 px-2 text-sm text-muted-foreground">
              <PackageCheck className="size-4 text-success" aria-hidden /> Stokta
            </span>
          ) : stockable(r) ? (
            <Button variant="outline" className="h-11 px-2" aria-label={`${r.title}: stoğa ekle`} onClick={() => onStock(r)}>
              <PackagePlus /> Stoğa ekle
            </Button>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

/** Boş bırakılan mağaza alanı "Diğer" grubuna düşer. */
const storeOrOther = (s: string) => s.trim() || "Diğer";
const STORE_HINT = "Listeden seçin ya da kendiniz yazın: semt pazarı, Koçtaş, internet…";

function RenameStoreDrawer({
  value,
  onClose,
  run,
  pending,
  stores,
}: {
  value: { store: string; count: number } | null;
  onClose: () => void;
  run: Run;
  pending: boolean;
  stores: string[];
}) {
  const [name, setName] = useState("");
  const [last, setLast] = useState<string | null>(null);
  if (value && value.store !== last) {
    setLast(value.store);
    setName(value.store === "Diğer" ? "" : value.store);
  }
  const save = () => {
    if (!value) return;
    const to = storeOrOther(name);
    if (to === value.store) return onClose();
    run(() => renameStoreAction(value.store, to), `${value.count} kalem “${to}” altına taşındı.`, onClose);
  };
  return (
    <Drawer open={!!value} onOpenChange={(o) => !o && onClose()}>
      <DrawerContent>
        <DrawerHeader>
          <DrawerTitle>Nereden alınacak?</DrawerTitle>
          <DrawerDescription>
            “{value?.store}” grubundaki {value?.count} kalem yeni adın altına taşınır. Katalog kalemleri sonraki eklemelerde de bu adla gelir.
          </DrawerDescription>
        </DrawerHeader>
        <form
          className="px-4"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <Field label="Mağaza / yer" htmlFor="rn-store" hint={STORE_HINT}>
            <StoreInput id="rn-store" value={name} placeholder="Diğer" suggestions={stores} onChange={(e) => setName(e.target.value)} />
          </Field>
        </form>
        <DrawerFooter>
          <Button className="h-12" disabled={pending} onClick={save}>
            Kaydet
          </Button>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
}

function EditDrawer({ row, onClose, run, pending, stores }: { row: ListRow | null; onClose: () => void; run: Run; pending: boolean; stores: string[] }) {
  const [form, setForm] = useState({ quantity: "", unit: "", store: "", link: "", note: "" });
  const [lastId, setLastId] = useState<string | null>(null);
  if (row && row.id !== lastId) {
    setLastId(row.id);
    setForm({ quantity: String(row.quantity).replace(".", ","), unit: row.unit, store: row.store === "Diğer" ? "" : row.store, link: row.link ?? "", note: row.note ?? "" });
  }
  return (
    <Drawer open={!!row} onOpenChange={(o) => !o && onClose()}>
      <DrawerContent>
        <DrawerHeader>
          <DrawerTitle>{row?.title}</DrawerTitle>
          <DrawerDescription>Miktar, nereden alınacağı ve ürün bağlantısı. Mağaza sepetine otomatik ekleme yapılmaz.</DrawerDescription>
        </DrawerHeader>
        <div className="grid grid-cols-2 gap-3 px-4">
          <Field label="Miktar" htmlFor="li-qty">
            <TextInput id="li-qty" inputMode="decimal" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} />
          </Field>
          <Field label="Birim" htmlFor="li-unit">
            <TextInput id="li-unit" value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} />
          </Field>
          <Field label="Nereden alınacak?" htmlFor="li-store" className="col-span-2" hint={STORE_HINT}>
            <StoreInput id="li-store" value={form.store} placeholder="Diğer" suggestions={stores} onChange={(e) => setForm({ ...form, store: e.target.value })} />
          </Field>
          <Field label="Ürün bağlantısı" htmlFor="li-link" className="col-span-2">
            <TextInput id="li-link" type="url" inputMode="url" placeholder="https://" value={form.link} onChange={(e) => setForm({ ...form, link: e.target.value })} />
          </Field>
          <Field label="Not" htmlFor="li-note" className="col-span-2">
            <TextArea id="li-note" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
          </Field>
        </div>
        <DrawerFooter className="flex-row">
          <Button
            variant="destructive"
            className="h-12"
            aria-label="Listeden sil"
            disabled={pending}
            onClick={() =>
              row &&
              run(() => deleteListItemAction(row.id), `“${row.title}” listeden silindi.`, onClose, {
                undo: (deleted) => ({ action: () => restoreListItemAction(deleted), success: "Listeye geri eklendi." }),
              })
            }
          >
            <Trash2 />
          </Button>
          <Button
            className="h-12 flex-1"
            disabled={pending}
            onClick={() => {
              if (!row) return;
              const q = parseDecimal(form.quantity);
              if (!q || q <= 0) return toast.error("Geçerli bir miktar girin.");
              run(
                () => updateListItemAction(row.id, { quantity: q, unit: form.unit, store: storeOrOther(form.store), link: form.link, note: form.note || null }),
                "Kaydedildi.",
                onClose,
              );
            }}
          >
            Kaydet
          </Button>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
}

function OrderDrawer({
  value,
  onClose,
  run,
  pending,
  today,
}: {
  value: { store: string; ids: string[] } | null;
  onClose: () => void;
  run: Run;
  pending: boolean;
  today: string;
}) {
  const [form, setForm] = useState({ site: "", orderNo: "", eta: "" });
  const [last, setLast] = useState<string | null>(null);
  if (value && value.store !== last) {
    setLast(value.store);
    setForm({ site: value.store === "Diğer" ? "" : value.store, orderNo: "", eta: "" });
  }
  return (
    <Drawer open={!!value} onOpenChange={(o) => !o && onClose()}>
      <DrawerContent>
        <DrawerHeader>
          <DrawerTitle>Sipariş verdim</DrawerTitle>
          <DrawerDescription>
            {value?.ids.length} kalem siparişe dönüşür ve listeden alındı olarak düşer. Teslim günü 18:00&apos;de “Sipariş geldi mi?” e-postası gelir.
          </DrawerDescription>
        </DrawerHeader>
        <div className="grid grid-cols-2 gap-3 px-4">
          <Field label="Site / mağaza" htmlFor="or-site" className="col-span-2">
            <TextInput id="or-site" value={form.site} onChange={(e) => setForm({ ...form, site: e.target.value })} />
          </Field>
          <Field label="Sipariş no" htmlFor="or-no">
            <TextInput id="or-no" value={form.orderNo} onChange={(e) => setForm({ ...form, orderNo: e.target.value })} />
          </Field>
          <Field label="Tahmini teslim" htmlFor="or-eta">
            <TextInput id="or-eta" type="date" min={today} value={form.eta} onChange={(e) => setForm({ ...form, eta: e.target.value })} />
          </Field>
        </div>
        <DrawerFooter>
          <Button
            className="h-12"
            disabled={pending}
            onClick={() =>
              value &&
              run(
                () => createOrderFromListAction(value.ids, { site: form.site, orderNo: form.orderNo || null, orderedOn: today, eta: form.eta || null }),
                "Sipariş kaydedildi.",
                onClose,
              )
            }
          >
            Siparişi kaydet
          </Button>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
}

function AddDrawer({ open, onClose, run, pending, stores }: { open: boolean; onClose: () => void; run: Run; pending: boolean; stores: string[] }) {
  const [form, setForm] = useState({ title: "", quantity: "1", unit: "adet", store: "" });
  return (
    <Drawer open={open} onOpenChange={(o) => !o && onClose()}>
      <DrawerContent>
        <DrawerHeader>
          <DrawerTitle>Listeye ekle</DrawerTitle>
        </DrawerHeader>
        <div className={cn("grid grid-cols-2 gap-3 px-4")}>
          <Field label="Ne alınacak?" htmlFor="add-title" className="col-span-2">
            <TextInput id="add-title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </Field>
          <Field label="Miktar" htmlFor="add-qty">
            <TextInput id="add-qty" inputMode="decimal" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} />
          </Field>
          <Field label="Birim" htmlFor="add-unit">
            <TextInput id="add-unit" value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} />
          </Field>
          <Field label="Nereden alınacak?" htmlFor="add-store" className="col-span-2" hint={STORE_HINT}>
            <StoreInput id="add-store" value={form.store} placeholder="Diğer" suggestions={stores} onChange={(e) => setForm({ ...form, store: e.target.value })} />
          </Field>
        </div>
        <DrawerFooter>
          <Button
            className="h-12"
            disabled={pending}
            onClick={() => {
              const q = parseDecimal(form.quantity);
              if (!form.title.trim() || !q || q <= 0) return toast.error("Ad ve miktar girin.");
              run(
                () => addManualListItemAction({ title: form.title, quantity: q, unit: form.unit || "adet", store: storeOrOther(form.store) }),
                "Listeye eklendi.",
                () => {
                  setForm({ title: "", quantity: "1", unit: "adet", store: form.store });
                  onClose();
                },
              );
            }}
          >
            Ekle
          </Button>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
}
