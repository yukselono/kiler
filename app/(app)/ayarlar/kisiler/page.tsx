import type { Metadata } from "next";
import { Suspense } from "react";
import { PeopleManager } from "@/components/settings/people-manager";
import { ReadonlyNotice, SettingsHeader, SettingsSkeleton } from "@/components/settings/settings-header";
import { canWrite, requireMember } from "@/lib/dal";
import { todayInTz } from "@/lib/dates";
import { db } from "@/lib/db/client";
import type { PersonForm, PetForm } from "@/lib/schemas";
import { listPeople, listPets } from "@/lib/services/settings";

export const metadata: Metadata = { title: "Kişiler ve evcil hayvanlar" };

export default function PeopleSettingsPage() {
  return (
    <>
      <SettingsHeader
        title="Kişiler ve evcil hayvanlar"
        description="Su, gıda, hijyen ve bebek bakımı önerileri hanedeki kişilere göre hesaplanır."
      />
      <Suspense fallback={<SettingsSkeleton />}>
        <People />
      </Suspense>
    </>
  );
}

async function People() {
  const ctx = await requireMember("/ayarlar/kisiler");
  const [people, pets] = await Promise.all([listPeople(db, ctx.householdId), listPets(db, ctx.householdId)]);
  const writable = canWrite(ctx.role);

  const personForms: PersonForm[] = people.map((p) => ({
    key: p.id,
    id: p.id,
    nickname: p.nickname,
    birthDate: p.birthDate,
    birthPrecision: p.birthPrecision,
    sex: p.sex,
    activity: p.activity,
    pregnancyDue: p.pregnancyDue,
    breastfeedingForKey: p.breastfeedingForPersonId,
    infantFeeding: p.infantFeeding,
    formulaMlPerDay: p.formulaMlPerDay,
    usesDiapers: p.usesDiapers,
    diaperSize: p.diaperSize,
    dietFlags: p.dietFlags,
    hasRegularMeds: p.hasRegularMeds,
    medsPlanDiscussed: p.medsPlanDiscussed,
    complementaryFoodApproved: p.complementaryFoodApproved,
  }));
  const petForms: PetForm[] = pets.map((p) => ({
    id: p.id,
    name: p.name,
    species: p.species,
    weightKg: p.weightKg,
    foodGPerDay: p.foodGPerDay,
    waterLPerDay: p.waterLPerDay,
  }));

  return (
    <>
      {writable ? null : <ReadonlyNotice />}
      <PeopleManager
        key={ctx.householdId}
        householdId={ctx.householdId}
        people={personForms}
        pets={petForms}
        today={todayInTz(ctx.household.timezone)}
        writable={writable}
      />
    </>
  );
}
