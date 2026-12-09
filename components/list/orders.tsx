"use client";

import { PackageCheck, PackagePlus, Plus, Trash2, Undo2, X } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { createOrderAction, deleteOrderAction, markLineReceivedAction, setOrderStatusAction } from "@/app/(app)/siparisler/actions";
import { Field, NativeSelect, TextInput } from "@/components/app/form";
import { parseDecimal } from "@/components/app/household-editors";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerDescription, DrawerFooter, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { diffDays, formatDateTr } from "@/lib/dates";
import { formatMoney, formatNumber, orderStatusLabel } from "@/lib/i18n/tr";
import { cn } from "@/lib/utils";

type Status = keyof typeof orderStatusLabel;
type ActionRes = { ok: true } | { ok: false; error: string };

export interface OrderView {
  id: string;
  site: string;
  orderNo: string | null;
  orderedOn: string | null;
  status: Status;
  note: string | null;
  lines: {
    id: string;
    title: string;
    quantity: number;
    amount: number | null;
    eta: string | null;
    receivedOn: string | null;
    catalogItemId: string | null;
    itemName: string | null;
  }[];
}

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

export function OrderList({ orders, writable, today }: { orders: OrderView[]; writable: boolean; today: string }) {
  const [pending, startTransition] = useTransition();
  function run(fn: () => Promise<ActionRes>, ok?: string) {
    startTransition(async () => {
      const res = await fn();
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      if (ok) toast.success(ok);
    });
  }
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
              className="h-10 w-36"
              value={o.status}
              onChange={(e) => run(() => setOrderStatusAction(o.id, e.target.value as Status), "Durum güncellendi.")}
              options={(Object.keys(orderStatusLabel) as Status[]).map((s) => ({ value: s, label: orderStatusLabel[s] }))}
            />
          ) : (
            <Badge variant="secondary">{orderStatusLabel[o.status]}</Badge>
          )}
        </div>
        <ul className="space-y-2">
          {o.lines.map((l) => (
            <li key={l.id} className="space-y-2 rounded-xl border p-3">
              <div className="flex justify-between gap-2 text-sm">
                <span className="min-w-0">
                  <span className="block font-medium">{l.title}</span>
                  <span className="block text-muted-foreground">
                    {formatNumber(l.quantity, 2)} adet{l.amount != null ? ` · ${formatMoney(l.amount)}` : ""}
                    {l.itemName && !l.title.startsWith(l.itemName) ? ` · ${l.itemName}` : ""}
                  </span>
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <EtaBadge eta={l.eta} today={today} received={l.receivedOn} />
                {writable && o.status !== "cancelled" ? (
                  l.receivedOn ? (
                    <Button variant="ghost" className="h-10 px-2" disabled={pending} onClick={() => run(() => markLineReceivedAction(l.id, false))}>
                      <Undo2 /> Geri al
                    </Button>
                  ) : l.catalogItemId ? (
                    <Button asChild className="h-10 px-3">
                      <Link href={`/envanter/yeni?kalem=${l.catalogItemId}&miktar=${l.quantity}&siparis=${l.id}`} data-testid="receive-line">
                        <PackagePlus /> Teslim alındı → tarih gir
                      </Link>
                    </Button>
                  ) : (
                    <Button className="h-10 px-3" disabled={pending} onClick={() => run(() => markLineReceivedAction(l.id, true), "Teslim alındı.")}>
                      <PackageCheck /> Teslim alındı
                    </Button>
                  )
                ) : null}
              </div>
            </li>
          ))}
        </ul>
        {writable ? (
          <div className="flex justify-end">
            <Button
              variant="ghost"
              className="h-10 px-2 text-destructive"
              disabled={pending}
              onClick={() => confirm("Bu sipariş silinsin mi?") && run(() => deleteOrderAction(o.id), "Sipariş silindi.")}
            >
              <Trash2 /> Sil
            </Button>
          </div>
        ) : null}
      </li>
    );
  };

  return (
    <div className="space-y-5">
      {writable ? <NewOrderButton today={today} run={run} pending={pending} /> : null}
      {active.length === 0 ? (
        <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">Bekleyen sipariş yok.</p>
      ) : (
        <ul className="space-y-3">{active.map(card)}</ul>
      )}
      {past.length ? (
        <details className="space-y-3">
          <summary className="min-h-11 cursor-pointer py-2 font-semibold">Geçmiş siparişler ({past.length})</summary>
          <ul className={cn("mt-2 space-y-3")}>{past.map(card)}</ul>
        </details>
      ) : null}
    </div>
  );
}

function NewOrderButton({ today, run, pending }: { today: string; run: (fn: () => Promise<ActionRes>, ok?: string) => void; pending: boolean }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ site: "", orderNo: "", orderedOn: today, eta: "" });
  const [lines, setLines] = useState([{ title: "", quantity: "1", amount: "" }]);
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
              <div key={i} className="grid grid-cols-[1fr_4rem_6rem_auto] items-end gap-2">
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
            ))}
            <Button variant="ghost" className="h-10" onClick={() => setLines([...lines, { title: "", quantity: "1", amount: "" }])}>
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
                  .map((l) => ({ title: l.title, quantity: parseDecimal(l.quantity) ?? 1, amount: parseDecimal(l.amount), eta: form.eta || null }));
                if (!parsed.length) return toast.error("En az bir ürün yazın.");
                run(
                  () =>
                    createOrderAction({
                      site: form.site,
                      orderNo: form.orderNo || null,
                      orderedOn: form.orderedOn || null,
                      lines: parsed,
                    }).then((r) => {
                      if (r.ok) {
                        setOpen(false);
                        setLines([{ title: "", quantity: "1", amount: "" }]);
                      }
                      return r;
                    }),
                  "Sipariş eklendi.",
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
