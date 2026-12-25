"use client";

/**
 * Hane profili düzenleyicileri: kişi, evcil hayvan, ev özellikleri, plan.
 * Hem karşılama sihirbazında hem Ayarlar'da kullanılır. Durum (state) üst bileşendedir.
 */
import { ChevronDown, ShieldCheck, Trash2 } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useId } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ageInMonths, ageInYears } from "@/lib/dates";
import {
  activityLabel,
  balconyLabel,
  cookingLabel,
  DURATION_PRESETS,
  floorLabel,
  heatingLabel,
  infantFeedingLabel,
  outageLabel,
  seasonModeLabel,
  sexLabel,
} from "@/lib/i18n/tr";
import {
  DIAPER_SIZES,
  DIET_NOTE_MAX,
  diaperSizeLabel,
  HEALTH_CONSENT_LABEL,
  HEALTH_CONSENT_NOTE,
  HEALTH_CONSENT_PURPOSE,
  isDiaperSize,
} from "@/lib/person-fields";
import type { PersonForm, PetForm, PlanForm } from "@/lib/schemas";
import { cn } from "@/lib/utils";
import { BirthDateField } from "./birth-date-field";
import { ChoiceChips, Field, NativeSelect, SwitchRow, TextInput } from "./form";

const opts = <T extends string>(labels: Record<T, string>) =>
  (Object.keys(labels) as T[]).map((value) => ({ value, label: labels[value] }));

export type HomeForm = {
  floor: "ground" | "mid" | "top";
  hasBoosterPump: boolean;
  heating: "combi" | "central" | "electric" | "stove";
  cooking: "gas" | "electric" | "induction";
  balcony: "none" | "open" | "closed";
  hasCar: boolean;
};

export const DEFAULT_HOME: HomeForm = {
  floor: "mid",
  hasBoosterPump: false,
  heating: "combi",
  cooking: "gas",
  balcony: "closed",
  hasCar: false,
};

export function personAge(p: Pick<PersonForm, "birthDate">, today: string) {
  const months = ageInMonths(p.birthDate, today);
  return { months, years: ageInYears(p.birthDate, today) };
}

export function describeAge(p: Pick<PersonForm, "birthDate">, today: string) {
  const { months, years } = personAge(p, today);
  if (months < 0) return "doğmadı";
  if (months < 24) return `${months} aylık`;
  return `${years} yaşında`;
}

const DIAPER_SIZE_OPTIONS = DIAPER_SIZES.map((v) => ({ value: v, label: diaperSizeLabel[v] }));

/**
 * Sağlık bilgileri için açık rıza kutusu (KVKK md. 6). Sihirbazda yerel durumla, Ayarlar → Kişiler'de sunucu
 * işlemiyle kullanılır. `children` ek bilgi (rızayı kimin ne zaman verdiği, eski kayıtlar) için.
 */
export function HealthConsentBox({
  checked,
  onCheckedChange,
  disabled,
  children,
  className,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  children?: ReactNode;
  className?: string;
}) {
  const id = useId();
  return (
    <div className={cn("space-y-3 rounded-2xl border bg-card p-4 in-data-settings:rounded-[1.375rem] in-data-settings:not-dark:border-0 in-data-settings:lg:p-6", className)} data-testid="health-consent">
      <p className="flex items-center gap-2 font-semibold">
        <ShieldCheck className="size-5 text-primary" aria-hidden /> Sağlık bilgileri için açık rıza
      </p>
      <p id={`${id}-desc`} className="text-sm text-muted-foreground">
        {HEALTH_CONSENT_PURPOSE}
      </p>
      <label htmlFor={id} className="flex min-h-12 cursor-pointer items-start gap-3 rounded-xl border px-4 py-3">
        <Checkbox
          id={id}
          className="mt-0.5 size-5"
          checked={checked}
          disabled={disabled}
          aria-describedby={`${id}-desc ${id}-note`}
          onCheckedChange={(v) => onCheckedChange(v === true)}
        />
        <span className="text-sm font-medium">{HEALTH_CONSENT_LABEL}</span>
      </label>
      <p id={`${id}-note`} className="text-xs text-muted-foreground in-data-settings:text-sm">
        {HEALTH_CONSENT_NOTE}{" "}
        <Link href="/gizlilik" className="underline underline-offset-4" target="_blank" rel="noopener">
          Aydınlatma metni
        </Link>
      </p>
      {children}
    </div>
  );
}

