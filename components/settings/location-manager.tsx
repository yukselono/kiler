"use client";

import { Check, MapPin, MoreVertical, Printer, RefreshCw, Snowflake, Trash2 } from "lucide-react";
import { useId, useState } from "react";
import { toast } from "sonner";
import {
  recordFreezeTestAction,
  removeLocationAction,
  rotateQrTokenAction,
  saveLocationAction,
} from "@/app/(app)/ayarlar/konumlar/actions";
import { ChoiceChips, Field, StickyActions, SwitchRow, TextInput } from "@/components/app/form";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { formatNumber, humidityLabel } from "@/lib/i18n/tr";
import type { LocationForm } from "@/lib/schemas";
import { cn } from "@/lib/utils";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { AddButton, EditorActions, EntityCard, SummaryRow } from "./entity-ui";
import { openLabels, PrintLabelsLink } from "./print-labels";
import { SectionTitle, settingsCard, settingsColumns, settingsEmpty, settingsList } from "./settings-header";
import { useAction } from "@/components/app/use-action";

export interface LocationRow {
  id: string;
  form: LocationForm;
  activeLots: number;
  freezeTestPending: boolean;
}

const FREEZE_HINT = "En soğuk gecede dolaba bir bardak su koyun; sabah donmuş mu?";
const WINTER_RANGE = { min: -50, max: 40 };
const SUMMER_RANGE = { min: -10, max: 80 };

const EMPTY_LOCATION: LocationForm = {
  name: "",
  heated: true,
  winterMinC: null,
  summerMaxC: null,
  sunlight: false,
  humidity: "normal",
  floorLevelOpen: false,
  childLock: false,
  isHigh: false,
};

let draftSeq = 0;

const temp = (v: number) => `${formatNumber(v)} °C`;

function locationBadges(l: LocationForm, freezeTestPending: boolean) {
  return [
    l.heated ? "Isıtılıyor" : "Isıtılmıyor",
    l.winterMinC != null ? `Kışın en düşük ${temp(l.winterMinC)}` : l.heated ? null : "Kış sıcaklığı bilinmiyor",
    l.summerMaxC != null ? `Yazın en yüksek ${temp(l.summerMaxC)}` : null,
    l.sunlight ? "Güneş alıyor" : null,
    l.humidity === "humid" ? "Nemli" : null,
    l.floorLevelOpen ? "Yere yakın, açık" : null,
    l.childLock ? "Çocuk kilidi" : null,
    l.isHigh ? "Yüksek raf" : null,
    freezeTestPending ? "Donma testi bekliyor" : null,
  ];
}

