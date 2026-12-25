"use client";

import { Plus, Settings2, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { deletePlanAction, savePlanAction } from "@/app/(app)/plan/actions";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { SwitchRow } from "@/components/app/form";
import { type HomeForm, PlanEditor } from "@/components/app/household-editors";
import { RiskSection } from "@/components/risk/risk-section";
import { useAction } from "@/components/app/use-action";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerDescription, DrawerFooter, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import { type PlaceValue, type PlanDraft, suggestRisks } from "@/lib/risk/draft";
import type { PlanRisks } from "@/lib/risk/risks";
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
  risks: PlanRisks | null;
}

/** Planla birlikte düzenlenen hane bilgisi */
export interface PlanSetting {
  home: HomeForm;
  place: PlaceValue;
  /** Etkin çıkış çantası planı var mı */
  bag: boolean;
}

const samePlace = (a: PlaceValue, b: PlaceValue) => a.country === b.country && a.city === b.city && a.district === b.district;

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
            p.id === currentId ? "border-primary bg-primary/10" : "bg-card hover:bg-muted",
            !p.active && "opacity-60",
          )}
        >
          {p.name}
        </Link>
      ))}
    </nav>
  );
}

/** `pickRisks`: riski seçilmemiş planı önerilen risklerle açar. */
export function PlanEditButton({ plan, setting, canDelete, pickRisks }: { plan: PlanSummary; setting: PlanSetting; canDelete: boolean; pickRisks?: boolean }) {
  const { home } = setting;
  const start = (): PlanDraft => {
    const draft = { plan: toForm(plan), place: setting.place, bag: setting.bag };
    return pickRisks ? suggestRisks(draft, home) : draft;
  };
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<PlanDraft>(start);
  const form = draft.plan;
  const setForm = (next: PlanForm) => setDraft({ ...draft, plan: next });
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { pending, run } = useAction();
  const router = useRouter();
  return (
    <>
      <Button
        variant={pickRisks ? "default" : "outline"}
        className={cn("h-12", !pickRisks && "bg-card")}
        data-testid={pickRisks ? "plan-pick-risks" : "plan-edit"}
        onClick={() => {
          setDraft(start());
          setOpen(true);
        }}
      >
        {pickRisks ? (
          "Riskleri seç"
        ) : (
          <>
            <Settings2 /> Planı düzenle
          </>
        )}
      </Button>
      <Drawer open={open} onOpenChange={setOpen}>
        <DrawerContent className="max-h-[92dvh] lg:mx-auto lg:max-w-2xl">
          <DrawerHeader>
            <DrawerTitle>{plan.name}</DrawerTitle>
            <DrawerDescription>
              {plan.evacuation ? "Süre ve mevsim." : "Yer, riskler ve süre."} Kaydedince hedefler yeniden hesaplanır; elle değiştirdikleriniz korunur.
            </DrawerDescription>
          </DrawerHeader>
          <div className="space-y-5 overflow-y-auto px-4 pb-2">
            {plan.evacuation ? null : <RiskSection idPrefix="plan" draft={draft} onChange={setDraft} home={home} showPlace />}
            <PlanEditor value={form} onChange={setForm} home={home} showName />
            <div>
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
                void run(() => savePlanAction({ ...form, id: plan.id, evacuation: plan.evacuation }, plan.evacuation ? undefined : extras(draft, setting)), {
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

export function NewPlanButton({ setting }: { setting: PlanSetting }) {
  const { home } = setting;
  const start = () => suggestRisks({ plan: { days: 3, outages: [], seasonMode: "auto", campStove: true, evacuation: false }, place: setting.place, bag: setting.bag }, home);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<PlanDraft>(start);
  const form = draft.plan;
  const setForm = (next: PlanForm) => setDraft({ ...draft, plan: next });
  const { pending, run } = useAction();
  const router = useRouter();
  return (
    <>
      <Button
        variant="ghost"
        className="h-11"
        onClick={() => {
          setDraft(start());
          setOpen(true);
        }}
      >
        <Plus /> Yeni plan
      </Button>
      <Drawer open={open} onOpenChange={setOpen}>
        <DrawerContent className="max-h-[92dvh] lg:mx-auto lg:max-w-2xl">
          <DrawerHeader>
            <DrawerTitle>Yeni plan</DrawerTitle>
            <DrawerDescription>Aynı hane için farklı risk ve süreleri karşılaştırabilirsiniz.</DrawerDescription>
          </DrawerHeader>
          <div className="space-y-4 overflow-y-auto px-4 pb-2">
            <SwitchRow
              label="Evden çıkış (acil çanta) planı"
              description="Çantaya ayrılan ürünler sayılır; ev stoğundan düşülmez."
              checked={!!form.evacuation}
              onCheckedChange={(v) => setDraft(v ? { ...start(), plan: { ...start().plan, evacuation: true, days: 3, risks: null } } : start())}
            />
            {form.evacuation ? null : <RiskSection idPrefix="yeni" draft={draft} onChange={setDraft} home={home} showPlace hideBag />}
            <PlanEditor value={form} onChange={setForm} home={home} showName />
          </div>
          <DrawerFooter>
            <Button
              className="h-12"
              disabled={pending}
              onClick={() =>
                void run(() => savePlanAction(form, form.evacuation ? undefined : extras({ ...draft, bag: setting.bag }, setting)), {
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

/** Yalnızca değişen hane bilgisi gönderilir. */
function extras(draft: PlanDraft, saved: PlanSetting) {
  return {
    ...(samePlace(draft.place, saved.place) ? {} : { place: draft.place }),
    ...(draft.bag === saved.bag ? {} : { bag: draft.bag }),
  };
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
    risks: p.risks,
  };
}