export function PersonEditor({
  value,
  onChange,
  onRemove,
  babies,
  today,
  index,
  healthEnabled,
}: {
  value: PersonForm;
  onChange: (next: PersonForm) => void;
  onRemove?: () => void;
  babies: { key: string; nickname: string }[];
  today: string;
  index: number;
  /** Hanenin sağlık bilgisi rızası var mı? Yoksa sağlık alanları kilitlidir (ve sunucuda kaydedilmez). */
  healthEnabled: boolean;
}) {
  const p = value;
  const set = (patch: Partial<PersonForm>) => onChange({ ...p, ...patch });
  const { months, years } = personAge(p, today);
  const isInfant = months >= 0 && months < 24;
  const diaperAge = months >= 0 && months < 48;
  const canBreastfeed = p.sex === "female" && years >= 12;
  const id = `p${index}`;

  return (
    <div className="space-y-4 rounded-2xl border bg-card p-4 in-data-settings:border-0 in-data-settings:bg-transparent in-data-settings:p-0" data-testid="person-editor">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">
          {p.nickname || `Kişi ${index + 1}`}{" "}
          <span className="text-sm font-normal text-muted-foreground">· {describeAge(p, today)}</span>
        </h3>
        {onRemove ? (
          <Button type="button" variant="ghost" size="icon-lg" className="in-data-settings:size-11" onClick={onRemove} aria-label="Kişiyi kaldır">
            <Trash2 />
          </Button>
        ) : null}
      </div>

      <Field label="Takma ad" hint="Gerçek ad gerekmez: “Yetişkin A”, “Bebek”." htmlFor={`${id}-name`}>
        <TextInput
          id={`${id}-name`}
          value={p.nickname}
          maxLength={40}
          onChange={(e) => set({ nickname: e.target.value })}
          placeholder="Yetişkin A"
          autoComplete="off"
        />
      </Field>

      <Field label="Doğum tarihi" hint={isInfant ? "Bebeklerde gün de girin." : "Ay ve yıl yeterli."}>
        <BirthDateField
          idPrefix={id}
          value={p.birthDate}
          precision={p.birthPrecision ?? "month"}
          withDay={isInfant}
          today={today}
          onChange={(iso, precision) => set({ birthDate: iso, birthPrecision: precision })}
        />
      </Field>

      <Field label="Cinsiyet" hint="Belirtilmezse kalori için iki değerin ortalaması alınır.">
        <ChoiceChips
          ariaLabel="Cinsiyet"
          options={opts(sexLabel)}
          value={p.sex ?? "unspecified"}
          onChange={(v) => set({ sex: v as PersonForm["sex"] })}
        />
      </Field>

      {!isInfant ? (
        <Field label="Hareket düzeyi" hint="Kesintide evde kalınacağı için varsayılan “hareketsiz”.">
          <ChoiceChips
            ariaLabel="Hareket düzeyi"
            options={opts(activityLabel)}
            value={p.activity ?? "sedentary"}
            onChange={(v) => set({ activity: v as PersonForm["activity"] })}
          />
        </Field>
      ) : null}

      {isInfant ? (
        <>
          <Field label="Beslenme">
            <ChoiceChips
              ariaLabel="Bebek beslenmesi"
              options={opts(infantFeedingLabel)}
              value={p.infantFeeding ?? "breast"}
              onChange={(v) => set({ infantFeeding: v as PersonForm["infantFeeding"] })}
            />
          </Field>
          {p.infantFeeding === "formula" || p.infantFeeding === "mixed" ? (
            <Field label="Günlük mama (ml)" hint="Mama kutusunun etiketinden; doz önerisi yapılmaz." htmlFor={`${id}-ml`}>
              <TextInput
                id={`${id}-ml`}
                inputMode="numeric"
                value={p.formulaMlPerDay ?? ""}
                onChange={(e) => set({ formulaMlPerDay: e.target.value ? Number(e.target.value.replace(/\D/g, "")) : null })}
                placeholder="800"
              />
            </Field>
          ) : null}
          {months >= 4 ? (
            <SwitchRow
              label="Ek gıdaya doktor onayı var"
              description="Onaylıysa kavanoz mama gibi ek gıda kalemleri listeye eklenir."
              checked={!!p.complementaryFoodApproved}
              onCheckedChange={(v) => set({ complementaryFoodApproved: v })}
            />
          ) : null}
        </>
      ) : null}

      {diaperAge ? (
        <SwitchRow
          label="Bez kullanıyor"
          description="Tuvalet eğitimi tamamlanınca kapatın."
          checked={!!p.usesDiapers}
          onCheckedChange={(v) => set({ usesDiapers: v })}
        />
      ) : null}
      {diaperAge && p.usesDiapers ? (
        <Field
          label="Bez bedeni (isteğe bağlı)"
          htmlFor={`${id}-diaper`}
          hint="Paketteki numara. 3 ayda bir “bezler hâlâ doğru bedende mi?” hatırlatmasında gösterilir."
        >
          <NativeSelect
            id={`${id}-diaper`}
            options={DIAPER_SIZE_OPTIONS}
            placeholder="Seçilmedi"
            value={p.diaperSize ?? ""}
            onChange={(e) => set({ diaperSize: isDiaperSize(e.target.value) ? e.target.value : null })}
          />
        </Field>
      ) : null}

      <SwitchRow
        label="Vejetaryen"
        description="Protein kalemlerinde baklagil ve kuruyemiş alternatifi seçilir."
        checked={(p.dietFlags ?? []).includes("vegetarian")}
        onCheckedChange={(v) =>
          set({
            dietFlags: v
              ? [...(p.dietFlags ?? []).filter((f) => f !== "vegetarian"), "vegetarian"]
              : (p.dietFlags ?? []).filter((f) => f !== "vegetarian"),
          })
        }
      />

      <fieldset
        disabled={!healthEnabled}
        aria-describedby={healthEnabled ? undefined : `${id}-health-locked`}
        className="min-w-0 space-y-4 rounded-xl border border-dashed p-3"
      >
        <legend className="px-1 text-sm font-semibold">Sağlık bilgileri (isteğe bağlı)</legend>
        {!healthEnabled ? (
          <p id={`${id}-health-locked`} className="text-xs text-muted-foreground in-data-settings:text-sm">
            Bu alanları doldurmak için önce sağlık bilgileri için açık rıza kutusunu işaretleyin. Rıza olmadan bu
            alanlar kaydedilmez.
          </p>
        ) : null}
        {canBreastfeed ? (
          <>
            {babies.length > 0 ? (
              <Field label="Emziriyor mu?">
                <ChoiceChips
                  ariaLabel="Emzirme"
                  options={[{ value: "", label: "Hayır" }, ...babies.map((b) => ({ value: b.key, label: b.nickname || "Bebek" }))]}
                  value={p.breastfeedingForKey ?? ""}
                  onChange={(v) => set({ breastfeedingForKey: (v as string) || null })}
                />
              </Field>
            ) : null}
            <Field label="Hamilelik: tahmini doğum tarihi" htmlFor={`${id}-due`} hint="Ek kalori için kullanılır.">
              <TextInput
                id={`${id}-due`}
                type="date"
                value={p.pregnancyDue ?? ""}
                onChange={(e) => set({ pregnancyDue: e.target.value || null })}
              />
            </Field>
          </>
        ) : null}
        <SwitchRow
          label="Düzenli ilaç kullanıyor"
          description="Yalnızca var/yok tutulur; ilaç adı ve doz istenmez."
          checked={!!p.hasRegularMeds}
          disabled={!healthEnabled}
          onCheckedChange={(v) => set({ hasRegularMeds: v, medsPlanDiscussed: v ? p.medsPlanDiscussed : false })}
        />
        {p.hasRegularMeds ? (
          <SwitchRow
            label="Yedek planı doktorla konuşuldu"
            checked={!!p.medsPlanDiscussed}
            disabled={!healthEnabled}
            onCheckedChange={(v) => set({ medsPlanDiscussed: v })}
          />
        ) : null}
        <Field
          label="Alerji / beslenme notu"
          htmlFor={`${id}-diet-note`}
          hint={`Kısa tutun (en fazla ${DIET_NOTE_MAX} karakter), ör. “fıstık alerjisi”, “glütensiz”. İlaç adı ya da doz yazmayın.`}
        >
          <TextInput
            id={`${id}-diet-note`}
            value={p.dietNote ?? ""}
            maxLength={DIET_NOTE_MAX}
            autoComplete="off"
            onChange={(e) => set({ dietNote: e.target.value || null })}
          />
        </Field>
      </fieldset>
    </div>
  );
}

