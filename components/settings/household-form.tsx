"use client";

import { useState } from "react";
import { saveHouseholdAction } from "@/app/(app)/ayarlar/hane/actions";
import { Field, StickyActions, TextInput } from "@/components/app/form";
import { HomeEditor, type HomeForm } from "@/components/app/household-editors";
import { Button } from "@/components/ui/button";
import { type MonthDayValue, SeasonDateField } from "./season-date-field";
import { useAction } from "@/components/app/use-action";

export interface HouseholdFormValue {
  householdId: string;
  name: string;
  city: string;
  home: HomeForm;
  winterStart: MonthDayValue;
  summerStart: MonthDayValue;
}

const WINTER_DEFAULT = { month: 10, day: 15 };
const SUMMER_DEFAULT = { month: 5, day: 15 };
const key = (v: MonthDayValue) => v.month * 100 + v.day;

export function HouseholdForm({ initial, writable }: { initial: HouseholdFormValue; writable: boolean }) {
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
    run(() => saveHouseholdAction({ ...snapshot, city: snapshot.city.trim() || null }), {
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
      <fieldset disabled={!writable || pending} className="min-w-0 space-y-8">
        <section className="space-y-4" aria-labelledby="hh-general">
          <h2 id="hh-general" className="text-lg font-semibold">
            Genel
          </h2>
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
          <Field label="İl / ilçe (isteğe bağlı)" htmlFor="hh-city" hint="Yalnızca il ve ilçe yeterli; açık adres gerekmez.">
            <TextInput
              id="hh-city"
              value={form.city}
              maxLength={60}
              autoComplete="address-level2"
              placeholder="Ankara / Çankaya"
              onChange={(e) => set({ city: e.target.value })}
            />
          </Field>
        </section>

        <section className="space-y-4" aria-labelledby="hh-home">
          <div>
            <h2 id="hh-home" className="text-lg font-semibold">
              Ev özellikleri
            </h2>
            <p className="text-sm text-muted-foreground">Su, ısınma, pişirme ve şarj önerileri bunlara göre değişir.</p>
          </div>
          <HomeEditor value={form.home} onChange={(home) => set({ home })} />
        </section>

        <section className="space-y-4" aria-labelledby="hh-season">
          <div>
            <h2 id="hh-season" className="text-lg font-semibold">
              Mevsim hazırlığı
            </h2>
            <p className="text-sm text-muted-foreground">
              Kış ve yaz hazırlığı hatırlatmaları bu tarihlerde açılır; konum uyarıları da buna göre kış ya da yaz
              profilini kullanır. Varsayılanlar Ankara içindir.
            </p>
          </div>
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
        </section>
      </fieldset>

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
