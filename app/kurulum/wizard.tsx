"use client";

import { ArrowLeft, ArrowRight, Check, Plus, Sparkles } from "lucide-react";
import { useState } from "react";
import { ChoiceChips, Field, FormError, TextInput } from "@/components/app/form";
import { LogoMark } from "@/components/app/logo";
import { useAction } from "@/components/app/use-action";
import {
  DEFAULT_HOME,
  HealthConsentBox,
  type HomeForm,
  HomeEditor,
  newPerson,
  PersonEditor,
  PetEditor,
  PlanEditor,
  personAge,
} from "@/components/app/household-editors";
import { PlaceFields } from "@/components/risk/place-fields";
import { RiskSection } from "@/components/risk/risk-section";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { autoNickname, withoutHealthForm } from "@/lib/person-fields";
import { changePlace, type PlaceValue, type PlanDraft, suggestionOf, suggestRisks } from "@/lib/risk/draft";
import type { LocationForm, PersonForm, PetForm, PlanForm } from "@/lib/schemas";
import { completeOnboarding } from "./actions";

const STEPS = ["Hane", "Kişiler", "Ev", "Konumlar", "Plan"] as const;

let keySeq = 0;
const nextKey = () => `k${Date.now().toString(36)}${(keySeq++).toString(36)}`;