export function LocationManager({
  householdId,
  locations,
  writable,
}: {
  householdId: string;
  locations: LocationRow[];
  writable: boolean;
}) {
  const [openIds, setOpenIds] = useState<Set<string>>(() => new Set());
  const [drafts, setDrafts] = useState<{ key: string; value: LocationForm }[]>([]);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());

  const setOpen = (id: string, open: boolean) =>
    setOpenIds((s) => {
      const next = new Set(s);
      if (open) next.add(id);
      else next.delete(id);
      return next;
    });
  const toggleSelected = (id: string) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  // Silinen konumlar seçimden düşer
  const selectedIds = locations.filter((l) => selected.has(l.id)).map((l) => l.id);

  return (
    <div>
      <div className={settingsColumns}>
        <section aria-labelledby="labels-title">
          <SectionTitle id="labels-title">QR etiketleri</SectionTitle>
          <div className={cn(settingsCard, "space-y-4")}>
            <p className="text-sm text-muted-foreground">
              A4 kâğıda yazdırın (sayfada 12 etiket), kesin ve dolaplara yapıştırın. Telefon kamerasıyla okutunca o konumdaki
              ürünler açılır; etiket tek başına bilgi göstermez, giriş gerekir.
            </p>
            <div className="flex flex-wrap gap-2">
              <PrintLabelsLink variant="default" className="min-w-48 flex-1" disabled={locations.length === 0}>
                Tüm etiketleri yazdır
              </PrintLabelsLink>
              <Button
                type="button"
                variant="outline"
                className="h-12 flex-1"
                aria-pressed={selecting}
                disabled={locations.length === 0}
                onClick={() => {
                  setSelecting((s) => !s);
                  setSelected(new Set());
                }}
              >
                {selecting ? "Seçimi kapat" : "Seçerek yazdır"}
              </Button>
            </div>
          </div>
        </section>

        <section aria-labelledby="locations-title">
          <SectionTitle id="locations-title">Konumlar ({locations.length})</SectionTitle>
          {selecting ? (
            <p className="mb-3 px-1 text-sm text-muted-foreground" aria-live="polite">
              Yazdırılacak konumlara dokunun. {selectedIds.length} konum seçildi.
            </p>
          ) : (
            <p className="mb-3 px-1 text-sm text-muted-foreground">
              Sıcaklık, güneş ve nem bilgisi mevsim uyarılarında kullanılır (ör. kışın donan balkon dolabındaki su).
            </p>
          )}
          {locations.length === 0 && drafts.length === 0 ? (
            <p className={settingsEmpty}>
              Henüz konum yok. Ürünleri sakladığınız yerleri ekleyin: mutfak dolabı, kiler, merdiven altı, balkon dolabı…
            </p>
          ) : null}
          <ul className={settingsList}>
            {locations.map((l) =>
              selecting ? (
                <SelectableLocation
                  key={l.id}
                  row={l}
                  selected={selected.has(l.id)}
                  onToggle={() => toggleSelected(l.id)}
                />
              ) : (
                <LocationItem
                  key={l.id}
                  householdId={householdId}
                  row={l}
                  writable={writable}
                  open={openIds.has(l.id)}
                  onOpenChange={(o) => setOpen(l.id, o)}
                />
              ),
            )}
            {!selecting
              ? drafts.map((d) => (
                  <LocationItem
                    key={d.key}
                    householdId={householdId}
                    row={{ id: "", form: d.value, activeLots: 0, freezeTestPending: false }}
                    isNew
                    writable={writable}
                    open
                    onOpenChange={() => setDrafts((arr) => arr.filter((x) => x.key !== d.key))}
                  />
                ))
              : null}
          </ul>
          {writable && !selecting ? (
            <div className="mt-3">
              <AddButton onClick={() => setDrafts((arr) => [...arr, { key: `yeni-${++draftSeq}`, value: { ...EMPTY_LOCATION } }])}>
                Konum ekle
              </AddButton>
            </div>
          ) : null}
        </section>
      </div>

      {selecting ? (
        <StickyActions>
          <Button
            type="button"
            variant="outline"
            className="h-12"
            onClick={() =>
              setSelected(selectedIds.length === locations.length ? new Set() : new Set(locations.map((l) => l.id)))
            }
          >
            {selectedIds.length === locations.length ? "Seçimi temizle" : "Tümünü seç"}
          </Button>
          <PrintLabelsLink ids={selectedIds} variant="default" className="flex-1" disabled={selectedIds.length === 0}>
            Seçilenleri yazdır ({selectedIds.length})
          </PrintLabelsLink>
        </StickyActions>
      ) : null}
    </div>
  );
}

function SelectableLocation({ row, selected, onToggle }: { row: LocationRow; selected: boolean; onToggle: () => void }) {
  return (
    <li>
      <button
        type="button"
        role="checkbox"
        aria-checked={selected}
        onClick={onToggle}
        className={cn(
          "flex min-h-16 w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/60 focus-visible:-outline-offset-2 lg:px-6",
          selected && "bg-primary/10 hover:bg-primary/10",
        )}
      >
        <span
          className={cn(
            "flex size-7 shrink-0 items-center justify-center rounded-md border-2",
            selected ? "border-primary bg-primary text-primary-foreground" : "border-input",
          )}
        >
          {selected ? <Check className="size-4" aria-hidden /> : null}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{row.form.name}</span>
          <span className="block text-sm text-muted-foreground">{row.activeLots ? `${row.activeLots} ürün` : "Boş"}</span>
        </span>
      </button>
    </li>
  );
}

