"use client";

import { ChevronDown, HelpCircle, ListPlus, Pencil, RotateCcw } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { addToListAction, setTargetOverrideAction } from "@/app/(app)/plan/actions";
import { TextInput } from "@/components/app/form";
import { parseDecimal } from "@/components/app/household-editors";
import { ProgressBar } from "@/components/app/score";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { PackInfo, Priority, TraceStep } from "@/lib/engine/types";
import { formatNumber, priorityLabel } from "@/lib/i18n/tr";
import { gapToListInput } from "@/lib/list-input";
import { cn } from "@/lib/utils";
import { PrefButton, type PrefDrawerData } from "./pref-drawer";

export interface TargetRowData {
  planId: string;
  catalogItemId: string;
  name: string;
  unit: string;
  priority: Priority;
  quantity: number;
  computedQuantity: number;
  isOverride: boolean;
  pack: PackInfo | null;
  current: number;
  gap: number;
  ratio: number;
  expiringSoon: number;
  expired: number;
  expiredTett: number;
  reason: string;
  trace: TraceStep[];
  note: string | null;
  onList: boolean;
  /** Alışveriş listesine eklenebilir mi (görevler ve "doktora sor" kalemleri hariç) */
  listable: boolean;
  /** Stokta olup sayılmayan miktarın açıklaması (ör. ocağa uymayan kartuşlar) */
  stockNote?: string | null;
  /** Kalem tercihleri çekmecesi verisi (yalnızca düzenleyiciye) */
  prefs?: PrefDrawerData | null;
}

const priorityStyle: Record<Priority, string> = {
  kritik: "bg-destructive/15 text-destructive border-destructive/30",
  onemli: "bg-warning/20 text-warning-foreground border-warning/40 dark:text-warning",
  iyi: "bg-muted text-muted-foreground",
  doktora: "bg-secondary text-secondary-foreground",
};

export function PriorityBadge({ priority }: { priority: Priority }) {
  return (
    <Badge variant="outline" className={cn("border", priorityStyle[priority])}>
      {priorityLabel[priority]}
    </Badge>
  );
}

const q = (n: number, unit: string) => `${formatNumber(n, 2)} ${unit}`;

function packText(pack: PackInfo | null, quantity: number, unit: string) {
  if (!pack || pack.size <= 0) return null;
  if (pack.unit === "kcal" || unit === "kcal") return `≈ ${Math.ceil(quantity / pack.size)} paket`;
  if (pack.unit !== unit) return `${pack.count} × ${formatNumber(pack.size, 2)} ${pack.unit}`;
  return `${Math.ceil(quantity / pack.size - 1e-9)} × ${formatNumber(pack.size, 2)} ${pack.unit}`;
}

