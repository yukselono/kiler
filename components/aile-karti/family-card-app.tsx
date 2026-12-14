"use client";

/**
 * Aile acil durum kartı: görüntüleme (herkes), düzenleme (düzenleyici ve sahip), deprem hazırlığı listesi,
 * PDF. Kart cihazda saklanır; bağlantı yokken son görülen kopya gösterilir (düzenleme bağlantı ister).
 */
import { CheckCircle2, ChevronRight, Circle, FileDown, IdCard, MapPinned, Pencil, Phone, Plus, Printer, Trash, WifiOff } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useState } from "react";
import { saveFamilyCardAction, setQuakeCheckAction } from "@/app/(app)/aile-karti/actions";
import { useOnline } from "@/components/app/offline-banner";
import { Field, StickyActions, TextArea, TextInput } from "@/components/app/form";
import { useCachedFamilyCard } from "@/components/kesinti/emergency-store";
import { useAction } from "@/components/app/use-action";
import { Button } from "@/components/ui/button";
import {
  CONTACTS_MAX,
  DEFAULT_IMPORTANT_NUMBERS,
  displayNumbers,
  type FamilyCardData,
  type FamilyContact,
  type ImportantNumber,
  isFamilyCardEmpty,
  NUMBERS_MAX,
  type QuakeContext,
  quakeChecklist,
  telHref,
} from "@/lib/family-card/types";
import { useOfflineStore } from "@/lib/offline/hooks";

type Role = "owner" | "editor" | "viewer";

export function FamilyCardApp({
  householdId,
  householdName,
  userId,
  role,
  card: serverCard,
  quake,
  fetchedAt,
}: {
  householdId: string;
  householdName: string;
  userId: string;
  role: Role;
  card: FamilyCardData;
  quake: QuakeContext;
  fetchedAt: string;
}) {
  const store = useOfflineStore(householdId, userId);
  const card = useCachedFamilyCard(store.status === "ready", householdId, householdName, serverCard, fetchedAt);
  const online = useOnline();
  const canEdit = role !== "viewer";
  const [editing, setEditing] = useState(false);

  if (editing && canEdit) return <FamilyCardForm householdId={householdId} initial={card} onDone={() => setEditing(false)} />;

  const empty = isFamilyCardEmpty(card);
  return (
    <div className="space-y-5 pb-8">
      <header className="space-y-1">
        <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
          <IdCard className="size-6" aria-hidden />
          Aile acil durum kartı
        </h1>
        <p className="text-sm text-muted-foreground">
          {householdName}
          {card.updatedAt ? ` · son güncelleme ${new Date(card.updatedAt).toLocaleDateString("tr-TR", { dateStyle: "medium" })}` : ""}
        </p>
        {!online ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <WifiOff className="size-4" aria-hidden /> Çevrimdışı: cihazdaki son kopya gösteriliyor.
          </p>
        ) : null}
      </header>

      <div className="no-print grid grid-cols-2 gap-2">
        {canEdit ? (
          <Button className="h-12" disabled={!online} onClick={() => setEditing(true)}>
            <Pencil aria-hidden /> {empty ? "Kartı doldur" : "Düzenle"}
          </Button>
        ) : null}
        <Button asChild variant="outline" className="h-12">
          <a href="/api/yazdir?tur=aile-karti">
            <FileDown aria-hidden /> PDF
          </a>
        </Button>
        {!canEdit ? (
          <Button variant="outline" className="h-12" onClick={() => window.print()}>
            <Printer aria-hidden /> Yazdır
          </Button>
        ) : null}
      </div>
      {canEdit && !online ? <p className="no-print text-xs text-muted-foreground">Düzenlemek için bağlantı gerekli.</p> : null}
      {!canEdit ? <p className="no-print text-xs text-muted-foreground">İzleyici rolündesiniz; kartı düzenleyiciler değiştirebilir.</p> : null}

      {empty ? (
        <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
          Kart henüz boş. Toplanma alanını (e-Devlet → AFAD Acil Durum Toplanma Alanı Sorgulama), bölge dışındaki bir yakının telefonunu ve vana/sigorta
          yerlerini yazın; kesinti modunda ve çıktıda görünür.
        </p>
      ) : null}

      <Section title="Buluşma" icon={<MapPinned className="size-5" aria-hidden />}>
        <Row label="Toplanma alanı" value={card.assemblyArea} />
        <Row label="Aile buluşma noktası" value={card.meetingPoint} />
      </Section>

      <Section title="İletişim" icon={<Phone className="size-5" aria-hidden />}>
        <PhoneRow label="Bölge dışındaki kişi" name={card.outOfAreaName} phone={card.outOfAreaPhone} />
        {card.contacts.map((c, i) => (
          <PhoneRow key={`${c.name}-${i}`} label={c.relation || "Kişi"} name={c.name} phone={c.phone} />
        ))}
        {!card.outOfAreaName && card.contacts.length === 0 ? <p className="text-sm text-muted-foreground">Kişi eklenmemiş.</p> : null}
      </Section>

      <Section title="Vana ve sigorta yerleri">
        <Row label="Doğalgaz vanası" value={card.gasValve} />
        <Row label="Su vanası" value={card.waterValve} />
        <Row label="Sigorta kutusu" value={card.fuseBox} />
      </Section>

      <Section title="Önemli numaralar">
        <ul className="divide-y">
          {displayNumbers(card).map((n, i) => {
            const href = telHref(n.number);
            return (
              <li key={`${n.number}-${i}`} className="flex min-h-12 items-center justify-between gap-2 py-1 text-sm">
                <span className="min-w-0">{n.label}</span>
                {href ? (
                  <a href={href} className="inline-flex min-h-11 shrink-0 items-center rounded-lg border px-3 py-2 font-semibold tabular-nums">
                    {n.number}
                  </a>
                ) : (
                  <span className="font-semibold">{n.number}</span>
                )}
              </li>
            );
          })}
        </ul>
      </Section>

      {card.notes ? (
        <Section title="Notlar">
          <p className="whitespace-pre-line text-sm">{card.notes}</p>
        </Section>
      ) : null}

      <QuakeSection householdId={householdId} card={card} quake={quake} canEdit={canEdit && online} />
    </div>
  );
}

