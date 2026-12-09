"use client";

import { PawPrint, User } from "lucide-react";
import { useState } from "react";
import {
  removePersonAction,
  removePetAction,
  savePersonAction,
  savePetAction,
} from "@/app/(app)/ayarlar/kisiler/actions";
import { describeAge, newPerson, PersonEditor, PetEditor, personAge } from "@/components/app/household-editors";
import { Button } from "@/components/ui/button";
import { formatNumber } from "@/lib/i18n/tr";
import type { PersonForm, PetForm } from "@/lib/schemas";
import { ConfirmDialog } from "./confirm-dialog";
import { AddButton, EditorActions, EntityCard, SummaryRow } from "./entity-ui";
import { SectionTitle } from "./settings-header";
import { useAction } from "./use-action";

type PetDraft = { key: string; value: PetForm };

let draftSeq = 0;
const draftKey = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${++draftSeq}`;

function personBadges(p: PersonForm, today: string) {
  const { months } = personAge(p, today);
  return [
    p.pregnancyDue ? "Hamile" : null,
    p.breastfeedingForKey ? "Emziriyor" : null,
    p.usesDiapers && months < 48 ? "Bez" : null,
    p.hasRegularMeds ? "Düzenli ilaç" : null,
    (p.dietFlags?.length ?? 0) > 0 ? "Beslenme notu" : null,
  ];
}

export function PeopleManager({
  householdId,
  people,
  pets,
  today,
  writable,
}: {
  householdId: string;
  people: PersonForm[];
  pets: PetForm[];
  today: string;
  writable: boolean;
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
    <div className="space-y-2">
      <section aria-labelledby="people-title">
        <SectionTitle id="people-title">Kişiler ({people.length})</SectionTitle>
        <p className="mb-3 text-sm text-muted-foreground">
          Gerçek ad gerekmez. Yaşlar her gün yeniden hesaplanır; bebeklerde doğum gününü de girin.
        </p>
        <ul className="space-y-3">
          {people.map((p, i) => (
            <PersonItem
              key={p.key}
              householdId={householdId}
              person={p}
              index={i}
              today={today}
              babies={babies}
              writable={writable}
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
        <p className="mb-3 text-sm text-muted-foreground">Günlük mama ve su miktarını ambalajdan ya da veterinerinizden öğrenin.</p>
        {pets.length === 0 && petDrafts.length === 0 ? (
          <p className="mb-3 rounded-2xl border border-dashed p-4 text-sm text-muted-foreground">Evcil hayvan eklenmemiş.</p>
        ) : null}
        <ul className="space-y-3">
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
    <li className="space-y-3">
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
          <p className="text-xs text-muted-foreground">Hanede en az bir kişi olmalı; son kişi silinemez.</p>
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