export function newPerson(key: string, today: string, overrides: Partial<PersonForm> = {}): PersonForm {
  const y = Number(today.slice(0, 4)) - 30;
  return {
    key,
    nickname: "",
    birthDate: `${y}-01-01`,
    birthPrecision: "month",
    sex: "unspecified",
    activity: "sedentary",
    usesDiapers: false,
    diaperSize: null,
    dietFlags: [],
    dietNote: null,
    hasRegularMeds: false,
    medsPlanDiscussed: false,
    complementaryFoodApproved: false,
    infantFeeding: null,
    formulaMlPerDay: null,
    breastfeedingForKey: null,
    pregnancyDue: null,
    ...overrides,
  };
}

const PET_SPECIES = [
  { value: "Kedi", label: "Kedi" },
  { value: "Köpek", label: "Köpek" },
  { value: "Kuş", label: "Kuş" },
  { value: "Diğer", label: "Diğer" },
] as const;

export function PetEditor({
  value,
  onChange,
  onRemove,
  index,
}: {
  value: PetForm;
  onChange: (next: PetForm) => void;
  onRemove?: () => void;
  index: number;
}) {
  const set = (patch: Partial<PetForm>) => onChange({ ...value, ...patch });
  const id = `pet${index}`;
  return (
    <div className="space-y-4 rounded-2xl border bg-card p-4 in-data-settings:border-0 in-data-settings:bg-transparent in-data-settings:p-0" data-testid="pet-editor">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold">{value.name || value.species || "Evcil hayvan"}</h3>
        {onRemove ? (
          <Button type="button" variant="ghost" size="icon-lg" className="in-data-settings:size-11" onClick={onRemove} aria-label="Evcil hayvanı kaldır">
            <Trash2 />
          </Button>
        ) : null}
      </div>
      <Field label="Tür">
        <ChoiceChips
          ariaLabel="Tür"
          options={PET_SPECIES}
          value={value.species}
          onChange={(v) => set({ species: v as string })}
        />
      </Field>
      <Field label="Adı (isteğe bağlı)" htmlFor={`${id}-name`}>
        <TextInput id={`${id}-name`} value={value.name ?? ""} onChange={(e) => set({ name: e.target.value })} />
      </Field>
      <div className="grid grid-cols-3 gap-2">
        <Field label="Kilo (kg)" htmlFor={`${id}-kg`}>
          <TextInput
            id={`${id}-kg`}
            inputMode="decimal"
            value={value.weightKg ?? ""}
            onChange={(e) => set({ weightKg: parseDecimal(e.target.value) })}
          />
        </Field>
        <Field label="Mama (g/gün)" htmlFor={`${id}-food`}>
          <TextInput
            id={`${id}-food`}
            inputMode="decimal"
            value={value.foodGPerDay ?? ""}
            onChange={(e) => set({ foodGPerDay: parseDecimal(e.target.value) ?? 0 })}
          />
        </Field>
        <Field label="Su (L/gün)" htmlFor={`${id}-water`}>
          <TextInput
            id={`${id}-water`}
            inputMode="decimal"
            value={value.waterLPerDay ?? ""}
            onChange={(e) => set({ waterLPerDay: parseDecimal(e.target.value) ?? 0 })}
          />
        </Field>
      </div>
    </div>
  );
}

