"use client";

import { ChevronDown, Plus } from "lucide-react";
import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Listede kapalı duran kayıt: dokununca düzenleyici açılır. */
export function SummaryRow({
  title,
  subtitle,
  badges,
  icon,
  open,
  onToggle,
  controls,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  badges?: (string | false | null | undefined)[];
  icon?: ReactNode;
  open: boolean;
  onToggle: () => void;
  /** Satırın sağındaki ek düğmeler (ör. menü) */
  controls?: ReactNode;
}) {
  const shown = (badges ?? []).filter((b): b is string => !!b);
  return (
    <div className="flex items-stretch">
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="flex min-h-16 min-w-0 flex-1 items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/60 focus-visible:-outline-offset-2"
      >
        {icon ? (
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted text-foreground">{icon}</span>
        ) : null}
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{title}</span>
          {subtitle ? <span className="block text-sm text-muted-foreground">{subtitle}</span> : null}
          {shown.length ? (
            <span className="mt-1 flex flex-wrap gap-1">
              {shown.map((b) => (
                <Badge key={b} variant="secondary" className="h-auto whitespace-normal py-0.5">
                  {b}
                </Badge>
              ))}
            </span>
          ) : null}
        </span>
        <ChevronDown className={cn("size-5 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {controls ? <div className="flex shrink-0 items-center pr-2">{controls}</div> : null}
    </div>
  );
}

/** Kayıt kartı kabı */
export function EntityCard({ children, highlight }: { children: ReactNode; highlight?: boolean }) {
  return (
    <li className={cn("overflow-hidden rounded-2xl border bg-card", highlight && "border-primary/60 ring-1 ring-primary/30")}>
      {children}
    </li>
  );
}

/** Düzenleyicinin altındaki Vazgeç / Kaydet düğmeleri */
export function EditorActions({
  pending,
  onCancel,
  saveLabel = "Kaydet",
  canSave = true,
  extra,
}: {
  pending: boolean;
  onCancel: () => void;
  saveLabel?: string;
  canSave?: boolean;
  extra?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap gap-2 border-t pt-4">
      {extra}
      <Button type="button" variant="outline" className="h-12" disabled={pending} onClick={onCancel}>
        Vazgeç
      </Button>
      <Button type="submit" className="h-12 flex-1" disabled={pending || !canSave} aria-busy={pending}>
        {pending ? "Kaydediliyor…" : saveLabel}
      </Button>
    </div>
  );
}

/** Liste sonundaki büyük "ekle" düğmesi */
export function AddButton({ children, onClick, disabled }: { children: ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <Button type="button" variant="outline" className="h-14 w-full gap-2 border-dashed text-base" disabled={disabled} onClick={onClick}>
      <Plus aria-hidden />
      {children}
    </Button>
  );
}
