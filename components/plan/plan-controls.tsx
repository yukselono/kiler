"use client";

import { Plus, Settings2, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { deletePlanAction, savePlanAction, setPlanDaysAction } from "@/app/(app)/plan/actions";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { ChoiceChips, SwitchRow, TextInput } from "@/components/app/form";
import { type HomeForm, PlanEditor } from "@/components/app/household-editors";
import { useAction } from "@/components/app/use-action";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerDescription, DrawerFooter, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { DURATION_PRESETS } from "@/lib/i18n/tr";
import type { PlanForm } from "@/lib/schemas";
import { cn } from "@/lib/utils";

export interface PlanSummary {
  id: string;
  name: string;
  days: number;
  outages: string[];
  evacuation: boolean;
  seasonMode: "auto" | "both";
  campStove: boolean;
  active: boolean;
}

export function PlanTabs({ plans, currentId }: { plans: PlanSummary[]; currentId: string }) {
  return (
    <nav aria-label="Planlar" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
      {plans.map((p) => (
        <Link
          key={p.id}
          href={`/plan?plan=${p.id}`}
          aria-current={p.id === currentId ? "page" : undefined}
          className={cn(
            "inline-flex min-h-11 shrink-0 items-center rounded-full border px-4 text-sm font-medium",
            p.id === currentId ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted",
            !p.active && "opacity-60",
          )}
        >
          {p.name}
        </Link>
      ))}
    </nav>
  );
}

export function DurationChips({ plan, writable }: { plan: PlanSummary; writable: boolean }) {
  const { pending, run } = useAction();
  const [custom, setCustom] = useState("");
  const isPreset = DURATION_PRESETS.some((d) => d.days === plan.days);
  function setDays(days: number) {
    if (!writable || days === plan.days) return;
    void run(() => setPlanDaysAction(plan.id, days));
  }
  return (
    <div className="space-y-2" aria-busy={pending}>
      <ChoiceChips
        ariaLabel="Süre"
        options={[...DURATION_PRESETS.map((d) => ({ value: d.days, label: d.label })), ...(isPreset ? [] : [{ value: plan.days, label: `${plan.days} gün` }])]}
        value={plan.days}
        onChange={(v) => setDays(v as number)}
        className={cn(pending && "opacity-60", !writable && "pointer-events-none")}
      />
      {writable ? (
        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const n = Number(custom);
            if (Number.isInteger(n) && n >= 1 && n <= 730) setDays(n);
            else toast.error("1 ile 730 gün arasında bir süre girin.");
          }}
        >
          <TextInput aria-label="Özel süre (gün)" inputMode="numeric" placeholder="Özel süre (gün)" value={custom} onChange={(e) => setCustom(e.target.value.replace(/\D/g, ""))} className="max-w-44" />
          <Button type="submit" variant="outline" className="h-12" disabled={pending || !custom}>
            Uygula
          </Button>
        </form>
      ) : null}
    </div>
  );
}

export function PlanEditButton({ plan, home, canDelete }: { plan: PlanSummary; home: HomeForm; canDelete: boolean }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<PlanForm>(toForm(plan));
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { pending, run } = useAction();
  const router = useRouter();
  return (
    <>
      <Button
        variant="outline"
        className="h-11"
        onClick={() => {
          setForm(toForm(plan));
          setOpen(true);
        }}
      >
        <Settings2 /> Senaryo
      </Button>
      <Drawer open={open} onOpenChange={setOpen}>
        <DrawerContent className="max-h-[92dvh]">
          <DrawerHeader>
            <DrawerTitle>{plan.name}</DrawerTitle>
            <DrawerDescription>Süre, kesintiler ve mevsim. Kaydedince hedefler yeniden hesaplanır; elle değiştirdikleriniz korunur.</DrawerDescription>
          </DrawerHeader>
          <div className="overflow-y-auto px-4 pb-2">
            <PlanEditor value={form} onChange={setForm} home={home} showName />
            <div className="mt-4">
              <SwitchRow label="Plan etkin" description="Etkin planlar için uyarı ve skor hesaplanır." checked={form.active ?? true} onCheckedChange={(v) => setForm({ ...form, active: v })} />
            </div>
          </div>
          <DrawerFooter className="flex-row">
            {canDelete ? (
              <Button
                variant="destructive"
                className="h-12"
                disabled={pending}
                onClick={() => setConfirmDelete(true)}
                aria-label="Planı sil"
              >
                <Trash2 />
              </Button>
            ) : null}
            <Button
              className="h-12 flex-1"
              disabled={pending}
              onClick={() =>
                void run(() => savePlanAction({ ...form, id: plan.id, evacuation: plan.evacuation }), {
                  success: "Plan güncellendi, hedefler yeniden hesaplandı.",
                  onSuccess: () => setOpen(false),
                })
              }
            >
              {pending ? "Hesaplanıyor…" : "Kaydet"}
            </Button>
          </DrawerFooter>
        </DrawerContent>
      </Drawer>
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={`“${plan.name}” planı silinsin mi?`}
        description="Planın hedefleri ve elle değiştirdiğiniz miktarlar silinir. Stoğunuz ve diğer planlar etkilenmez. Bu işlem geri alınamaz."
        confirmLabel="Planı sil"
        destructive
        pending={pending}
        onConfirm={() =>
          void run(() => deletePlanAction(plan.id), {
            success: `“${plan.name}” planı silindi.`,
            onSuccess: () => {
              setConfirmDelete(false);
              setOpen(false);
              router.push("/plan");
            },
          })
        }
      />
    </>
  );
}

export function NewPlanButton({ home }: { home: HomeForm }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<PlanForm>({ days: 30, outages: ["power", "water"], seasonMode: "auto", campStove: true, evacuation: false });
  const { pending, run } = useAction();
  const router = useRouter();
  return (
    <>
      <Button variant="ghost" className="h-11" onClick={() => setOpen(true)}>
        <Plus /> Yeni plan
      </Button>
      <Drawer open={open} onOpenChange={setOpen}>
        <DrawerContent className="max-h-[92dvh]">
          <DrawerHeader>
            <DrawerTitle>Yeni plan</DrawerTitle>
            <DrawerDescription>Aynı hane için farklı süre ve senaryoları karşılaştırabilirsiniz.</DrawerDescription>
          </DrawerHeader>
          <div className="space-y-4 overflow-y-auto px-4 pb-2">
            <SwitchRow
              label="Evden çıkış (acil çanta) planı"
              description="Çantaya ayrılan ürünler sayılır; ev stoğundan düşülmez."
              checked={!!form.evacuation}
              onCheckedChange={(v) => setForm({ ...form, evacuation: v, days: v ? 3 : form.days })}
            />
            <PlanEditor value={form} onChange={setForm} home={home} showName />
          </div>
          <DrawerFooter>
            <Button
              className="h-12"
              disabled={pending}
              onClick={() =>
                void run(() => savePlanAction(form), {
                  onSuccess: (id) => {
                    setOpen(false);
                    router.push(`/plan?plan=${id}`);
                  },
                })
              }
            >
              {pending ? "Hesaplanıyor…" : "Oluştur"}
            </Button>
          </DrawerFooter>
        </DrawerContent>
      </Drawer>
    </>
  );
}

function toForm(p: PlanSummary): PlanForm {
  return {
    id: p.id,
    name: p.name,
    days: p.days,
    outages: p.outages as PlanForm["outages"],
    evacuation: p.evacuation,
    seasonMode: p.seasonMode,
    campStove: p.campStove,
    active: p.active,
  };
}