export function parseDecimal(s: string): number | null {
  const t = s.replace(/\s/g, "").replace(",", ".");
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

export function HomeEditor({ value, onChange }: { value: HomeForm; onChange: (next: HomeForm) => void }) {
  const set = (patch: Partial<HomeForm>) => onChange({ ...value, ...patch });
  return (
    <div className="space-y-5">
      <Field label="Kat">
        <ChoiceChips ariaLabel="Kat" options={opts(floorLabel)} value={value.floor} onChange={(v) => set({ floor: v as HomeForm["floor"] })} />
      </Field>
      <SwitchRow
        label="Binada hidrofor var"
        description="Elektrik gidince su da kesilir; plan buna göre hesaplanır."
        checked={value.hasBoosterPump}
        onCheckedChange={(v) => set({ hasBoosterPump: v })}
      />
      <Field label="Isınma">
        {/* Ayarlar'da telefonda 2×2: dördüncü seçenek alt satırda tek başına kalmaz */}
        <ChoiceChips
          ariaLabel="Isınma"
          className="in-data-settings:max-sm:grid in-data-settings:max-sm:grid-cols-2 in-data-settings:max-sm:[&>button]:justify-center"
          options={opts(heatingLabel)}
          value={value.heating}
          onChange={(v) => set({ heating: v as HomeForm["heating"] })}
        />
      </Field>
      <Field label="Pişirme (ocak)">
        {/* Ayarlar'da telefonda üç eşit sütun: dar ekranda da tek satırda kalır */}
        <ChoiceChips
          ariaLabel="Pişirme"
          className="in-data-settings:max-sm:grid in-data-settings:max-sm:grid-cols-3 in-data-settings:max-sm:[&>button]:justify-center in-data-settings:max-sm:[&>button]:px-1"
          options={opts(cookingLabel)}
          value={value.cooking}
          onChange={(v) => set({ cooking: v as HomeForm["cooking"] })}
        />
      </Field>
      <Field label="Balkon">
        <ChoiceChips ariaLabel="Balkon" options={opts(balconyLabel)} value={value.balcony} onChange={(v) => set({ balcony: v as HomeForm["balcony"] })} />
      </Field>
      <SwitchRow
        label="Araç var"
        description="Araç şarj cihazı, kesintide telefon şarjı için kaynak olur."
        checked={value.hasCar}
        onCheckedChange={(v) => set({ hasCar: v })}
      />
    </div>
  );
}

/** Ev özelliklerinden türeyen kesinti notları (SPEC §5.2). */
export function derivedOutageNotes(home: HomeForm, outages: string[]): string[] {
  const notes: string[] = [];
  if (outages.includes("power") && home.hasBoosterPump && !outages.includes("water")) {
    notes.push("Hidrofor olduğu için elektrik kesintisinde su da kesik sayılır.");
  }
  if (outages.includes("power") && ["combi", "central", "electric"].includes(home.heating)) {
    notes.push(`${heatingLabel[home.heating]} elektriksiz çalışmaz: kesintide ısınma yok sayılır.`);
  }
  if (outages.includes("gas") && home.cooking === "gas") notes.push("Doğalgaz kesintisinde ocak çalışmaz.");
  if (outages.includes("power") && home.cooking !== "gas") notes.push("Elektrikli ocak kesintide çalışmaz.");
  return notes;
}

export function PlanEditor({
  value,
  onChange,
  home,
  showName,
}: {
  value: PlanForm;
  onChange: (next: PlanForm) => void;
  home?: HomeForm;
  showName?: boolean;
}) {
  const set = (patch: Partial<PlanForm>) => onChange({ ...value, ...patch });
  const days = Number(value.days) || 0;
  const isPreset = DURATION_PRESETS.some((d) => d.days === days);
  const outages = (value.outages ?? []) as string[];
  const notes = home ? derivedOutageNotes(home, outages) : [];
  const nameField = showName ? (
    <Field label="Plan adı" htmlFor="plan-name">
      <TextInput id="plan-name" value={value.name ?? ""} onChange={(e) => set({ name: e.target.value })} />
    </Field>
  ) : null;
  return (
    <div className="space-y-5">
      {value.risks ? null : nameField}
      <Field label="Süre" hint={days >= 30 ? "30 gün ve üstünde gıda “döner kiler” mantığıyla planlanır." : undefined}>
        <ChoiceChips
          ariaLabel="Süre"
          size="lg"
          options={[...DURATION_PRESETS.map((d) => ({ value: d.days, label: d.label })), { value: -1, label: "Özel" }]}
          value={isPreset ? days : -1}
          onChange={(v) => set({ days: (v as number) === -1 ? (isPreset ? 10 : days) : (v as number) })}
        />
        {!isPreset ? (
          <div className="mt-2 flex items-center gap-2">
            <TextInput
              aria-label="Gün sayısı"
              inputMode="numeric"
              className="w-28"
              value={days || ""}
              onChange={(e) => set({ days: Number(e.target.value.replace(/\D/g, "")) || 0 })}
            />
            <span className="text-sm text-muted-foreground">gün</span>
          </div>
        ) : null}
      </Field>
      <Fold when={!value.evacuation && !!value.risks}>
        {!value.evacuation ? (
          <Field label="Hangi kesintilere hazırlanıyorsunuz?">
            <ChoiceChips
              ariaLabel="Kesintiler"
              multiple
              options={opts(outageLabel)}
              value={outages as ("power" | "water" | "gas" | "comms")[]}
              onChange={(v) => set({ outages: v as PlanForm["outages"] })}
            />
            {notes.length ? (
              <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-muted-foreground">
                {notes.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            ) : null}
          </Field>
        ) : null}
        <Field label="Mevsim">
          <ChoiceChips
            ariaLabel="Mevsim"
            options={opts(seasonModeLabel)}
            value={value.seasonMode ?? "auto"}
            onChange={(v) => set({ seasonMode: v as PlanForm["seasonMode"] })}
          />
        </Field>
        {!value.evacuation ? (
          <SwitchRow
            label="Yedek pişirme için kamp ocağı"
            description="Gazlı kamp ocağı ve kartuş hesaplanır; CO dedektörü Kritik olur."
            checked={value.campStove ?? true}
            onCheckedChange={(v) => set({ campStove: v })}
          />
        ) : null}
      </Fold>
      {/* Riskli planda süre, önerinin hemen altındadır */}
      {value.risks ? nameField : null}
    </div>
  );
}

/** Risklerden gelen ayarlar: değiştirmek isteyen açar, çoğu hane görmeden geçer. */
function Fold({ when, children }: { when: boolean; children: ReactNode }) {
  if (!when) return children;
  return (
    <details className="group border-y">
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 text-sm font-medium [&::-webkit-details-marker]:hidden">
        Kesintiler, mevsim ve ocak
        <ChevronDown className="size-5 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="space-y-5 pt-2 pb-5">{children}</div>
    </details>
  );
}