function Section({ title, icon, children }: { title: string; icon?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-2 rounded-2xl border bg-card p-4">
      <h2 className="flex items-center gap-2 font-semibold">
        {icon}
        {title}
      </h2>
      {children}
    </section>
  );
}

function Row({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="text-sm">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={value ? "whitespace-pre-line font-medium" : "text-muted-foreground"}>{value || "Yazılmamış"}</div>
    </div>
  );
}

function PhoneRow({ label, name, phone }: { label: string; name: string | null; phone: string | null }) {
  if (!name && !phone) return null;
  const href = phone ? telHref(phone) : null;
  return (
    <div className="flex min-h-12 items-center justify-between gap-2 text-sm">
      <div className="min-w-0">
        <div className="text-xs text-muted-foreground">{label}</div>
        <div className="truncate font-medium">{name || "—"}</div>
      </div>
      {phone ? (
        href ? (
          <a href={href} className="inline-flex min-h-11 shrink-0 items-center rounded-lg border px-3 py-2 font-semibold tabular-nums">
            {phone}
          </a>
        ) : (
          <span className="shrink-0 font-semibold tabular-nums">{phone}</span>
        )
      ) : null}
    </div>
  );
}

function QuakeSection({ householdId, card, quake, canEdit }: { householdId: string; card: FamilyCardData; quake: QuakeContext; canEdit: boolean }) {
  const { pending, run } = useAction();
  const items = quakeChecklist(card, quake);
  const done = items.filter((i) => i.done).length;
  return (
    <section className="space-y-2 rounded-2xl border bg-card p-4" aria-labelledby="deprem-hazirlik">
      <h2 id="deprem-hazirlik" className="font-semibold">
        Deprem hazırlığı <span className="text-sm font-normal text-muted-foreground">({done}/3)</span>
      </h2>
      <ul className="space-y-3">
        {items.map((i) => {
          const manualDone = !!card.checks[i.id];
          return (
            <li key={i.id} className="space-y-1">
              <div className="flex items-start gap-2">
                {i.done ? <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-success" aria-hidden /> : <Circle className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden />}
                <div className="min-w-0 text-sm">
                  <div className="font-medium">
                    {i.title}
                    <span className="sr-only">{i.done ? " (tamam)" : " (yapılmadı)"}</span>
                  </div>
                  <p className="text-muted-foreground">{i.detail}</p>
                  {i.todo.length ? (
                    <ul className="mt-1 list-inside list-disc text-destructive">
                      {i.todo.map((t) => (
                        <li key={t}>{t}</li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              </div>
              {canEdit && !i.auto ? (
                <Button
                  variant="outline"
                  className="no-print ml-7 h-12"
                  disabled={pending}
                  onClick={() => run(() => setQuakeCheckAction(householdId, i.id, !manualDone), { success: null })}
                >
                  {manualDone ? "İşareti kaldır" : "Yaptık"}
                </Button>
              ) : null}
            </li>
          );
        })}
      </ul>
      <Link
        href="/tatbikat"
        className="no-print flex min-h-12 items-center justify-between gap-2 rounded-xl border px-3 text-sm font-medium hover:bg-muted"
        data-testid="drill-link"
      >
        <span>Aile tatbikatı: adım adım, süre tutarak prova edin</span>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      </Link>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Düzenleme formu                                                     */
/* ------------------------------------------------------------------ */

type FormState = {
  assemblyArea: string;
  meetingPoint: string;
  outOfAreaName: string;
  outOfAreaPhone: string;
  contacts: FamilyContact[];
  gasValve: string;
  waterValve: string;
  fuseBox: string;
  customNumbers: boolean;
  importantNumbers: ImportantNumber[];
  notes: string;
};

function toForm(c: FamilyCardData): FormState {
  return {
    assemblyArea: c.assemblyArea ?? "",
    meetingPoint: c.meetingPoint ?? "",
    outOfAreaName: c.outOfAreaName ?? "",
    outOfAreaPhone: c.outOfAreaPhone ?? "",
    contacts: c.contacts,
    gasValve: c.gasValve ?? "",
    waterValve: c.waterValve ?? "",
    fuseBox: c.fuseBox ?? "",
    customNumbers: c.importantNumbers.length > 0,
    importantNumbers: c.importantNumbers.length ? c.importantNumbers : [...DEFAULT_IMPORTANT_NUMBERS],
    notes: c.notes ?? "",
  };
}

function FamilyCardForm({ householdId, initial, onDone }: { householdId: string; initial: FamilyCardData; onDone: () => void }) {
  const [f, setF] = useState<FormState>(() => toForm(initial));
  const { pending, run } = useAction();
  const set = (patch: Partial<FormState>) => setF((s) => ({ ...s, ...patch }));
  const setContact = (i: number, patch: Partial<FamilyContact>) => set({ contacts: f.contacts.map((c, j) => (j === i ? { ...c, ...patch } : c)) });
  const setNumber = (i: number, patch: Partial<ImportantNumber>) =>
    set({ importantNumbers: f.importantNumbers.map((n, j) => (j === i ? { ...n, ...patch } : n)) });

  return (
    <form
      noValidate
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () =>
            saveFamilyCardAction(householdId, {
              assemblyArea: f.assemblyArea,
              meetingPoint: f.meetingPoint,
              outOfAreaName: f.outOfAreaName,
              outOfAreaPhone: f.outOfAreaPhone,
              contacts: f.contacts.filter((c) => c.name.trim() || c.phone.trim()),
              gasValve: f.gasValve,
              waterValve: f.waterValve,
              fuseBox: f.fuseBox,
              importantNumbers: f.customNumbers ? f.importantNumbers.filter((n) => n.label.trim() || n.number.trim()) : [],
              notes: f.notes,
            }),
          { success: "Aile kartı kaydedildi.", onSuccess: onDone },
        );
      }}
    >
      <h1 className="text-2xl font-semibold tracking-tight">Aile kartını düzenle</h1>
      <fieldset disabled={pending} className="min-w-0 space-y-4">
        <legend className="sr-only">Aile acil durum kartı</legend>
        <Field label="Toplanma alanı" htmlFor="fc-assembly" hint="e-Devlet → AFAD Acil Durum Toplanma Alanı Sorgulama">
          <TextInput id="fc-assembly" value={f.assemblyArea} maxLength={300} onChange={(e) => set({ assemblyArea: e.target.value })} />
        </Field>
        <Field label="Aile buluşma noktası" htmlFor="fc-meeting" hint="Evde değilken ayrı düşerseniz buluşacağınız yer">
          <TextInput id="fc-meeting" value={f.meetingPoint} maxLength={300} onChange={(e) => set({ meetingPoint: e.target.value })} />
        </Field>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Bölge dışındaki kişi" htmlFor="fc-out-name" hint="Başka şehirde, herkesin haber vereceği kişi">
            <TextInput id="fc-out-name" value={f.outOfAreaName} maxLength={100} autoComplete="off" onChange={(e) => set({ outOfAreaName: e.target.value })} />
          </Field>
          <Field label="Telefonu" htmlFor="fc-out-phone">
            <TextInput id="fc-out-phone" type="tel" inputMode="tel" value={f.outOfAreaPhone} maxLength={30} autoComplete="off" onChange={(e) => set({ outOfAreaPhone: e.target.value })} />
          </Field>
        </div>

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Diğer kişiler</legend>
          {f.contacts.map((c, i) => (
            <div key={i} className="space-y-2 rounded-xl border p-3">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <Field label="Ad" htmlFor={`fc-c-name-${i}`}>
                  <TextInput id={`fc-c-name-${i}`} value={c.name} maxLength={100} autoComplete="off" onChange={(e) => setContact(i, { name: e.target.value })} />
                </Field>
                <Field label="Telefon" htmlFor={`fc-c-phone-${i}`}>
                  <TextInput id={`fc-c-phone-${i}`} type="tel" inputMode="tel" value={c.phone} maxLength={30} autoComplete="off" onChange={(e) => setContact(i, { phone: e.target.value })} />
                </Field>
                <Field label="Yakınlık" htmlFor={`fc-c-rel-${i}`}>
                  <TextInput id={`fc-c-rel-${i}`} value={c.relation ?? ""} maxLength={60} placeholder="komşu, aile hekimi…" onChange={(e) => setContact(i, { relation: e.target.value })} />
                </Field>
              </div>
              <Button type="button" variant="ghost" className="h-12" onClick={() => set({ contacts: f.contacts.filter((_, j) => j !== i) })}>
                <Trash aria-hidden /> Kişiyi kaldır
              </Button>
            </div>
          ))}
          {f.contacts.length < CONTACTS_MAX ? (
            <Button type="button" variant="outline" className="h-12" onClick={() => set({ contacts: [...f.contacts, { name: "", phone: "", relation: "" }] })}>
              <Plus aria-hidden /> Kişi ekle
            </Button>
          ) : null}
        </fieldset>

        <Field label="Doğalgaz vanasının yeri" htmlFor="fc-gas" hint="Ör. mutfakta ocağın arkası; bina girişinde sarı vana">
          <TextInput id="fc-gas" value={f.gasValve} maxLength={200} onChange={(e) => set({ gasValve: e.target.value })} />
        </Field>
        <Field label="Su vanasının yeri" htmlFor="fc-water">
          <TextInput id="fc-water" value={f.waterValve} maxLength={200} onChange={(e) => set({ waterValve: e.target.value })} />
        </Field>
        <Field label="Sigorta kutusunun yeri" htmlFor="fc-fuse">
          <TextInput id="fc-fuse" value={f.fuseBox} maxLength={200} onChange={(e) => set({ fuseBox: e.target.value })} />
        </Field>

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Önemli numaralar</legend>
          <label className="flex min-h-12 items-center gap-3 text-sm">
            <input type="checkbox" className="size-5" checked={f.customNumbers} onChange={(e) => set({ customNumbers: e.target.checked })} />
            Listeyi kendim düzenleyeceğim (kapalıyken 112, 187, 186, 185 gösterilir)
          </label>
          {f.customNumbers
            ? f.importantNumbers.map((n, i) => (
                <div key={i} className="grid grid-cols-[1fr_8rem_auto] items-end gap-2">
                  <Field label="Ad" htmlFor={`fc-n-label-${i}`}>
                    <TextInput id={`fc-n-label-${i}`} value={n.label} maxLength={100} onChange={(e) => setNumber(i, { label: e.target.value })} />
                  </Field>
                  <Field label="Numara" htmlFor={`fc-n-number-${i}`}>
                    <TextInput id={`fc-n-number-${i}`} type="tel" inputMode="tel" value={n.number} maxLength={30} onChange={(e) => setNumber(i, { number: e.target.value })} />
                  </Field>
                  <Button
                    type="button"
                    variant="ghost"
                    className="size-12"
                    aria-label={`${n.label || "Numara"} satırını kaldır`}
                    onClick={() => set({ importantNumbers: f.importantNumbers.filter((_, j) => j !== i) })}
                  >
                    <Trash aria-hidden />
                  </Button>
                </div>
              ))
            : null}
          {f.customNumbers && f.importantNumbers.length < NUMBERS_MAX ? (
            <Button type="button" variant="outline" className="h-12" onClick={() => set({ importantNumbers: [...f.importantNumbers, { label: "", number: "" }] })}>
              <Plus aria-hidden /> Numara ekle
            </Button>
          ) : null}
        </fieldset>

        <Field label="Notlar" htmlFor="fc-notes" hint="İlaçlar, alerjiler, evcil hayvan, yedek anahtar…">
          <TextArea id="fc-notes" value={f.notes} maxLength={2000} onChange={(e) => set({ notes: e.target.value })} />
        </Field>
      </fieldset>
      <StickyActions>
        <Button type="button" variant="outline" className="h-12 flex-1" disabled={pending} onClick={onDone}>
          Vazgeç
        </Button>
        <Button type="submit" className="h-12 flex-1" disabled={pending}>
          Kaydet
        </Button>
      </StickyActions>
    </form>
  );
}
