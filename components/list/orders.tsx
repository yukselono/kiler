"use client";

import { PackageCheck, PackagePlus, Pencil, Plus, Trash2, Undo2, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { createOrderAction, deleteOrderAction, markLineReceivedAction, setOrderStatusAction } from "@/app/(app)/siparisler/actions";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { Field, NativeSelect, TextInput } from "@/components/app/form";
import { useAction } from "@/components/app/use-action";
import { useStartParam } from "@/components/app/use-start-param";
import { parseDecimal } from "@/components/app/household-editors";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerDescription, DrawerFooter, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import type { ActionResult } from "@/lib/actions/result";
import { diffDays, formatDateTr } from "@/lib/dates";
import { formatMoney, formatNumber, orderStatusLabel } from "@/lib/i18n/tr";
import { CatalogPicker } from "./catalog-picker";
import { LineEditDrawer, type OrderCatalogItem, OrderEditDrawer, type OrderLineView, ReceiveDrawer } from "./order-drawers";

type Status = keyof typeof orderStatusLabel;

export interface OrderView {
  id: string;
  site: string;
  orderNo: string | null;
  orderedOn: string | null;
  status: Status;
  note: string | null;
  lines: OrderLineView[];
}

type Run = (fn: () => Promise<ActionResult<unknown>>, ok?: string, after?: () => void) => void;

function EtaBadge({ eta, today, received }: { eta: string | null; today: string; received: string | null }) {
  if (received) return <Badge variant="secondary">Geldi · {formatDateTr(received)}</Badge>;
  if (!eta) return <Badge variant="outline">Teslim tarihi yok</Badge>;
  const d = diffDays(today, eta);
  const cls =
    d < 0 ? "border-destructive/40 bg-destructive/15 text-destructive" : d === 0 ? "border-warning/40 bg-warning/20 text-warning-foreground dark:text-warning" : "";
  return (
    <Badge variant="outline" className={cls}>
      {d < 0 ? `${-d} gün gecikti` : d === 0 ? "Bugün teslim" : d === 1 ? "Yarın" : `${d} gün`} · {formatDateTr(eta)}
    </Badge>
  );
}

export function OrderList({
  orders,
  writable,
  today,
  catalog = [],
  locations = [],
}: {
  orders: OrderView[];
  writable: boolean;
  today: string;
  /** Satırı kaleme bağlamak ve teslim alınca lot oluşturmak için */
  catalog?: OrderCatalogItem[];
  locations?: { id: string; name: string }[];
}) {
  const { pending, run: runAction } = useAction();
  const run: Run = (fn, ok, after) => void runAction(fn, { success: ok, onSuccess: after ? () => after() : undefined });
  const [deleting, setDeleting] = useState<OrderView | null>(null);
  const active = orders.filter((o) => o.status !== "delivered" && o.status !== "cancelled");
  const past = orders.filter((o) => o.status === "delivered" || o.status === "cancelled");

  const card = (o: OrderView) => {
    const total = o.lines.reduce((s, l) => s + (l.amount ?? 0), 0);
    return (
      <li key={o.id} className="space-y-3 rounded-2xl border bg-card p-4" data-testid="order-card">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="font-semibold">
              {o.site || "Sipariş"}
              {o.orderNo ? <span className="font-normal text-muted-foreground"> #{o.orderNo}</span> : null}
            </div>
            <div className="text-sm text-muted-foreground">
              {o.orderedOn ? formatDateTr(o.orderedOn) : "Tarih yok"}
              {total ? ` · ${formatMoney(total)}` : ""}
            </div>
          </div>
          {writable ? (
            <NativeSelect
              aria-label="Sipariş durumu"
              className="h-11 w-36"
              value={o.status}
              onChange={(e) => {
                const status = e.target.value as Status;
                // Durum yalnızca siparişi kapatır: satırlar stoğa tek tek, kendi düğmeleriyle girer
                const waiting = status === "delivered" && o.lines.some((l) => !l.receivedOn);
                run(
                  () => setOrderStatusAction(o.id, status),
                  waiting ? "Sipariş geçmişe taşındı. Envantere eklemek için oradaki satırlarda “Teslim alındı”ya dokunun." : "Durum güncellendi.",
                );
              }}
              options={(Object.keys(orderStatusLabel) as Status[]).map((s) => ({ value: s, label: orderStatusLabel[s] }))}
            />
          ) : (
            <Badge variant="secondary">{orderStatusLabel[o.status]}</Badge>
          )}
        </div>
        <ul className="space-y-2">
          {o.lines.map((l) => (
            <LineRow
              key={l.id}
              line={l}
              order={o}
              writable={writable}
              today={today}
              catalog={catalog}
              locations={locations}
              run={run}
              pending={pending}
            />
          ))}
        </ul>
        {writable ? (
          <div className="flex justify-end gap-1">
            <OrderEditButton order={o} />
            <Button variant="ghost" className="h-11 px-2 text-destructive" disabled={pending} onClick={() => setDeleting(o)}>
              <Trash2 /> Sil
            </Button>
          </div>
        ) : null}
      </li>
    );
  };

  return (
    <div className="space-y-5">
      {writable ? <NewOrderButton today={today} run={run} pending={pending} catalog={catalog} /> : null}
      {active.length === 0 ? (
        <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">Bekleyen sipariş yok.</p>
      ) : (
        <ul className="space-y-3">{active.map(card)}</ul>
      )}
      <details className="space-y-3">
        <summary className="min-h-11 cursor-pointer py-2 font-semibold">Geçmiş siparişler ({past.length})</summary>
        {past.length ? (
          <ul className="mt-2 space-y-3">{past.map(card)}</ul>
        ) : (
          <p className="text-sm text-muted-foreground">Bütün satırları teslim alınan ya da iptal edilen siparişler burada durur.</p>
        )}
      </details>
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Sipariş silinsin mi?"
        description={
          deleting
            ? `${deleting.site || "Sipariş"}${deleting.orderNo ? ` #${deleting.orderNo}` : ""} ve ${deleting.lines.length} satırı silinir; teslim hatırlatmaları da durur. Teslim alınıp stoğa eklenen ürünler stokta kalır. Bu işlem geri alınamaz.`
            : undefined
        }
        confirmLabel="Siparişi sil"
        destructive
        pending={pending}
        onConfirm={() => deleting && run(() => deleteOrderAction(deleting.id), "Sipariş silindi.", () => setDeleting(null))}
      />
    </div>
  );
}

function LineRow({
  line: l,
  order: o,
  writable,
  today,
  catalog,
  locations,
  run,
  pending,
}: {
  line: OrderLineView;
  order: OrderView;
  writable: boolean;
  today: string;
  catalog: OrderCatalogItem[];
  locations: { id: string; name: string }[];
  run: Run;
  pending: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [receiving, setReceiving] = useState(false);
  const item = l.catalogItemId ? (catalog.find((c) => c.id === l.catalogItemId) ?? null) : null;
  // Elle yazılmış satır da stoğa girer (kalem çekmecede seçilir); stoğa girmeyen görevler hariç
  const stockable = !!item || !l.catalogItemId;
  const receiveOnly = (after?: () => void) => run(() => markLineReceivedAction(l.id, true), "Teslim alındı.", after);
  return (
    <li className="space-y-2 rounded-xl border p-3" data-testid="order-line">
      <div className="flex justify-between gap-2 text-sm">
        <span className="min-w-0">
          <span className="block font-medium">{l.title}</span>
          <span className="block text-muted-foreground">
            {formatNumber(l.quantity, 2)} adet{l.amount != null ? ` · ${formatMoney(l.amount)}` : ""}
            {l.itemName && !l.title.startsWith(l.itemName) ? ` · ${l.itemName}` : ""}
            {!l.catalogItemId ? " · kaleme bağlı değil" : ""}
          </span>
        </span>
        {writable ? (
          <Button variant="ghost" size="icon-lg" className="size-11 shrink-0" aria-label={`${l.title}: satırı düzenle`} onClick={() => setEditing(true)}>
            <Pencil />
          </Button>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <EtaBadge eta={l.eta} today={today} received={l.receivedOn} />
        {writable && o.status !== "cancelled" ? (
          l.receivedOn ? (
            <Button variant="ghost" className="h-11 px-2" disabled={pending} onClick={() => run(() => markLineReceivedAction(l.id, false), "Teslim alınmadı olarak işaretlendi.")}>
              <Undo2 /> Geri al
            </Button>
          ) : stockable ? (
            <Button className="h-11 px-3" onClick={() => setReceiving(true)} data-testid="receive-line">
              <PackagePlus /> Teslim alındı → tarih gir
            </Button>
          ) : (
            <Button className="h-11 px-3" disabled={pending} onClick={() => receiveOnly()}>
              <PackageCheck /> Teslim alındı
            </Button>
          )
        ) : null}
      </div>
      {editing ? <LineEditDrawer line={l} items={catalog} open={editing} onOpenChange={setEditing} /> : null}
      {receiving && stockable ? (
        <ReceiveDrawer
          line={l}
          item={item}
          catalog={catalog}
          skip={{ pending, onSkip: () => receiveOnly(() => setReceiving(false)) }}
          locations={locations}
          today={today}
          open={receiving}
          onOpenChange={setReceiving}
        />
      ) : null}
    </li>
  );
}

function OrderEditButton({ order }: { order: OrderView }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="ghost" className="h-11 px-2" onClick={() => setOpen(true)}>
        <Pencil /> Düzenle
      </Button>
      {open ? <OrderEditDrawer order={order} open={open} onOpenChange={setOpen} /> : null}
    </>
  );
}

type DraftLine = { title: string; quantity: string; amount: string; catalogItemId: string | null };
const EMPTY_LINE: DraftLine = { title: "", quantity: "1", amount: "", catalogItemId: null };

function NewOrderButton({ today, run, pending, catalog }: { today: string; run: Run; pending: boolean; catalog: OrderCatalogItem[] }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ site: "", orderNo: "", orderedOn: today, eta: "" });
  const [lines, setLines] = useState<DraftLine[]>([EMPTY_LINE]);
  // Panodaki "+" menüsünden gelindiyse form açık başlar
  useStartParam("ekle", () => setOpen(true));
  return (
    <>
      <Button variant="outline" className="h-11" onClick={() => setOpen(true)}>
        <Plus /> Sipariş ekle
      </Button>
      <Drawer open={open} onOpenChange={setOpen}>
        <DrawerContent className="max-h-[92dvh]">
          <DrawerHeader>
            <DrawerTitle>Yeni sipariş</DrawerTitle>
            <DrawerDescription>Teslim günü 18:00&apos;de hatırlatma gelir.</DrawerDescription>
          </DrawerHeader>
          <div className="space-y-3 overflow-y-auto px-4">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Site / mağaza" htmlFor="no-site" className="col-span-2">
                <TextInput id="no-site" value={form.site} onChange={(e) => setForm({ ...form, site: e.target.value })} />
              </Field>
              <Field label="Sipariş no" htmlFor="no-no">
                <TextInput id="no-no" value={form.orderNo} onChange={(e) => setForm({ ...form, orderNo: e.target.value })} />
              </Field>
              <Field label="Sipariş tarihi" htmlFor="no-date">
                <TextInput id="no-date" type="date" value={form.orderedOn} onChange={(e) => setForm({ ...form, orderedOn: e.target.value })} />
              </Field>
              <Field label="Tahmini teslim" htmlFor="no-eta" className="col-span-2">
                <TextInput id="no-eta" type="date" value={form.eta} onChange={(e) => setForm({ ...form, eta: e.target.value })} />
              </Field>
            </div>
            {lines.map((l, i) => (
              <div key={i} className="space-y-2 rounded-xl border p-2">
                <div className="grid grid-cols-[1fr_4rem_6rem_auto] items-end gap-2">
                  <Field label={i === 0 ? "Ürün" : ""} htmlFor={`nl-t-${i}`}>
                    <TextInput id={`nl-t-${i}`} value={l.title} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))} />
                  </Field>
                  <Field label={i === 0 ? "Adet" : ""} htmlFor={`nl-q-${i}`}>
                    <TextInput id={`nl-q-${i}`} inputMode="decimal" value={l.quantity} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, quantity: e.target.value } : x)))} />
                  </Field>
                  <Field label={i === 0 ? "Tutar ₺" : ""} htmlFor={`nl-a-${i}`}>
                    <TextInput id={`nl-a-${i}`} inputMode="decimal" value={l.amount} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))} />
                  </Field>
                  <Button
                    variant="ghost"
                    size="icon-lg"
                    className="size-12"
                    aria-label="Satırı sil"
                    disabled={lines.length === 1}
                    onClick={() => setLines(lines.filter((_, j) => j !== i))}
                  >
                    <X />
                  </Button>
                </div>
                {catalog.length ? (
                  <CatalogPicker
                    items={catalog}
                    value={l.catalogItemId}
                    initialQuery={l.title}
                    onChange={(catalogItemId) =>
                      setLines(
                        lines.map((x, j) => {
                          if (j !== i) return x;
                          const picked = catalogItemId ? catalog.find((c) => c.id === catalogItemId) : null;
                          // Ad boşsa kalemin adı yazılır
                          return { ...x, catalogItemId, title: x.title.trim() || !picked ? x.title : picked.name };
                        }),
                      )
                    }
                  />
                ) : null}
              </div>
            ))}
            <Button variant="ghost" className="h-11" onClick={() => setLines([...lines, EMPTY_LINE])}>
              <Plus /> Satır ekle
            </Button>
          </div>
          <DrawerFooter>
            <Button
              className="h-12"
              disabled={pending}
              onClick={() => {
                const parsed = lines
                  .filter((l) => l.title.trim())
                  .map((l) => ({
                    title: l.title,
                    quantity: parseDecimal(l.quantity) ?? 1,
                    amount: parseDecimal(l.amount),
                    eta: form.eta || null,
                    catalogItemId: l.catalogItemId,
                  }));
                if (!parsed.length) return toast.error("En az bir ürün yazın.");
                run(
                  () =>
                    createOrderAction({
                      site: form.site,
                      orderNo: form.orderNo || null,
                      orderedOn: form.orderedOn || null,
                      lines: parsed,
                    }),
                  "Sipariş eklendi.",
                  () => {
                    setOpen(false);
                    setLines([EMPTY_LINE]);
                  },
                );
              }}
            >
              Kaydet
            </Button>
          </DrawerFooter>
        </DrawerContent>
      </Drawer>
    </>
  );
}
