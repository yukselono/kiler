"use client";

import { Check } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { completeCheckAction } from "@/app/(app)/envanter/actions";
import { SwipeRow } from "@/components/app/swipe-row";
import { useAction } from "@/components/app/use-action";
import { CheckDoneButton, checkDoneMessage } from "@/components/inventory/lot-actions";
import { SwipeLot } from "@/components/inventory/swipe-lot";
import { Button } from "@/components/ui/button";
import type { TodoItem } from "@/lib/dashboard/today";
import { swipeGutter } from "@/lib/swipe";
import { cn } from "@/lib/utils";
import { useAlertSwipe } from "./use-alert-swipe";

const row = "flex min-h-16 items-center justify-between gap-3 py-2.5";

function AlertRow({ id, children }: { id: string; children: ReactNode }) {
  return (
    <SwipeRow contentClassName={cn(row, swipeGutter)} {...useAlertSwipe(id)}>
      {children}
    </SwipeRow>
  );
}

function CheckRow({ checkId, label, children }: { checkId: string; label: string; children: ReactNode }) {
  const { run } = useAction();
  return (
    <SwipeRow contentClassName={cn(row, swipeGutter)} right={{ label, icon: Check, run: () => run(() => completeCheckAction(checkId), { success: checkDoneMessage }) }}>
      {children}
    </SwipeRow>
  );
}

/** "Bugün" kartının satırı: uyarı, tarihi geçen ürün ya da kontrol; her biri kendi işlemiyle kaydırılır. */
export function TodayRow({ item, writable }: { item: TodoItem; writable: boolean }) {
  const a = item.action;
  const body = (
    <>
      <span className="min-w-0">
        <span className="block leading-snug font-medium break-words">{item.title}</span>
        <span className={cn("block text-sm", item.late ? "text-destructive" : "text-muted-foreground")}>{item.note}</span>
      </span>
      {a.type === "link" ? (
        <Button asChild variant="secondary" className="h-12 rounded-lg px-4 text-base">
          <Link href={a.href} aria-label={`${a.label}: ${item.title}`}>
            {a.label}
          </Link>
        </Button>
      ) : writable ? (
        <CheckDoneButton checkId={a.checkId} label={a.label} subject={item.title} />
      ) : null}
    </>
  );
  if (writable && a.type === "check") {
    return (
      <CheckRow checkId={a.checkId} label={a.label}>
        {body}
      </CheckRow>
    );
  }
  if (writable && item.subject?.type === "alert") return <AlertRow id={item.subject.id}>{body}</AlertRow>;
  if (writable && item.subject?.type === "lot") {
    const { id, status, amount } = item.subject;
    return (
      <SwipeLot lotId={id} title={item.title} status={status} amount={amount} contentClassName={cn(row, swipeGutter)}>
        {body}
      </SwipeLot>
    );
  }
  return <li className={row}>{body}</li>;
}
