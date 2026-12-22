"use client";

import { type ReactNode, useState } from "react";
import { saveNotifyAction } from "@/app/(app)/ayarlar/bildirimler/actions";
import { Field, NativeSelect, StickyActions, SwitchRow } from "@/components/app/form";
import { Button } from "@/components/ui/button";
import { WEEKDAYS_TR } from "@/lib/dates";
import type { NotifySettings } from "@/lib/notify";
import { cn } from "@/lib/utils";
import { SectionTitle, settingsCard, settingsColumns, settingsNote } from "./settings-header";
import { useAction } from "@/components/app/use-action";

const hh = (h: number) => `${String(h).padStart(2, "0")}:00`;
const HOUR_OPTIONS = Array.from({ length: 24 }, (_, h) => ({ value: String(h), label: hh(h) }));
// Pazartesi'den başlayarak (0 = Pazar)
const DAY_OPTIONS = [1, 2, 3, 4, 5, 6, 0].map((d) => ({ value: String(d), label: WEEKDAYS_TR[d] }));

function quietSummary(s: NotifySettings) {
  if (s.quietStart === s.quietEnd) return "Sessiz saat yok: anlık e-postalar hemen gönderilir.";
  return `${hh(s.quietStart)}–${hh(s.quietEnd)} arasında oluşan anlık uyarılar ${hh(s.quietEnd)}'de gönderilir.`;
}

/** `children`: bu cihazın anlık bildirim ayarı (hemen kaydedilir). */
export function NotifyForm({
  householdId,
  householdName,
  email,
  initial,
  children,
}: {
  householdId: string;
  householdName: string;
  email: string;
  initial: NotifySettings;
  children?: ReactNode;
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
      <p className={settingsNote}>
        Bu ayarlar yalnızca sizin içindir ve yalnızca <span className="font-medium text-foreground">{householdName}</span>{" "}
        hanesi için geçerlidir. E-postalar <span className="font-medium text-foreground">{email}</span> adresine gider.
        Hanedeki diğer üyeler kendi tercihlerini seçer.
      </p>

      <div className={settingsColumns}>
        <fieldset disabled={pending} className="min-w-0">
          <legend className="sr-only">E-posta ayarları</legend>
          <section aria-labelledby="notify-email">
            <SectionTitle id="notify-email">E-posta</SectionTitle>
            <div className={settingsCard}>
              <SwitchRow
          label="Tüm e-postaları durdur"
          description="Anlık uyarılar ve haftalık özet gönderilmez. Uygulamadaki uyarılar görünmeye devam eder."
          checked={form.unsubscribed}
          onCheckedChange={(unsubscribed) => set({ unsubscribed })}
        />
            </div>
          </section>
          <div className={cn(off && "opacity-50")} aria-disabled={off || undefined}>
            <section aria-labelledby="notify-instant">
              <SectionTitle id="notify-instant">Anlık e-posta</SectionTitle>
              <div className={cn(settingsCard, "space-y-4")}>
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
                <p className="text-sm text-muted-foreground">{quietSummary(form)} Başlangıç ve bitiş aynıysa sessiz saat yoktur.</p>
              </div>
            </section>
            <section aria-labelledby="notify-digest">
              <SectionTitle id="notify-digest">Haftalık özet</SectionTitle>
              <div className={cn(settingsCard, "space-y-4")}>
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
                <p className="text-sm text-muted-foreground">
                  Anlık e-postayı kapatırsanız önemli uyarılar da yalnızca özette gelir. Saatler hanenin saat dilimine
                  göredir.
                </p>
              </div>
            </section>
          </div>
        </fieldset>

        <div>
          <fieldset disabled={pending} className="min-w-0">
            <legend className="sr-only">Anlık bildirim ayarları</legend>
            <section aria-labelledby="notify-push">
              <SectionTitle id="notify-push">Anlık bildirim</SectionTitle>
              <div className={cn(settingsCard, "space-y-4")}>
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
              </div>
            </section>
          </fieldset>
          {children}
        </div>
      </div>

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
