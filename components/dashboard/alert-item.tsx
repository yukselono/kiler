"use client";

import { BellOff, Check, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useTransition } from "react";
import { toast } from "sonner";
import { acknowledgeAlertAction, snoozeAlertAction } from "@/app/(app)/pano/actions";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const tone = {
  critical: "border-l-destructive",
  high: "border-l-warning",
  medium: "border-l-primary/60",
  low: "border-l-border",
} as const;

export interface AlertItemData {
  id: string;
  title: string;
  message: string | null;
  severity: keyof typeof tone;
  href: string | null;
  hrefLabel: string | null;
}

export function AlertItem({ a, writable }: { a: AlertItemData; writable: boolean }) {
  const [pending, startTransition] = useTransition();
  function act(fn: () => Promise<{ ok: boolean; error?: string }>, ok: string) {
    startTransition(async () => {
      const res = await fn();
      if (!res.ok) {
        toast.error(res.error ?? "İşlem başarısız.");
        return;
      }
      toast.success(ok);
    });
  }
  return (
    <li className={cn("rounded-xl border border-l-4 bg-card p-3", tone[a.severity])} data-testid="alert-item">
      <div className="font-medium">{a.title}</div>
      {a.message ? <p className="mt-1 whitespace-pre-line text-sm text-muted-foreground">{a.message}</p> : null}
      <div className="mt-2 flex flex-wrap gap-1">
        {a.href ? (
          <Button asChild variant="ghost" className="h-10 px-2">
            <Link href={a.href}>
              {a.hrefLabel ?? "Aç"} <ChevronRight />
            </Link>
          </Button>
        ) : null}
        {writable ? (
          <>
            <Button variant="ghost" className="h-10 px-2" disabled={pending} onClick={() => act(() => acknowledgeAlertAction(a.id), "Tamam, kapatıldı.")}>
              <Check /> Gördüm
            </Button>
            <Button variant="ghost" className="h-10 px-2" disabled={pending} onClick={() => act(() => snoozeAlertAction(a.id, 7), "7 gün ertelendi.")}>
              <BellOff /> 7 gün ertele
            </Button>
          </>
        ) : null}
      </div>
    </li>
  );
}
