"use client";

import { PawPrint, TriangleAlert, User } from "lucide-react";
import { useState } from "react";
import {
  grantHealthConsentAction,
  removePersonAction,
  removePetAction,
  savePersonAction,
  savePetAction,
  withdrawHealthConsentAction,
} from "@/app/(app)/ayarlar/kisiler/actions";
import {
  describeAge,
  HealthConsentBox,
  newPerson,
  PersonEditor,
  PetEditor,
  personAge,
} from "@/components/app/household-editors";
import { Button } from "@/components/ui/button";
import { formatNumber } from "@/lib/i18n/tr";
import { formatDiaperSize } from "@/lib/person-fields";
import type { PersonForm, PetForm } from "@/lib/schemas";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { AddButton, EditorActions, EntityCard, SummaryRow } from "./entity-ui";
import { SectionTitle, settingsColumns, settingsEmpty, settingsList } from "./settings-header";
import { useAction } from "@/components/app/use-action";

type PetDraft = { key: string; value: PetForm };

let draftSeq = 0;
const draftKey = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${++draftSeq}`;

function personBadges(p: PersonForm, today: string) {
  const { months } = personAge(p, today);
  const size = formatDiaperSize(p.diaperSize);
  return [
    p.pregnancyDue ? "Hamile" : null,
    p.breastfeedingForKey ? "Emziriyor" : null,
    p.usesDiapers && months < 48 ? (size ? `Bez · ${size}` : "Bez") : null,
    p.hasRegularMeds ? "Düzenli ilaç" : null,
    (p.dietFlags ?? []).includes("vegetarian") ? "Vejetaryen" : null,
    p.dietNote ? "Alerji / beslenme notu" : null,
  ];
}

export interface HealthConsentInfo {
  /** Sunucuda hanenin saat dilimine göre biçimlenmiş tarih */
  givenAtText: string;
  givenByName: string | null;
}

/** Sağlık bilgileri rızası: verme (anında), geri alma ve rıza öncesi kayıtları silme (onaylı). */
function HealthConsentPanel({
  householdId,
  consent,
  legacyHealthData,
  writable,
}: {
  householdId: string;
  consent: HealthConsentInfo | null;
  legacyHealthData: number;
  writable: boolean;
}) {
  const [confirm, setConfirm] = useState<"withdraw" | "clear" | null>(null);
  const grant = useAction();
  const withdraw = useAction();
  const busy = grant.pending || withdraw.pending;

  return (
    <>
      <HealthConsentBox
        className="mb-4"
        checked={!!consent}
        disabled={!writable || busy}
        onCheckedChange={(v) => {
          if (v) {
            grant.run(() => grantHealthConsentAction(householdId), {
              success: "Rıza kaydedildi. Sağlık alanlarını doldurabilirsiniz.",
            });
          } else {
            setConfirm("withdraw");
          }
        }}
      >
        {consent ? (
          <p className="text-sm text-muted-foreground">
            Rıza verildi: {consent.givenAtText}
            {consent.givenByName ? ` · ${consent.givenByName}` : ""}
          </p>
        ) : null}
        {!consent && legacyHealthData > 0 ? (
          <div role="status" className="space-y-2 rounded-xl bg-muted p-3 text-sm">
            <p className="flex items-start gap-2">
              <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
              <span>
                {legacyHealthData} kişide rıza alınmadan önce girilmiş sağlık bilgisi var. Bu bilgiler öneri hesabında
                kullanılmıyor. Saklamak istiyorsanız rıza verin; istemiyorsanız silin.
              </span>
            </p>
            {writable ? (
              <Button type="button" variant="outline" className="h-12 w-full" disabled={busy} onClick={() => setConfirm("clear")}>
                Sağlık bilgilerini sil
              </Button>
            ) : null}
          </div>
        ) : null}
        {!writable ? (
          <p className="text-sm text-muted-foreground">Rızayı yalnızca düzenleyici ya da sahip verebilir veya geri alabilir.</p>
        ) : null}
      </HealthConsentBox>
      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(o) => (o ? undefined : setConfirm(null))}
        title={confirm === "withdraw" ? "Rıza geri alınsın mı?" : "Sağlık bilgileri silinsin mi?"}
        description="Hanedeki tüm kişilerin hamilelik, emzirme, düzenli ilaç ve alerji/beslenme bilgileri silinir; öneriler bu bilgiler olmadan yeniden hesaplanır. Silinen bilgiler geri getirilemez."
        confirmLabel={confirm === "withdraw" ? "Rızayı geri al ve sil" : "Sağlık bilgilerini sil"}
        destructive
        pending={withdraw.pending}
        onConfirm={() =>
          withdraw.run(() => withdrawHealthConsentAction(householdId), {
            success: confirm === "withdraw" ? "Rıza geri alındı; sağlık bilgileri silindi." : "Sağlık bilgileri silindi.",
            onSuccess: () => setConfirm(null),
          })
        }
      />
    </>
  );
}

export function PeopleManager({
  householdId,
  people,
  pets,
  today,
  writable,
  healthConsent,
  legacyHealthData = 0,
}: {
  householdId: string;
  people: PersonForm[];
  pets: PetForm[];
  today: string;
  writable: boolean;
  /** Hanenin sağlık bilgisi rızası (yoksa null: sağlık alanları kilitli) */
  healthConsent: HealthConsentInfo | null;
  /** Rıza yokken sağlık alanı dolu kişi sayısı (rıza öncesinden kalan kayıtlar) */
  legacyHealthData?: number;
}) {
  const [openKeys, setOpenKeys] = useState<Set<string>>(() => new Set());
  const [personDrafts, setPersonDrafts] = useState<PersonForm[]>([]);
  const [petDrafts, setPetDrafts] = useState<PetDraft[]>([]);

  const toggle = (key: string, open?: boolean) =>
    setOpenKeys((s) => {
      const next = new Set(s);
      if (open ?? !next.has(key)) next.add(key);
      else next.delete(key);
      return next;
    });

  // Emzirme bağlantısı yalnızca kaydedilmiş bebeklere yapılabilir (anahtar = kişi kimliği).
  const babies = people
    .filter((p) => {
      const { months } = personAge(p, today);
      return months >= 0 && months < 36;
    })
    .map((p) => ({ key: p.key, nickname: p.nickname }));

  return (
    <div className={settingsColumns}>
      <section aria-labelledby="people-title">
        <SectionTitle id="people-title">Kişiler ({people.length})</SectionTitle>
        <p className="mb-3 px-1 text-sm text-muted-foreground">
          Gerçek ad gerekmez. Yaşlar her gün yeniden hesaplanır; bebeklerde doğum gününü de girin.
        </p>
        <HealthConsentPanel
          householdId={householdId}
          consent={healthConsent}
          legacyHealthData={legacyHealthData}
          writable={writable}
        />
        <ul className={settingsList}>
          {people.map((p, i) => (
            <PersonItem
              key={p.key}
              householdId={householdId}
              person={p}
              index={i}
              today={today}
              babies={babies}
              writable={writable}
              healthEnabled={!!healthConsent}
              canDelete={people.length > 1}
              open={openKeys.has(p.key)}
              onOpenChange={(o) => toggle(p.key, o)}
            />
          ))}
          {personDrafts.map((p, i) => (
            <PersonItem
              key={p.key}
              householdId={householdId}
              person={p}
              isNew
              index={people.length + i}
              today={today}
              babies={babies}
              writable={writable}
              healthEnabled={!!healthConsent}
              canDelete={false}
              open
              onOpenChange={() => setPersonDrafts((d) => d.filter((x) => x.key !== p.key))}
            />
          ))}
        </ul>
        {writable ? (
          <div className="mt-3">
            <AddButton onClick={() => setPersonDrafts((d) => [...d, newPerson(draftKey("yeni"), today)])}>Kişi ekle</AddButton>
          </div>
        ) : null}
      </section>

      <section aria-labelledby="pets-title">
        <SectionTitle id="pets-title">Evcil hayvanlar ({pets.length})</SectionTitle>
        <p className="mb-3 px-1 text-sm text-muted-foreground">Günlük mama ve su miktarını ambalajdan ya da veterinerinizden öğrenin.</p>
        {pets.length === 0 && petDrafts.length === 0 ? (
          <p className={settingsEmpty}>Evcil hayvan eklenmemiş.</p>
        ) : null}
        <ul className={settingsList}>
          {pets.map((p, i) => (
            <PetItem
              key={p.id}
              householdId={householdId}
              pet={p}
              index={i}
              writable={writable}
              open={openKeys.has(p.id ?? "")}
              onOpenChange={(o) => toggle(p.id ?? "", o)}
            />
          ))}
          {petDrafts.map((d, i) => (
            <PetItem
              key={d.key}
              householdId={householdId}
              pet={d.value}
              isNew
              index={pets.length + i}
              writable={writable}
              open
              onOpenChange={() => setPetDrafts((arr) => arr.filter((x) => x.key !== d.key))}
            />
          ))}
        </ul>
        {writable ? (
          <div className="mt-3">
            <AddButton
              onClick={() =>
                setPetDrafts((d) => [
                  ...d,
                  { key: draftKey("evcil"), value: { name: "", species: "Kedi", weightKg: null, foodGPerDay: 0, waterLPerDay: 0 } },
                ])
              }
            >
              Evcil hayvan ekle
            </AddButton>
          </div>
        ) : null}
      </section>
    </div>
  );
}

function PersonItem({
  householdId,
  person,
  isNew = false,
  index,
  today,
  babies,
  writable,
  healthEnabled,
  canDelete,
  open,
  onOpenChange,
}: {
  householdId: string;
  person: PersonForm;
  isNew?: boolean;
  index: number;
  today: string;
  babies: { key: string; nickname: string }[];
  writable: boolean;
  healthEnabled: boolean;
  canDelete: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [draft, setDraft] = useState(person);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const save = useAction();
  const remove = useAction();
  const name = person.nickname || `Kişi ${index + 1}`;

  function openEditor() {
    setDraft(person);
    onOpenChange(true);
  }

  function submit() {
    const payload = { ...draft, nickname: draft.nickname.trim() };
    save.run(() => savePersonAction(householdId, payload), {
      success: isNew ? `${payload.nickname} eklendi.` : "Kaydedildi.",
      onSuccess: () => onOpenChange(false),
    });
  }

  if (!open) {
    return (
      <EntityCard>
        <SummaryRow
          icon={<User className="size-5" aria-hidden />}
          title={name}
          subtitle={describeAge(person, today)}
          badges={personBadges(person, today)}
          open={false}
          onToggle={openEditor}
        />
      </EntityCard>
    );
  }

  return (
    <li className="p-4 lg:p-6">
      <form
        noValidate
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!writable) return;
          submit();
        }}
      >
        <fieldset disabled={!writable || save.pending} className="min-w-0">
          <PersonEditor
            value={draft}
            onChange={setDraft}
            babies={babies.filter((b) => b.key !== draft.key)}
            today={today}
            index={index}
            healthEnabled={healthEnabled}
            onRemove={writable && !isNew && canDelete ? () => setConfirmOpen(true) : undefined}
          />
        </fieldset>
        {writable ? (
          <EditorActions
            pending={save.pending}
            onCancel={() => onOpenChange(false)}
            saveLabel={isNew ? "Kişiyi ekle" : "Kaydet"}
            canSave={!!draft.nickname.trim()}
          />
        ) : (
          <Button type="button" variant="outline" className="h-12 w-full" onClick={() => onOpenChange(false)}>
            Kapat
          </Button>
        )}
        {writable && !isNew && !canDelete ? (
          <p className="text-sm text-muted-foreground">Hanede en az bir kişi olmalı; son kişi silinemez.</p>
        ) : null}
      </form>
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={`${name} silinsin mi?`}
        description="Kişiye bağlı öneriler (su, gıda, bez, mama…) yeniden hesaplanır. Bu işlem geri alınamaz."
        confirmLabel="Kişiyi sil"
        destructive
        pending={remove.pending}
        onConfirm={() =>
          remove.run(() => removePersonAction(householdId, person.id ?? ""), {
            success: `${name} silindi.`,
            onSuccess: () => {
              setConfirmOpen(false);
              onOpenChange(false);
            },
          })
        }
      />
    </li>
  );
}

function PetItem({
  householdId,
  pet,
  isNew = false,
  index,
  writable,
  open,
  onOpenChange,
}: {
  householdId: string;
  pet: PetForm;
  isNew?: boolean;
  index: number;
  writable: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [draft, setDraft] = useState(pet);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const save = useAction();
  const remove = useAction();
  const name = pet.name || pet.species || "Evcil hayvan";

  if (!open) {
    return (
      <EntityCard>
        <SummaryRow
          icon={<PawPrint className="size-5" aria-hidden />}
          title={name}
          subtitle={[pet.name ? pet.species : null, pet.weightKg ? `${formatNumber(pet.weightKg)} kg` : null].filter(Boolean).join(" · ") || undefined}
          badges={[
            pet.foodGPerDay ? `Mama ${formatNumber(pet.foodGPerDay)} g/gün` : "Mama girilmedi",
            pet.waterLPerDay ? `Su ${formatNumber(pet.waterLPerDay)} L/gün` : null,
          ]}
          open={false}
          onToggle={() => {
            setDraft(pet);
            onOpenChange(true);
          }}
        />
      </EntityCard>
    );
  }

  return (
    <li>
      <form
        noValidate
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!writable) return;
          save.run(() => savePetAction(householdId, { ...draft, name: draft.name?.trim() ?? "" }), {
            success: isNew ? "Evcil hayvan eklendi." : "Kaydedildi.",
            onSuccess: () => onOpenChange(false),
          });
        }}
      >
        <fieldset disabled={!writable || save.pending} className="min-w-0">
          <PetEditor
            value={draft}
            onChange={setDraft}
            index={index}
            onRemove={writable && !isNew ? () => setConfirmOpen(true) : undefined}
          />
        </fieldset>
        {writable ? (
          <EditorActions
            pending={save.pending}
            onCancel={() => onOpenChange(false)}
            saveLabel={isNew ? "Evcil hayvanı ekle" : "Kaydet"}
            canSave={!!draft.species?.trim()}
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
        title={`${name} silinsin mi?`}
        description="Mama ve su önerileri yeniden hesaplanır. Bu işlem geri alınamaz."
        confirmLabel="Sil"
        destructive
        pending={remove.pending}
        onConfirm={() =>
          remove.run(() => removePetAction(householdId, pet.id ?? ""), {
            success: `${name} silindi.`,
            onSuccess: () => {
              setConfirmOpen(false);
              onOpenChange(false);
            },
          })
        }
      />
    </li>
  );
}