function LocationItem({
  householdId,
  row,
  isNew = false,
  writable,
  open,
  onOpenChange,
}: {
  householdId: string;
  row: LocationRow;
  isNew?: boolean;
  writable: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [draft, setDraft] = useState<LocationForm>(row.form);
  const [invalid, setInvalid] = useState<Record<string, boolean>>({});
  const [confirm, setConfirm] = useState<"delete" | "rotate" | null>(null);
  const save = useAction();
  const action = useAction();
  const l = row.form;
  const needsFreezeTest = !l.heated && (row.freezeTestPending || l.winterMinC == null);

  function submit() {
    if (!draft.name.trim() || Object.values(invalid).some(Boolean)) return;
    save.run(() => saveLocationAction(householdId, { ...draft, id: isNew ? undefined : row.id, name: draft.name.trim() }), {
      success: isNew ? `${draft.name.trim()} eklendi.` : "Kaydedildi.",
      onSuccess: () => onOpenChange(false),
    });
  }

  const menu = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="ghost" className="size-12" aria-label={`${l.name}: diğer işlemler`}>
          <MoreVertical className="size-5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuItem className="min-h-12 px-3 text-base" onSelect={() => openLabels([row.id])}>
          <Printer /> Etiketini yazdır
        </DropdownMenuItem>
        {writable ? (
          <>
            <DropdownMenuItem className="min-h-12 px-3 text-base" onSelect={() => setConfirm("rotate")}>
              <RefreshCw /> QR&apos;ı yenile
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" className="min-h-12 px-3 text-base" onSelect={() => setConfirm("delete")}>
              <Trash2 /> Sil
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <EntityCard highlight={open}>
      {isNew ? (
        <div className="flex min-h-14 items-center gap-3 px-4 pt-3 lg:px-6">
          <span className="shrink-0 text-muted-foreground">
            <MapPin className="size-6" aria-hidden />
          </span>
          <span className="font-medium">Yeni konum</span>
        </div>
      ) : (
        <SummaryRow
          icon={<MapPin className="size-5" aria-hidden />}
          title={l.name}
          subtitle={row.activeLots ? `${row.activeLots} ürün` : "Boş"}
          badges={open ? [] : locationBadges(l, row.freezeTestPending)}
          open={open}
          onToggle={() => {
            if (!open) {
              setDraft(row.form);
              setInvalid({});
            }
            onOpenChange(!open);
          }}
          controls={menu}
        />
      )}

      {!open && needsFreezeTest ? (
        <FreezeTest
          householdId={householdId}
          locationId={row.id}
          writable={writable}
          known={l.winterMinC}
          pending={row.freezeTestPending}
        />
      ) : null}

      {open ? (
        <form
          noValidate
          className="space-y-5 border-t p-4 lg:p-6"
          onSubmit={(e) => {
            e.preventDefault();
            if (writable) submit();
          }}
        >
          <fieldset disabled={!writable || save.pending} className="min-w-0 space-y-5">
            <LocationEditor
              value={draft}
              onChange={setDraft}
              onValidity={(field, ok) => setInvalid((s) => ({ ...s, [field]: !ok }))}
            />
          </fieldset>
          {!isNew && !l.heated ? (
            <FreezeTest
              householdId={householdId}
              locationId={row.id}
              writable={writable}
              known={l.winterMinC}
              pending={row.freezeTestPending}
              inline
            />
          ) : null}
          {writable ? (
            <EditorActions
              pending={save.pending}
              onCancel={() => onOpenChange(false)}
              saveLabel={isNew ? "Konumu ekle" : "Kaydet"}
              canSave={!!draft.name.trim() && !Object.values(invalid).some(Boolean)}
            />
          ) : (
            <Button type="button" variant="outline" className="h-12 w-full" onClick={() => onOpenChange(false)}>
              Kapat
            </Button>
          )}
        </form>
      ) : null}

      <ConfirmDialog
        open={confirm === "rotate"}
        onOpenChange={(o) => setConfirm(o ? "rotate" : null)}
        title={`${l.name}: QR yenilensin mi?`}
        description="Bu konumun basılı etiketi artık çalışmaz. Yeni etiketi yazdırıp eskisinin üstüne yapıştırın. Etiket kaybolduysa ya da başkasının eline geçtiyse kullanın."
        confirmLabel="QR'ı yenile"
        pending={action.pending}
        onConfirm={() =>
          action.run(() => rotateQrTokenAction(householdId, row.id), {
            onSuccess: () => {
              setConfirm(null);
              toast.success("QR yenilendi. Yeni etiketi yazdırın.", {
                action: { label: "Yazdır", onClick: () => openLabels([row.id]) },
              });
            },
          })
        }
      />
      <ConfirmDialog
        open={confirm === "delete"}
        onOpenChange={(o) => setConfirm(o ? "delete" : null)}
        title={`${l.name} silinsin mi?`}
        description={
          row.activeLots
            ? `Bu konumdaki ${row.activeLots} ürün silinmez, konumsuz kalır. Etiketi de artık çalışmaz.`
            : "Konumun etiketi artık çalışmaz. Bu işlem geri alınamaz."
        }
        confirmLabel="Konumu sil"
        destructive
        pending={action.pending}
        onConfirm={() =>
          action.run(() => removeLocationAction(householdId, row.id), {
            success: `${l.name} silindi.`,
            onSuccess: () => setConfirm(null),
          })
        }
      />
    </EntityCard>
  );
}

/** Donma testi hızlı sonucu (SPEC §8.1) */
function FreezeTest({
  householdId,
  locationId,
  writable,
  known,
  pending,
  inline = false,
}: {
  householdId: string;
  locationId: string;
  writable: boolean;
  known: number | null | undefined;
  pending: boolean;
  inline?: boolean;
}) {
  const { pending: busy, run } = useAction();
  const record = (froze: boolean) =>
    run(() => recordFreezeTestAction(householdId, locationId, froze), { success: (d) => d.message });
  return (
    <div className={cn("space-y-2", inline ? "rounded-xl bg-muted/50 p-3" : "px-4 pb-4 lg:px-6")}>
      <p className="flex items-start gap-2 text-sm">
        <Snowflake className="mt-0.5 size-4 shrink-0 text-chart-4" aria-hidden />
        <span>
          <span className="font-medium">Donma testi{pending ? " bekliyor" : ""}.</span> {FREEZE_HINT}
          {known != null ? <span className="text-muted-foreground"> Kayıtlı en düşük: {temp(known)}.</span> : null}
        </span>
      </p>
      {writable ? (
        <div className="grid grid-cols-2 gap-2" aria-busy={busy}>
          <Button type="button" variant="outline" className="h-12" disabled={busy} onClick={() => record(true)}>
            Dondu
          </Button>
          <Button type="button" variant="outline" className="h-12" disabled={busy} onClick={() => record(false)}>
            Donmadı
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/** Konum iklim profili düzenleyicisi (SPEC §8.1) */
function LocationEditor({
  value,
  onChange,
  onValidity,
}: {
  value: LocationForm;
  onChange: (next: LocationForm) => void;
  onValidity: (field: "winterMinC" | "summerMaxC", ok: boolean) => void;
}) {
  const id = useId();
  const set = (patch: Partial<LocationForm>) => onChange({ ...value, ...patch });
  const nameError = value.name.trim() ? null : "Konum adı gerekli.";
  return (
    <>
      <Field label="Konum adı" htmlFor={`${id}-name`} error={nameError}>
        <TextInput
          id={`${id}-name`}
          value={value.name}
          maxLength={60}
          autoComplete="off"
          placeholder="Mutfak üst dolap"
          aria-invalid={!!nameError}
          onChange={(e) => set({ name: e.target.value })}
        />
      </Field>
      <SwitchRow
        label="Isıtılan bir yer"
        description="Evin içinde, kışın donmayan yer. Balkon dolabı, depo, garaj genelde ısıtılmaz."
        checked={value.heated ?? true}
        onCheckedChange={(heated) => set({ heated })}
      />
      <TemperatureField
        id={`${id}-winter`}
        label="Kışın en düşük sıcaklık"
        hint={
          value.heated
            ? "Isıtılan yerlerde boş bırakabilirsiniz."
            : "Bilmiyorsanız boş bırakın; ilk kış için donma testi görevi açılır."
        }
        range={WINTER_RANGE}
        value={value.winterMinC}
        onChange={(winterMinC, ok) => {
          onValidity("winterMinC", ok);
          if (ok) set({ winterMinC });
        }}
      />
      <TemperatureField
        id={`${id}-summer`}
        label="Yazın en yüksek sıcaklık"
        hint="Tahmini yeterli. Güneş alan camlı balkon 40 °C'yi geçebilir."
        range={SUMMER_RANGE}
        value={value.summerMaxC}
        onChange={(summerMaxC, ok) => {
          onValidity("summerMaxC", ok);
          if (ok) set({ summerMaxC });
        }}
      />
      <SwitchRow
        label="Güneş alıyor"
        description="Doğrudan güneş ışığı vuruyor."
        checked={value.sunlight ?? false}
        onCheckedChange={(sunlight) => set({ sunlight })}
      />
      <Field label="Nem">
        <ChoiceChips
          ariaLabel="Nem"
          options={(Object.keys(humidityLabel) as (keyof typeof humidityLabel)[]).map((k) => ({
            value: k,
            label: humidityLabel[k],
          }))}
          value={value.humidity ?? "normal"}
          onChange={(v) => set({ humidity: v as LocationForm["humidity"] })}
        />
      </Field>
      <SwitchRow
        label="Yere yakın ve açık"
        description="Kapaksız ya da kilitsiz alt raf: küçük çocuklar erişebilir (çocuk güvenliği uyarısı)."
        checked={value.floorLevelOpen ?? false}
        onCheckedChange={(floorLevelOpen) => set({ floorLevelOpen })}
      />
      <SwitchRow
        label="Çocuk kilidi var"
        checked={value.childLock ?? false}
        onCheckedChange={(childLock) => set({ childLock })}
      />
      <SwitchRow
        label="Yüksek raf / üst dolap"
        description="Çocukların erişemeyeceği yükseklikte."
        checked={value.isHigh ?? false}
        onCheckedChange={(isHigh) => set({ isHigh })}
      />
    </>
  );
}

function formatTemp(v: number | null | undefined) {
  return v == null ? "" : String(v).replace(".", ",");
}

/** Sıcaklık girişi: ondalık klavyede eksi işareti olmadığı için ± düğmesi var. */
function TemperatureField({
  id,
  label,
  hint,
  range,
  value,
  onChange,
}: {
  id: string;
  label: string;
  hint: string;
  range: { min: number; max: number };
  value: number | null | undefined;
  onChange: (value: number | null, ok: boolean) => void;
}) {
  const [text, setText] = useState(() => formatTemp(value));
  const [error, setError] = useState<string | null>(null);

  function update(raw: string) {
    const t = raw.replace(/−/g, "-").replace(/[^\d,.-]/g, "");
    setText(t);
    const norm = t.replace(",", ".");
    if (norm === "" || norm === "-") {
      setError(null);
      onChange(null, true);
      return;
    }
    const n = Number(norm);
    if (!/^-?\d+([.]\d+)?$/.test(norm) || !Number.isFinite(n)) {
      setError("Bir sayı girin (ör. -5 ya da 35).");
      onChange(null, false);
      return;
    }
    if (n < range.min || n > range.max) {
      setError(`${range.min} ile ${range.max} °C arasında olmalı.`);
      onChange(null, false);
      return;
    }
    setError(null);
    onChange(n, true);
  }

  return (
    <Field label={`${label} (°C)`} htmlFor={id} hint={hint} error={error}>
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          className="size-12 shrink-0 text-lg"
          aria-label={`${label}: eksi / artı`}
          onClick={() => update(text.startsWith("-") ? text.slice(1) : `-${text}`)}
        >
          ±
        </Button>
        <TextInput
          id={id}
          inputMode="decimal"
          autoComplete="off"
          placeholder="Bilinmiyor"
          value={text}
          aria-invalid={!!error}
          onChange={(e) => update(e.target.value)}
        />
        <span className="shrink-0 text-sm text-muted-foreground" aria-hidden>
          °C
        </span>
      </div>
    </Field>
  );
}