export function OnboardingWizard({
  templates,
  balconyTemplates,
  today,
  firstHousehold,
}: {
  templates: LocationForm[];
  /** Balkondaki şablon konumlar: evde balkon yoksa seçimden çıkar */
  balconyTemplates: string[];
  today: string;
  firstHousehold: boolean;
}) {
  const [step, setStep] = useState(0);
  const [name, setName] = useState("Evimiz");
  const [place, setPlace] = useState<PlaceValue>({ country: "TR", city: "", district: "" });
  const [people, setPeople] = useState<PersonForm[]>(() => [newPerson(nextKey(), today, { nickname: "Yetişkin A" })]);
  const [pets, setPets] = useState<PetForm[]>([]);
  const [home, setHome] = useState<HomeForm>(DEFAULT_HOME);
  const [selectedTemplates, setSelectedTemplates] = useState<string[]>(templates.map((t) => t.name));
  const [customLocations, setCustomLocations] = useState<string[]>([]);
  const [customName, setCustomName] = useState("");
  const [plan, setPlan] = useState<PlanForm>({ days: 14, outages: ["power", "water"], seasonMode: "auto", campStove: true });
  const [createBagPlan, setCreateBagPlan] = useState(true);
  const draft: PlanDraft = { plan, place, bag: createBagPlan };
  const setDraft = (next: PlanDraft) => {
    setPlan(next.plan);
    setPlace(next.place);
    setCreateBagPlan(next.bag);
  };
  // Sağlık bilgileri (hamilelik, emzirme, düzenli ilaç, alerji/beslenme notu) yalnızca açık rızayla girilir.
  const [healthConsent, setHealthConsent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { pending, run } = useAction();

  function changeHome(next: HomeForm) {
    // Balkon yoksa balkondaki konum seçili gelmesin (ısıtılmayan konum donma testi görevi de açar); balkon eklenince geri gelir.
    if ((next.balcony === "none") !== (home.balcony === "none")) {
      setSelectedTemplates((sel) =>
        next.balcony === "none" ? sel.filter((n) => !balconyTemplates.includes(n)) : [...new Set([...sel, ...balconyTemplates])],
      );
    }
    // Çıkış çantası önerisi kata bağlı (selde yalnızca zemin kat): öneriyi izliyorsa yenilenir
    if (plan.risks && createBagPlan === suggestionOf(draft, home).bag) setCreateBagPlan(suggestionOf(draft, next).bag);
    setHome(next);
  }

  const babies = people
    .filter((p) => {
      const { months } = personAge(p, today);
      return months >= 0 && months < 36;
    })
    .map((p) => ({ key: p.key, nickname: p.nickname }));

  function validateStep(i: number): string | null {
    if (i === 0 && !name.trim()) return "Hane adı gerekli.";
    if (i === 1) {
      if (people.length === 0) return "En az bir kişi ekleyin.";
      const unnamed = people.findIndex((p) => !p.nickname.trim());
      if (unnamed >= 0) return `${unnamed + 1}. kişinin takma adını yazın.`;
    }
    if (i === 4 && (!plan.days || Number(plan.days) < 1)) return "Plan süresini seçin.";
    return null;
  }

  function go(delta: number) {
    if (delta > 0) {
      const err = validateStep(step);
      if (err) {
        setError(err);
        return;
      }
    }
    setError(null);
    // Riskler yere göre seçili gelir; plan adımına ilk girişte öneri uygulanır
    if (delta > 0 && step === STEPS.length - 2 && !plan.risks) setDraft(suggestRisks(draft, home));
    setStep((s) => Math.min(STEPS.length - 1, Math.max(0, s + delta)));
    // Azaltılmış hareket tercihinde yumuşak kaydırma yok.
    window.scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }

  function submit() {
    const err = validateStep(4) ?? validateStep(1) ?? validateStep(0);
    if (err) {
      setError(err);
      return;
    }
    setError(null);
    const locations: LocationForm[] = [
      ...templates.filter((t) => selectedTemplates.includes(t.name)),
      ...customLocations.map((n) => ({ name: n, heated: true })),
    ];
    // Başarıda sunucu /plan'a yönlendirir; hata (ağ dahil) formun altında ve bildirimde gösterilir.
    void run(
      () =>
        completeOnboarding({
          name,
          ...place,
          people: healthConsent ? people : people.map(withoutHealthForm),
          pets,
          home,
          locations,
          plan,
          createBagPlan,
          healthConsent,
        }),
      { onError: setError },
    );
  }

  return (
    <div className="space-y-6" data-testid="onboarding">
      <header className="space-y-3">
        <div className="flex items-center gap-3">
          <LogoMark animated className="h-14 w-auto" />
          <div>
            <h1 className="text-xl font-semibold">{firstHousehold ? "Kiler'e hoş geldiniz" : "Yeni hane"}</h1>
            <p className="text-sm text-muted-foreground">
              Adım {step + 1}/{STEPS.length}: {STEPS[step]}
            </p>
          </div>
        </div>
        <Progress value={((step + 1) / STEPS.length) * 100} aria-label="İlerleme" />
      </header>

      {step === 0 ? (
        <section className="space-y-5">
          <p className="text-sm text-muted-foreground">
            Birkaç soruyla hanenize göre acil durum stoğu önerisi hazırlayacağız. Tüm bilgiler sonradan Ayarlar&apos;dan değiştirilebilir.
          </p>
          <Field label="Hane adı" htmlFor="hh-name">
            <TextInput id="hh-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
          </Field>
          <PlaceFields idPrefix="hh" value={place} onChange={(next) => setDraft(changePlace(draft, next, home))} />
        </section>
      ) : null}

      {step === 1 ? (
        <section className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Hanede yaşayan herkesi ekleyin. Kullanıcı hesabı gerekmez. Sağlıkla ilgili alanlar isteğe bağlıdır.
          </p>
          <HealthConsentBox
            checked={healthConsent}
            onCheckedChange={(v) => {
              setHealthConsent(v);
              // Rıza kaldırılınca girilmiş sağlık bilgileri de silinir (henüz kaydedilmedi).
              if (!v) setPeople((arr) => arr.map(withoutHealthForm));
            }}
          />
          {people.map((p, i) => (
            <PersonEditor
              key={p.key}
              index={i}
              value={p}
              healthEnabled={healthConsent}
              today={today}
              babies={babies.filter((b) => b.key !== p.key)}
              onChange={(next) => {
                // Doğum tarihi değişince otomatik ad yaşa uyar ("Yetişkin C" → "Çocuk C"); yazılan ada dokunulmaz.
                const fixed =
                  next.birthDate !== p.birthDate ? { ...next, nickname: autoNickname(next.nickname, personAge(next, today).months) } : next;
                setPeople((arr) => arr.map((x) => (x.key === p.key ? fixed : x)));
              }}
              onRemove={people.length > 1 ? () => setPeople((arr) => arr.filter((x) => x.key !== p.key)) : undefined}
            />
          ))}
          <div className="grid grid-cols-2 gap-2">
            <Button
              type="button"
              variant="outline"
              className="h-12"
              onClick={() =>
                setPeople((arr) => [
                  ...arr,
                  newPerson(nextKey(), today, { nickname: `Yetişkin ${String.fromCharCode(65 + arr.length)}` }),
                ])
              }
            >
              <Plus /> Yetişkin / çocuk
            </Button>
            <Button
              type="button"
              variant="outline"
              className="h-12"
              onClick={() => {
                const d = new Date(`${today}T00:00:00Z`);
                d.setUTCMonth(d.getUTCMonth() - 6);
                setPeople((arr) => [
                  ...arr,
                  newPerson(nextKey(), today, {
                    nickname: "Bebek",
                    birthDate: d.toISOString().slice(0, 10),
                    birthPrecision: "day",
                    infantFeeding: "breast",
                    usesDiapers: true,
                  }),
                ]);
              }}
            >
              <Plus /> Bebek
            </Button>
          </div>

          <h2 className="pt-4 text-lg font-semibold">Evcil hayvanlar</h2>
          {pets.map((p, i) => (
            <PetEditor
              key={i}
              index={i}
              value={p}
              onChange={(next) => setPets((arr) => arr.map((x, j) => (j === i ? next : x)))}
              onRemove={() => setPets((arr) => arr.filter((_, j) => j !== i))}
            />
          ))}
          <Button
            type="button"
            variant="outline"
            className="h-12 w-full"
            onClick={() => setPets((arr) => [...arr, { species: "Kedi", name: "", foodGPerDay: 60, waterLPerDay: 0.25 }])}
          >
            <Plus /> Evcil hayvan ekle
          </Button>
        </section>
      ) : null}

      {step === 2 ? (
        <section className="space-y-4">
          <p className="text-sm text-muted-foreground">Kesintide neyin çalışıp neyin çalışmayacağını bu bilgilerden çıkarıyoruz.</p>
          <HomeEditor value={home} onChange={changeHome} />
        </section>
      ) : null}

      {step === 3 ? (
        <section className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Stoğu nerelerde saklıyorsunuz? Her konum için yazdırılabilir bir QR etiketi oluşur; tur modunda dolabı okutursunuz.
          </p>
          <ChoiceChips
            ariaLabel="Konum şablonları"
            multiple
            options={templates.map((t) => ({
              value: t.name,
              label: t.name,
              description: t.heated ? "Isıtılan" : "Isıtılmayan · donma testi önerilir",
            }))}
            value={selectedTemplates}
            onChange={(v) => setSelectedTemplates(v as string[])}
          />
          {customLocations.length ? (
            <ChoiceChips
              ariaLabel="Eklenen konumlar"
              multiple
              options={customLocations.map((n) => ({ value: n, label: n }))}
              value={customLocations}
              onChange={(v) => setCustomLocations(v as string[])}
            />
          ) : null}
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const n = customName.trim();
              if (n && !customLocations.includes(n) && !templates.some((t) => t.name === n)) {
                setCustomLocations((arr) => [...arr, n]);
              }
              setCustomName("");
            }}
          >
            <TextInput
              aria-label="Yeni konum adı"
              placeholder="Örn. Kiler, Banyo dolabı"
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              maxLength={60}
            />
            <Button type="submit" variant="outline" className="h-12 shrink-0">
              <Plus /> Ekle
            </Button>
          </form>
          <p className="text-xs text-muted-foreground">Sıcaklık, güneş, nem ve çocuk kilidi bilgilerini Ayarlar → Konumlar&apos;dan düzenleyebilirsiniz.</p>
        </section>
      ) : null}

      {step === 4 ? (
        <section className="space-y-5">
          <p className="text-sm text-muted-foreground">Neye hazırlanıyorsunuz? Öneriler hazır; sizi ilgilendirmeyeni çıkarın, eksik olanı ekleyin.</p>
          <RiskSection idPrefix="kurulum" draft={draft} onChange={setDraft} home={home} />
          <PlanEditor value={plan} onChange={setPlan} home={home} />
        </section>
      ) : null}

      <FormError message={error} />

      <div className="flex gap-2">
        {step > 0 ? (
          <Button type="button" variant="outline" className="h-12 flex-1" onClick={() => go(-1)} disabled={pending}>
            <ArrowLeft /> Geri
          </Button>
        ) : null}
        {step < STEPS.length - 1 ? (
          <Button type="button" className="h-12 flex-[2]" onClick={() => go(1)}>
            Devam <ArrowRight />
          </Button>
        ) : (
          <Button type="button" className="h-12 flex-[2]" onClick={submit} disabled={pending} data-testid="onboarding-submit">
            {pending ? (
              "Öneriler hesaplanıyor…"
            ) : (
              <>
                <Sparkles /> İlk önerileri göster
              </>
            )}
          </Button>
        )}
      </div>
      {step === STEPS.length - 1 ? (
        <p className="flex items-start gap-2 text-xs text-muted-foreground">
          <Check className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          Mevcut Google Sheets / Excel tablonuz varsa, bir sonraki ekrandan içe aktarabilirsiniz.
        </p>
      ) : null}
    </div>
  );
}
