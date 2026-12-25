"use client";

import { type ReactNode, useState } from "react";
import { saveHouseholdAction } from "@/app/(app)/ayarlar/hane/actions";
import { Field, StickyActions, TextInput } from "@/components/app/form";
import { HomeEditor, type HomeForm } from "@/components/app/household-editors";
import { Button } from "@/components/ui/button";
import { PlaceFields } from "@/components/risk/place-fields";
import { type MonthDayValue, SeasonDateField } from "./season-date-field";
import { useAction } from "@/components/app/use-action";
import { cn } from "@/lib/utils";
import { SectionTitle, settingsCard, settingsColumns } from "./settings-header";

export interface HouseholdFormValue {
  householdId: string;
  name: string;
  country: string;
  city: string;
  district: string;
  home: HomeForm;
  winterStart: MonthDayValue;
  summerStart: MonthDayValue;
}

const WINTER_DEFAULT = { month: 10, day: 15 };
const SUMMER_DEFAULT = { month: 5, day: 15 };
const key = (v: MonthDayValue) => v.month * 100 + v.day;

/** `children`: sağ sütunun altındaki, kendi kendine kaydeden bölüm (kamp ocağı valf tipi). */
export function HouseholdForm({ initial, writable, children }: { initial: HouseholdFormValue; writable: boolean; children?: ReactNode }) {
  const [form, setForm] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const { pending, run } = useAction();
  const set = (patch: Partial<HouseholdFormValue>) => setForm((f) => ({ ...f, ...patch }));

  const nameError = form.name.trim() ? null : "Hane adı gerekli.";
  const seasonError =
    key(form.summerStart) < key(form.winterStart)
      ? null
      : "Yaz hazırlığı, aynı yıl içinde kış hazırlığından önce olmalı (ör. 15 Mayıs ve 15 Ekim).";
  const dirty = JSON.stringify(form) !== JSON.stringify(saved);

  function submit() {
    if (nameError || seasonError) return;
    const snapshot = form;
    run(() => saveHouseholdAction(snapshot), {
      success: "Hane bilgileri kaydedildi.",
      onSuccess: () => setSaved(snapshot),
    });
  }

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className={settingsColumns}>
        <fieldset disabled={!writable || pending} className="min-w-0">
          <section aria-labelledby="hh-general">
            <SectionTitle id="hh-general">Genel</SectionTitle>
            <div className={cn(settingsCard, "space-y-4")}>
              <Field label="Hane adı" htmlFor="hh-name" error={nameError}>
                <TextInput
                  id="hh-name"
                  value={form.name}
                  maxLength={60}
                  autoComplete="off"
                  aria-invalid={!!nameError}
                  onChange={(e) => set({ name: e.target.value })}
                />
              </Field>
              <PlaceFields idPrefix="hh" value={{ country: form.country, city: form.city, district: form.district }} onChange={(place) => set(place)} />
            </div>
          </section>

          <section aria-labelledby="hh-home">
            <SectionTitle id="hh-home">Ev özellikleri</SectionTitle>
            <div className={cn(settingsCard, "space-y-4")}>
              <p className="text-sm text-muted-foreground">Su, ısınma, pişirme ve şarj önerileri bunlara göre değişir.</p>
              <HomeEditor value={form.home} onChange={(home) => set({ home })} />
            </div>
          </section>

        </fieldset>

        <div>
          <fieldset disabled={!writable || pending} className="min-w-0">
            <section aria-labelledby="hh-season">
              <SectionTitle id="hh-season">Mevsim hazırlığı</SectionTitle>
              <div className={cn(settingsCard, "space-y-4")}>
                <p className="text-sm text-muted-foreground">
                  Hatırlatmalar bu tarihlerde açılır; konum uyarıları da kış ya da yaz profiline buna göre geçer. Varsayılanlar Ankara içindir.
                </p>
                <SeasonDateField
                  idPrefix="hh-winter"
                  label="Kış hazırlığı"
                  hint="Donma testi, CO dedektörü, battaniye."
                  value={form.winterStart}
                  defaultValue={WINTER_DEFAULT}
                  onChange={(winterStart) => set({ winterStart })}
                />
                <SeasonDateField
                  idPrefix="hh-summer"
                  label="Yaz hazırlığı"
                  hint="Isıya hassas ürünler, sıcak hava su payı."
                  value={form.summerStart}
                  defaultValue={SUMMER_DEFAULT}
                  onChange={(summerStart) => set({ summerStart })}
                  error={seasonError}
                />
              </div>
            </section>
          </fieldset>
          {children}
        </div>
      </div>

      {writable ? (
        <StickyActions>
          <Button
            type="button"
            variant="outline"
            className="h-12"
            disabled={pending || !dirty}
            onClick={() => setForm(saved)}
          >
            Vazgeç
          </Button>
          <Button type="submit" className="h-12 flex-1" disabled={pending || !dirty || !!nameError || !!seasonError}>
            {pending ? "Kaydediliyor…" : "Kaydet"}
          </Button>
        </StickyActions>
      ) : null}
    </form>
  );
}
