"use client";

import { BatteryMedium, Trash2 } from "lucide-react";
import { useId, useState } from "react";
import { addDefaultDevicesAction, removeDeviceAction, saveDeviceAction } from "@/app/(app)/ayarlar/cihazlar/actions";
import { ChoiceChips, Field, TextInput } from "@/components/app/form";
import { parseDecimal } from "@/components/app/household-editors";
import { Button } from "@/components/ui/button";
import { batteryTypeLabel, formatNumber } from "@/lib/i18n/tr";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { AddButton, EditorActions, EntityCard, SummaryRow } from "./entity-ui";
import { SectionTitle, settingsCard, settingsColumns, settingsEmpty, settingsList } from "./settings-header";
import { cn } from "@/lib/utils";
import { useAction } from "@/components/app/use-action";

type BatteryType = keyof typeof batteryTypeLabel;

export interface DeviceRow {
  id?: string;
  name: string;
  batteryType: BatteryType;
  batteryCount: number;
  runtimeHours: number;
  dailyUseHours: number;
}

export interface DefaultDeviceRow {
  name: string;
  batteryType: BatteryType;
  batteryCount: number;
  runtimeHours: number;
  dailyUseHours: number;
  /** Kaç adet varsayılır (yetişkin başına olanlar yetişkin sayısıyla çarpılmış) */
  count: number;
  perAdult: boolean;
}

const COUNTED: BatteryType[] = ["AA", "AAA"];
const fmt = (n: number) => formatNumber(n, 2);

function deviceBadges(d: DeviceRow) {
  return [
    `${fmt(d.runtimeHours)} sa çalışır`,
    `günde ${fmt(d.dailyUseHours)} sa`,
    COUNTED.includes(d.batteryType) ? null : "Pil hedefine eklenmez",
  ];
}

let draftSeq = 0;

export function DeviceManager({
  householdId,
  devices,
  defaults,
  writable,
}: {
  householdId: string;
  devices: DeviceRow[];
  defaults: DefaultDeviceRow[];
  writable: boolean;
}) {
  const [openIds, setOpenIds] = useState<Set<string>>(() => new Set());
  const [drafts, setDrafts] = useState<{ key: string; value: DeviceRow }[]>([]);
  const addDefaults = useAction();
  const usingDefaults = devices.length === 0;

  const setOpen = (id: string, open: boolean) =>
    setOpenIds((s) => {
      const next = new Set(s);
      if (open) next.add(id);
      else next.delete(id);
      return next;
    });

  return (
    <div className={settingsColumns}>
      <div>
        <section aria-labelledby="how-title">
          <SectionTitle id="how-title">Nasıl hesaplanır?</SectionTitle>
          <div className={cn(settingsCard, "space-y-2 text-sm")}>
            <p>
              AA ve AAA pil hedefi cihazlarınıza göre hesaplanır: her cihaz için{" "}
              <span className="font-medium">⌈gün × günlük kullanım ÷ çalışma süresi⌉ + 1 yedek</span> set × pil adedi.
            </p>
            <p className="text-muted-foreground">
              18650, USB (şarjlı) ve dahili pilli cihazlar pil hedefine eklenmez; telefon ve powerbank ihtiyacı ayrıca
              hesaplanır.
            </p>
          </div>
        </section>

        <section aria-labelledby="defaults-title">
          <SectionTitle id="defaults-title">Varsayılan cihazlar</SectionTitle>
          <div className={cn(settingsCard, "space-y-4")}>
            <p className="text-sm">
              {usingDefaults ? (
                <>
                  Henüz cihaz eklemediniz; pil hedefi şu <span className="font-medium">varsayılan cihazlarla</span>{" "}
                  hesaplanıyor:
                </>
              ) : (
                <>
                  Kendi cihaz listeniz kullanılıyor; aşağıdaki varsayılanlar <span className="font-medium">hesaba katılmıyor</span>.
                  Tüm cihazları silerseniz yeniden kullanılır.
                </>
              )}
            </p>
            <ul className="space-y-1 text-sm text-muted-foreground">
              {defaults.map((d, i) => (
                <li key={`${i}-${d.name}`}>
                  <span className="font-medium text-foreground">{d.name}</span>
                  {d.perAdult ? ` (yetişkin başına: ${d.count})` : d.count > 1 ? ` × ${d.count}` : ""} — {d.batteryCount} ×{" "}
                  {batteryTypeLabel[d.batteryType]}, {fmt(d.runtimeHours)} sa çalışır, günde {fmt(d.dailyUseHours)} sa
                </li>
              ))}
              {defaults.length === 0 ? <li>Varsayılan cihaz yok.</li> : null}
            </ul>
            {usingDefaults && writable && defaults.some((d) => d.count > 0) ? (
              <Button
                type="button"
                variant="outline"
                className="h-12 w-full"
                disabled={addDefaults.pending}
                onClick={() =>
                  addDefaults.run(() => addDefaultDevicesAction(householdId), {
                    success: (d) => `${d.added} cihaz eklendi. Artık bunları düzenleyebilirsiniz.`,
                  })
                }
              >
                {addDefaults.pending ? "Ekleniyor…" : "Varsayılanları listeme ekle ve düzenle"}
              </Button>
            ) : null}
          </div>
        </section>

      </div>

      <section aria-labelledby="devices-title">
        <SectionTitle id="devices-title">Cihazlarım ({devices.length})</SectionTitle>
        {devices.length === 0 && drafts.length === 0 ? (
          <p className={settingsEmpty}>
            Cihaz eklenmemiş. Evdeki fener, kafa lambası, radyo gibi pilli cihazları ekleyin; ilk cihazla birlikte
            varsayılanlar devre dışı kalır.
          </p>
        ) : null}
        <ul className={settingsList}>
          {devices.map((d) => (
            <DeviceItem
              key={d.id}
              householdId={householdId}
              device={d}
              writable={writable}
              open={openIds.has(d.id ?? "")}
              onOpenChange={(o) => setOpen(d.id ?? "", o)}
            />
          ))}
          {drafts.map((d) => (
            <DeviceItem
              key={d.key}
              householdId={householdId}
              device={d.value}
              isNew
              writable={writable}
              open
              onOpenChange={() => setDrafts((arr) => arr.filter((x) => x.key !== d.key))}
            />
          ))}
        </ul>
        {writable ? (
          <div className="mt-3">
            <AddButton
              onClick={() =>
                setDrafts((arr) => [
                  ...arr,
                  {
                    key: `yeni-${++draftSeq}`,
                    value: { name: "", batteryType: "AA", batteryCount: 2, runtimeHours: 10, dailyUseHours: 2 },
                  },
                ])
              }
            >
              Cihaz ekle
            </AddButton>
          </div>
        ) : null}
      </section>
    </div>
  );
}