export function TargetRow({ t, writable }: { t: TargetRowData; writable: boolean }) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(String(t.quantity).replace(".", ","));
  const [pending, startTransition] = useTransition();
  const pt = packText(t.pack, t.quantity, t.unit);
  const done = t.gap <= 0;

  function saveOverride(quantity: number | null) {
    startTransition(async () => {
      const res = await setTargetOverrideAction(t.planId, t.catalogItemId, quantity);
      if (!res.ok) { toast.error(res.error); return; }
      setEditing(false);
      toast.success(quantity === null ? "Hesaplanan değere döndü." : "Hedef elle değiştirildi; yeniden hesaplamada korunur.");
    });
  }

  function addToList() {
    startTransition(async () => {
      const res = await addToListAction([gapToListInput({ catalogItemId: t.catalogItemId, planId: t.planId, gap: t.gap, unit: t.unit, pack: t.pack })]);
      if (!res.ok) { toast.error(res.error); return; }
      toast.success(res.data.added ? "Alışveriş listesine eklendi." : "Listede zaten vardı; miktar güncellendi.");
    });
  }

  return (
    <li className={cn("rounded-xl border bg-card", done && "opacity-80")} data-testid="target-row">
      <div className="space-y-2 p-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="font-medium">{t.name}</div>
            <div className="mt-1 flex flex-wrap gap-1">
              <PriorityBadge priority={t.priority} />
              {t.isOverride ? <Badge variant="secondary">elle</Badge> : null}
              {t.onList ? <Badge variant="outline">listede</Badge> : null}
            </div>
          </div>
          <div className="shrink-0 text-right">
            <div className="text-lg font-semibold tabular-nums" data-testid="target-quantity">
              {q(t.quantity, t.unit)}
            </div>
            {pt ? <div className="text-xs text-muted-foreground">{pt}</div> : null}
          </div>
        </div>
        <ProgressBar value={t.ratio} />
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-sm">
          <span className="text-muted-foreground">
            Mevcut <span className="font-medium text-foreground tabular-nums">{q(t.current, t.unit)}</span>
          </span>
          {done ? (
            <span className="font-medium text-success">Tamam</span>
          ) : (
            <span>
              Eksik <span className="font-semibold tabular-nums">{q(t.gap, t.unit)}</span>
            </span>
          )}
        </div>
        {t.expiringSoon > 0 ? (
          <p className="text-xs text-warning-foreground dark:text-warning">
            {q(t.expiringSoon, t.unit)} plan bitmeden doluyor; sayılmadı (yakında dolacak).
          </p>
        ) : null}
        {t.expiredTett > 0 ? (
          <p className="text-xs text-destructive">{q(t.expiredTett, t.unit)} TETT geçmiş: kalite düşmüş olabilir, kontrol edip tüketin ya da yenileyin.</p>
        ) : null}
        {t.stockNote ? (
          <p className="text-xs text-warning-foreground dark:text-warning" data-testid="target-stock-note">
            {t.stockNote}
          </p>
        ) : null}

        <div className="flex flex-wrap gap-1">
          <Button variant="ghost" className="h-10 px-2" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
            <HelpCircle /> Neden?
            <ChevronDown className={cn("transition-transform", open && "rotate-180")} />
          </Button>
          {writable ? (
            <>
              <Button variant="ghost" className="h-10 px-2" onClick={() => setEditing((e) => !e)}>
                <Pencil /> Elle
              </Button>
              {t.isOverride ? (
                <Button variant="ghost" className="h-10 px-2" disabled={pending} onClick={() => saveOverride(null)}>
                  <RotateCcw /> Sıfırla
                </Button>
              ) : null}
              {!done && t.listable ? (
                <Button variant="ghost" className="h-10 px-2" disabled={pending} onClick={addToList}>
                  <ListPlus /> Listeye ekle
                </Button>
              ) : null}
              {t.prefs ? <PrefButton data={t.prefs} /> : null}
            </>
          ) : null}
        </div>

        {editing ? (
          <form
            className="flex items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const n = parseDecimal(value);
              if (n === null || n < 0) return toast.error("Geçerli bir miktar girin.");
              saveOverride(n);
            }}
          >
            <TextInput aria-label="Elle hedef" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} className="max-w-36" />
            <span className="text-sm text-muted-foreground">{t.unit}</span>
            <Button type="submit" className="h-12" disabled={pending}>
              Kaydet
            </Button>
          </form>
        ) : null}

        {open ? (
          <div className="space-y-2 rounded-lg bg-muted/60 p-3 text-sm" data-testid="target-reason">
            <p>{t.reason}</p>
            {t.isOverride ? (
              <p className="text-xs text-muted-foreground">
                Hesaplanan değer: {q(t.computedQuantity, t.unit)}. Elle girdiğiniz değer yeniden hesaplamada korunur.
              </p>
            ) : null}
            {t.trace.length ? (
              <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 text-xs">
                {t.trace.map((s, i) => (
                  <div key={i} className="contents">
                    <dt className="text-muted-foreground">
                      {s.label}
                      {s.overridden ? <span className="ml-1 rounded bg-secondary px-1 text-[10px] text-secondary-foreground">elle</span> : null}
                    </dt>
                    <dd className="text-right font-medium tabular-nums">
                      {typeof s.value === "number" ? formatNumber(s.value, 2) : s.value}
                      {s.unit ? ` ${s.unit}` : ""}
                    </dd>
                  </div>
                ))}
              </dl>
            ) : null}
            {t.note ? <p className="text-xs text-muted-foreground">{t.note}</p> : null}
            {writable ? <p className="text-xs text-muted-foreground">Katsayıları Ayarlar → Katsayılar&apos;dan değiştirebilirsiniz.</p> : null}
          </div>
        ) : null}
      </div>
    </li>
  );
}
