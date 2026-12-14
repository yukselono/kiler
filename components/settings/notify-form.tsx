"use client";

import { useState } from "react";
import { saveNotifyAction } from "@/app/(app)/ayarlar/bildirimler/actions";
import { Field, NativeSelect, StickyActions, SwitchRow } from "@/components/app/form";
import { Button } from "@/components/ui/button";
import { WEEKDAYS_TR } from "@/lib/dates";
import type { NotifySettings } from "@/lib/notify";
import { cn } from "@/lib/utils";
import { SectionTitle } from "./settings-header";
import { useAction } from "@/components/app/use-action";

const hh = (h: number) => `${String(h).padStart(2, "0")}:00`;
const HOUR_OPTIONS = Array.from({ length: 24 }, (_, h) => ({ value: String(h), label: hh(h) }));
// Pazartesi'den başlayarak (0 = Pazar)
const DAY_OPTIONS = [1, 2, 3, 4, 5, 6, 0].map((d) => ({ value: String(d), label: WEEKDAYS_TR[d] }));

function quietSummary(s: NotifySettings) {
  if (s.quietStart === s.quietEnd) return "Sessiz saat yok: anlık e-postalar hemen gönderilir.";
  return `${hh(s.quietStart)}–${hh(s.quietEnd)} arasında oluşan anlık uyarılar ${hh(s.quietEnd)}'de gönderilir.`;
}

export function NotifyForm({
  householdId,
  householdName,
  email,
  initial,
}: {
  householdId: string;
  householdName: string;
  email: string;
  initial: NotifySettings;
}) {
  const [form, setForm] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const { pending, run } = useAction();
  const set = (patch: Partial<NotifySettings>) => setForm((f) => ({ ...f, ...patch }));
  const dirty = JSON.stringify(form) !== JSON.stringify(saved);
  const off = form.unsubscribed;

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const snapshot = form;
        run(() => saveNotifyAction(householdId, snapshot), {
          success: "Bildirim ayarlarınız kaydedildi.",
          onSuccess: () => setSaved(snapshot),
        });
      }}
    >
      <p className="mb-4 rounded-xl border bg-muted/40 p-3 text-sm text-muted-foreground">
        Bu ayarlar yalnızca sizin içindir ve yalnızca <span className="font-medium text-foreground">{householdName}</span>{" "}
        hanesi için geçerlidir. E-postalar <span className="font-medium text-foreground">{email}</span> adresine gider.
        Hanedeki diğer üyeler kendi tercihlerini seçer.
      </p>

      <fieldset disabled={pending} className="min-w-0 space-y-3">
        <legend className="sr-only">Bildirim ayarları</legend>
        <SwitchRow
          label="Tüm e-postaları durdur"
          description="Anlık uyarılar ve haftalık özet gönderilmez. Uygulamadaki uyarılar görünmeye devam eder."
          checked={form.unsubscribed}
          onCheckedChange={(unsubscribed) => set({ unsubscribed })}
        />

        <div className={cn("space-y-3", off && "opacity-50")} aria-disabled={off || undefined}>
          <SectionTitle>Anlık e-posta</SectionTitle>
          <SwitchRow
            label="Anlık uyarılar"
            description="Kritik eksik, tarihi çok yaklaşan ürün, donma riski gibi önemli durumlarda hemen e-posta."
            checked={form.instant}
            disabled={off}
            onCheckedChange={(instant) => set({ instant })}
          />
          <div className="grid grid-cols-2 gap-2">
            <Field label="Sessiz saat başlangıcı" htmlFor="quiet-start">
              <NativeSelect
                id="quiet-start"
                options={HOUR_OPTIONS}
                value={String(form.quietStart)}
                disabled={off || !form.instant}
                onChange={(e) => set({ quietStart: Number(e.target.value) })}
              />
            </Field>
            <Field label="Sessiz saat bitişi" htmlFor="quiet-end">
              <NativeSelect
                id="quiet-end"
                options={HOUR_OPTIONS}
                value={String(form.quietEnd)}
                disabled={off || !form.instant}
                onChange={(e) => set({ quietEnd: Number(e.target.value) })}
              />
            </Field>
          </div>
          <p className="text-xs text-muted-foreground">{quietSummary(form)} Başlangıç ve bitiş aynıysa sessiz saat yoktur.</p>

          <SectionTitle>Haftalık özet</SectionTitle>
          <SwitchRow
            label="Haftalık özet"
            description="Tarihi yaklaşanlar, eksikler, bakım görevleri ve hazırlık skoru tek e-postada."
            checked={form.digest}
            disabled={off}
            onCheckedChange={(digest) => set({ digest })}
          />
          <div className="grid grid-cols-2 gap-2">
            <Field label="Gün" htmlFor="digest-day">
              <NativeSelect
                id="digest-day"
                options={DAY_OPTIONS}
                value={String(form.digestDay)}
                disabled={off || !form.digest}
                onChange={(e) => set({ digestDay: Number(e.target.value) })}
              />
            </Field>
            <Field label="Saat" htmlFor="digest-hour">
              <NativeSelect
                id="digest-hour"
                options={HOUR_OPTIONS}
                value={String(form.digestHour)}
                disabled={off || !form.digest}
                onChange={(e) => set({ digestHour: Number(e.target.value) })}
              />
            </Field>
          </div>
          <p className="text-xs text-muted-foreground">
            Anlık e-postayı kapatırsanız önemli uyarılar da yalnızca özette gelir. Saatler hanenin saat dilimine
            göredir.
          </p>
        </div>

        <SectionTitle>Anlık bildirim</SectionTitle>
        <SwitchRow
          label="Kritik uyarıları anlık bildirimle de gönder"
          description="Bu hanenin anlık uyarıları, bildirim açtığınız cihazlara da gelir (e-posta ayarlarından bağımsız; sessiz saatler geçerli). Cihazı aşağıdan ekleyin."
          checked={form.push}
          onCheckedChange={(push) => set({ push })}
        />
        <SwitchRow
          label="Yakında deprem olursa bildir"
          description="Hanenin iline yakın, hissedilecek büyüklükte bir deprem olunca (AFAD verisi) anlık bildirim ve deprem sonrası kontrol listesi. Sessiz saatlerde de gelir."
          checked={form.quake}
          onCheckedChange={(quake) => set({ quake })}
        />
      </fieldset>

      <StickyActions>
        <Button type="button" variant="outline" className="h-12" disabled={!dirty || pending} onClick={() => setForm(saved)}>
          Vazgeç
        </Button>
        <Button type="submit" className="h-12 flex-1" disabled={!dirty || pending}>
          {pending ? "Kaydediliyor…" : "Kaydet"}
        </Button>
      </StickyActions>
    </form>
  );
}