interface DeviceDraft {
  name: string;
  batteryType: BatteryType;
  batteryCount: string;
  runtimeHours: string;
  dailyUseHours: string;
}

const toDraft = (d: DeviceRow): DeviceDraft => ({
  name: d.name,
  batteryType: d.batteryType,
  batteryCount: String(d.batteryCount),
  runtimeHours: String(d.runtimeHours).replace(".", ","),
  dailyUseHours: String(d.dailyUseHours).replace(".", ","),
});

function validate(d: DeviceDraft) {
  const count = parseDecimal(d.batteryCount);
  const runtime = parseDecimal(d.runtimeHours);
  const daily = parseDecimal(d.dailyUseHours);
  const errors: Partial<Record<keyof DeviceDraft, string>> = {};
  if (!d.name.trim()) errors.name = "Cihaz adı gerekli.";
  if (count === null || !Number.isInteger(count) || count < 1 || count > 48) errors.batteryCount = "1–48 arası tam sayı.";
  if (runtime === null || runtime <= 0 || runtime > 10_000) errors.runtimeHours = "0'dan büyük bir süre girin.";
  if (daily === null || daily < 0 || daily > 24) errors.dailyUseHours = "0–24 saat arası.";
  return { errors, count, runtime, daily };
}

function DeviceItem({
  householdId,
  device,
  isNew = false,
  writable,
  open,
  onOpenChange,
}: {
  householdId: string;
  device: DeviceRow;
  isNew?: boolean;
  writable: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState<DeviceDraft>(() => toDraft(device));
  const [touched, setTouched] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const save = useAction();
  const remove = useAction();
  const set = (patch: Partial<DeviceDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const { errors, count, runtime, daily } = validate(draft);
  const hasErrors = Object.keys(errors).length > 0;
  const shownError = (k: keyof DeviceDraft) => (touched || draft[k] !== toDraft(device)[k] ? errors[k] : undefined);

  if (!open) {
    return (
      <EntityCard>
        <SummaryRow
          icon={<BatteryMedium className="size-5" aria-hidden />}
          title={device.name}
          subtitle={`${device.batteryCount} × ${batteryTypeLabel[device.batteryType]}`}
          badges={deviceBadges(device)}
          open={false}
          onToggle={() => {
            setDraft(toDraft(device));
            setTouched(false);
            onOpenChange(true);
          }}
        />
      </EntityCard>
    );
  }

  return (
    <EntityCard highlight>
      <form
        noValidate
        className="space-y-4 p-4 lg:p-6"
        onSubmit={(e) => {
          e.preventDefault();
          setTouched(true);
          if (!writable || hasErrors || count === null || runtime === null || daily === null) return;
          save.run(
            () =>
              saveDeviceAction(householdId, {
                id: device.id,
                name: draft.name.trim(),
                batteryType: draft.batteryType,
                batteryCount: count,
                runtimeHours: runtime,
                dailyUseHours: daily,
              }),
            { success: isNew ? "Cihaz eklendi." : "Kaydedildi.", onSuccess: () => onOpenChange(false) },
          );
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-semibold">{isNew ? "Yeni cihaz" : device.name}</h3>
          {writable && !isNew ? (
            <Button
              type="button"
              variant="ghost"
              className="size-12"
              aria-label={`${device.name} cihazını sil`}
              onClick={() => setConfirmOpen(true)}
            >
              <Trash2 className="size-5" />
            </Button>
          ) : null}
        </div>
        <fieldset disabled={!writable || save.pending} className="min-w-0 space-y-4">
          <Field label="Cihaz adı" htmlFor={`${id}-name`} error={shownError("name")}>
            <TextInput
              id={`${id}-name`}
              value={draft.name}
              maxLength={60}
              autoComplete="off"
              placeholder="Kamp feneri"
              onChange={(e) => set({ name: e.target.value })}
            />
          </Field>
          <Field label="Pil tipi">
            <ChoiceChips
              ariaLabel="Pil tipi"
              options={(Object.keys(batteryTypeLabel) as BatteryType[]).map((k) => ({ value: k, label: batteryTypeLabel[k] }))}
              value={draft.batteryType}
              onChange={(v) => set({ batteryType: v as BatteryType })}
            />
          </Field>
          <div className="grid grid-cols-3 gap-2">
            <Field label="Pil adedi" htmlFor={`${id}-count`} error={shownError("batteryCount")}>
              <TextInput
                id={`${id}-count`}
                inputMode="numeric"
                value={draft.batteryCount}
                onChange={(e) => set({ batteryCount: e.target.value.replace(/[^\d]/g, "") })}
              />
            </Field>
            <Field label="Çalışma (sa)" htmlFor={`${id}-runtime`} error={shownError("runtimeHours")}>
              <TextInput
                id={`${id}-runtime`}
                inputMode="decimal"
                value={draft.runtimeHours}
                onChange={(e) => set({ runtimeHours: e.target.value })}
              />
            </Field>
            <Field label="Günde (sa)" htmlFor={`${id}-daily`} error={shownError("dailyUseHours")}>
              <TextInput
                id={`${id}-daily`}
                inputMode="decimal"
                value={draft.dailyUseHours}
                onChange={(e) => set({ dailyUseHours: e.target.value })}
              />
            </Field>
          </div>
          <p className="text-sm text-muted-foreground">
            Çalışma süresi: bir set pille kaç saat çalıştığı (ambalajda yazar). Günde: kesintide günde kaç saat
            kullanacağınız.
          </p>
        </fieldset>
        {writable ? (
          <EditorActions
            pending={save.pending}
            onCancel={() => onOpenChange(false)}
            saveLabel={isNew ? "Cihazı ekle" : "Kaydet"}
            canSave={!hasErrors}
          />
        ) : (
          <Button type="button" variant="outline" className="h-12 w-full" onClick={() => onOpenChange(false)}>
            Kapat
          </Button>
        )}
      </form>
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={`${device.name} silinsin mi?`}
        description="Pil hedefi yeniden hesaplanır. Listede cihaz kalmazsa varsayılan cihazlar kullanılır."
        confirmLabel="Cihazı sil"
        destructive
        pending={remove.pending}
        onConfirm={() =>
          remove.run(() => removeDeviceAction(householdId, device.id ?? ""), {
            success: `${device.name} silindi.`,
            onSuccess: () => {
              setConfirmOpen(false);
              onOpenChange(false);
            },
          })
        }
      />
    </EntityCard>
  );
}
