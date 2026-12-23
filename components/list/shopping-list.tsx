"use client";

import { Check, CheckCheck, ExternalLink, PackageCheck, PackagePlus, Pencil, Plus, Share2, ShoppingCart, Trash2, Undo2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  addManualListItemAction,
  clearCheckedAction,
  createOrderFromListAction,
  type DeletedListItem,
  deleteListItemAction,
  renameStoreAction,
  restoreListItemAction,
  toggleListItemAction,
  updateListItemAction,
} from "@/app/(app)/liste/actions";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { Field, TextArea, TextInput } from "@/components/app/form";
import { MoreMenu, MoreMenuItem } from "@/components/app/more-menu";
import { StoreInput } from "@/components/app/store-input";
import { SwipeHint } from "@/components/app/swipe-hint";
import { SwipeRow } from "@/components/app/swipe-row";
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

const heading = "min-w-0 truncate px-1 text-[1.1875rem] leading-tight font-semibold tracking-tight";
const headingCount = "text-sm font-normal tracking-normal text-muted-foreground";
const card = "divide-y overflow-hidden rounded-[1.375rem] bg-card dark:border";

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
      <div className="flex gap-2">
        {writable ? (
          <Button className="h-12 flex-1 sm:flex-none" onClick={() => setAdding(true)}>
            <Plus /> Elle ekle
          </Button>
        ) : null}
        {open.length ? (
          <Button variant="outline" className="h-12 flex-1 bg-card sm:flex-none" onClick={share}>
            <Share2 /> Paylaş
          </Button>
        ) : null}
        <MoreMenu label="Diğer" testId="list-menu" className="size-12 bg-card">
          <MoreMenuItem asChild>
            <Link href="/siparisler">
              <ShoppingCart /> Siparişler
            </Link>
          </MoreMenuItem>
          {bought.length || past.length ? (
            <MoreMenuItem asChild>
              <Link href="#alinanlar">
                <CheckCheck /> Alınanlar{bought.length ? ` (${bought.length})` : ""}
              </Link>
            </MoreMenuItem>
          ) : null}
        </MoreMenu>
      </div>

      {writable && open.length ? <SwipeHint right="alındı" left="sil" /> : null}

      {open.length === 0 ? (
        <div className="space-y-2 rounded-[1.375rem] border border-dashed p-6 text-center text-muted-foreground">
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
        // Geniş ekranda mağazalar iki sütuna akar; grup ortadan bölünmez
        <div className="lg:columns-2 lg:gap-5">
          {groups.map(([store, rows]) => (
            <section key={store} className="mb-5 break-inside-avoid" aria-labelledby={`store-${store}`}>
              <div className="flex min-h-12 items-center justify-between gap-2">
                <h2 id={`store-${store}`} className={heading}>
                  {store} <span className={headingCount}>{rows.length}</span>
                </h2>
                {writable ? (
                  <MoreMenu label={`${store}: sipariş ve ad`} testId="store-menu" variant="ghost">
                    <MoreMenuItem onSelect={() => setOrdering({ store, ids: rows.map((r) => r.id) })}>
                      <ShoppingCart /> Sipariş verdim
                    </MoreMenuItem>
                    <MoreMenuItem onSelect={() => setRenaming({ store, count: rows.length })}>
                      <Pencil /> Mağaza adını değiştir
                    </MoreMenuItem>
                  </MoreMenu>
                ) : null}
              </div>
              <ul className={card}>
                {rows.map((r) => (
                  <SwipeRow
                    key={r.id}
                    disabled={!writable}
                    contentClassName="flex min-h-16 items-center gap-3 px-3 py-2 lg:px-4"
                    data-testid="list-item"
                    right={{ label: "Alındı", icon: Check, run: () => runAction(() => toggleListItemAction(r.id, true), { onSuccess: () => showBoughtToast(r) }) }}
                    left={{ label: "Sil", icon: Trash2, run: () => runAction(() => deleteListItemAction(r.id), deleted(r)) }}
                  >
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={false}
                      aria-label={`${r.title} alındı`}
                      disabled={!writable || pending}
                      onClick={() => run(() => toggleListItemAction(r.id, true), undefined, () => showBoughtToast(r))}
                      className="flex size-11 shrink-0 items-center justify-center rounded-lg border-2 border-muted-foreground/40 hover:border-primary disabled:opacity-50"
                    />
                    <button
                      type="button"
                      className="flex min-h-12 min-w-0 flex-1 items-center justify-between gap-3 rounded-md text-left"
                      onClick={() => writable && setEditing(r)}
                      disabled={!writable}
                    >
                      <span className="min-w-0">
                        <span className="block leading-snug font-medium break-words">{r.title}</span>
                        {r.priority === "kritik" || r.note ? (
                          <span className="block text-sm break-words text-muted-foreground">
                            {r.priority === "kritik" ? <span className="font-medium text-destructive">Kritik</span> : null}
                            {r.priority === "kritik" && r.note ? " · " : ""}
                            {r.note}
                          </span>
                        ) : null}
                      </span>
                      <span className="shrink-0 font-medium whitespace-nowrap tabular-nums">
                        {formatNumber(r.quantity, 2)} {r.unit}
                      </span>
                    </button>
                    {r.link ? (
                      <a href={r.link} target="_blank" rel="noopener noreferrer" className="-mr-2 flex size-11 items-center justify-center text-muted-foreground" aria-label={`${r.title}: ürün bağlantısı`}>
                        <ExternalLink className="size-5" />
                      </a>
                    ) : null}
                  </SwipeRow>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      {bought.length || past.length ? (
        <div id="alinanlar" className="scroll-mt-4 space-y-5 lg:max-w-[calc(50%-0.625rem)]">
          {bought.length ? (
            <section className="space-y-2" aria-labelledby="bought-title" data-testid="list-bought">
              <div className="flex items-center justify-between">
                <h2 id="bought-title" className={heading}>
                  Alınanlar <span className={headingCount}>{bought.length}</span>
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
              <summary className="min-h-12 cursor-pointer px-1 py-3 font-medium">Geçmiş alışverişler ({past.length})</summary>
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

/** Silme bildirimi: "Geri al" satırı olduğu gibi (alındıysa alınmış olarak) geri koyar */
const deleted = (r: ListRow) => ({
  success: `“${r.title}” listeden silindi.`,
  undo: (item: DeletedListItem) => ({ action: () => restoreListItemAction(item), success: "Listeye geri eklendi." }),
});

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
  const { run: runAction } = useAction();
  return (
    <ul className={card}>
      {rows.map((r) => (
        <SwipeRow
          key={r.id}
          disabled={!writable}
          contentClassName="flex min-h-16 items-center gap-3 px-3 py-2 lg:px-4"
          data-testid="done-item"
          right={{ label: "Listeye geri al", icon: Undo2, calm: true, run: () => runAction(() => toggleListItemAction(r.id, false), { success: `“${r.title}” yeniden alınacaklarda.` }) }}
          left={{ label: "Sil", icon: Trash2, run: () => runAction(() => deleteListItemAction(r.id), deleted(r)) }}
        >
          <button
            type="button"
            role="checkbox"
            aria-checked
            aria-label={`${r.title} alınmadı olarak işaretle`}
            disabled={!writable || pending}
            onClick={() => run(() => toggleListItemAction(r.id, false))}
            className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-primary disabled:opacity-50"
          >
            <Check className="size-5" />
          </button>
          <span className="min-w-0 flex-1">
            <span className="block text-muted-foreground line-through">{r.title}</span>
            <span className="block text-sm text-muted-foreground">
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
        </SwipeRow>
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
              run(() => deleteListItemAction(row.id), deleted(row).success, onClose, { undo: deleted(row).undo })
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
