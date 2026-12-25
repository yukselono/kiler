"use client";

/** Planın riskleri: konuma göre öneri, düzey seçimi, önerilen süre ve çıkış çantası (SPEC §5.23). */
import { ChevronDown, Sparkles } from "lucide-react";
import { useId } from "react";
import { NativeSelect, SwitchRow } from "@/components/app/form";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import type { HouseholdInput } from "@/lib/engine/types";
import { countryOf } from "@/lib/risk/countries";
import { changePlace, chooseRisks, type PlanDraft, suggestionOf, suggestRisks, toPlace } from "@/lib/risk/draft";
import { atLeast, type PlaceRisk, placeRisk, provinceName, riskNames, riskSourceLabel } from "@/lib/risk/plan";
import { RISK_KEYS, type RiskChoice, type RiskKey, riskLevelLabel, RISKS } from "@/lib/risk/risks";
import { cn } from "@/lib/utils";
import { PlaceFields } from "./place-fields";

type Home = Pick<HouseholdInput, "floor">;

const capital = (s: string) => s.charAt(0).toLocaleUpperCase("tr") + s.slice(1);

function RiskRow({ risk, at, choice, onChange }: { risk: RiskKey; at: PlaceRisk; choice?: RiskChoice; onChange: (next: RiskChoice | null) => void }) {
  const id = useId();
  const { label } = RISKS[risk];
  const auto = at.level ?? "low";
  // Savaş için resmî düzey verisi yok: olasılık gibi gösterilmez. Seçilince düzey sağdaki listede yazar.
  const local = risk !== "savas" && (at.source === "district" || at.source === "province");
  const note = !local ? null : !at.level ? "Bu ilde beklenmez" : choice ? capital(riskSourceLabel[at.source]) : `${capital(riskLevelLabel[at.level])} · ${riskSourceLabel[at.source]}`;
  return (
    <li className="flex min-h-14 items-center gap-2" data-testid={`risk-${risk}`}>
      <label htmlFor={id} className="flex min-h-14 min-w-0 flex-1 cursor-pointer items-center gap-3 py-2">
        <Checkbox id={id} className="size-5" checked={!!choice} onCheckedChange={(v) => onChange(v === true ? "auto" : null)} />
        <span className="min-w-0">
          <span className={cn("block leading-snug", choice && "font-medium")}>{label}</span>
          {note ? <span className="block text-sm text-muted-foreground">{note}</span> : null}
        </span>
      </label>
      {choice ? (
        <NativeSelect
          aria-label={`${label}: düzey`}
          className="h-11 w-auto max-w-40 shrink-0 text-sm"
          value={choice}
          options={[
            { value: "auto", label: `${capital(riskLevelLabel[auto])} (öneri)` },
            ...(["low", "mid", "high"] as const).filter((l) => l !== auto || choice === l).map((l) => ({ value: l, label: capital(riskLevelLabel[l]) })),
          ]}
          onChange={(e) => onChange(e.target.value as RiskChoice)}
        />
      ) : null}
    </li>
  );
}

/**
 * `showPlace`: karşılama sihirbazında yer ilk adımda sorulduğu için burada yinelenmez. `hideBag`: karşılaştırma için
 * açılan ikinci plan hanenin çıkış çantasını değiştirmez.
 */
export function RiskSection({ idPrefix, draft, onChange, home, showPlace, hideBag }: { idPrefix: string; draft: PlanDraft; onChange: (next: PlanDraft) => void; home: Home; showPlace?: boolean; hideBag?: boolean }) {
  const place = toPlace(draft.place);
  const risks = draft.plan.risks;
  const suggestion = suggestionOf(draft, home);
  const known = provinceName(place) !== null;
  const country = countryOf(place.country);

  const at = Object.fromEntries(RISK_KEYS.map((k) => [k, placeRisk(k, place)])) as Record<RiskKey, PlaceRisk>;
  const national = RISK_KEYS.filter((k) => RISKS[k].national);
  const here = RISK_KEYS.filter(
    (k) => !RISKS[k].national && k !== "savas" && (known ? at[k].level && atLeast(at[k].level!, "mid") && (k !== "tsunami" || at[k].source === "district") : true),
  );
  const others = RISK_KEYS.filter((k) => !national.includes(k) && !here.includes(k));

  const rows = (keys: readonly RiskKey[]) => (
    <ul className="divide-y">
      {keys.map((k) => (
        <RiskRow
          key={k}
          risk={k}
          at={at[k]}
          choice={risks?.[k]}
          onChange={(next) => {
            const chosen = { ...risks };
            if (next) chosen[k] = next;
            else delete chosen[k];
            onChange(chooseRisks(draft, chosen, home));
          }}
        />
      ))}
    </ul>
  );

  return (
    <div className="space-y-5" data-testid="risk-section">
      {showPlace ? <PlaceFields idPrefix={idPrefix} value={draft.place} onChange={(p) => onChange(changePlace(draft, p, home))} /> : null}

      {!risks ? (
        <div className="space-y-3 rounded-xl border p-4">
          <p className="text-sm">Bu planda risk seçilmemiş. Seçtiğinizde süre, kesintiler ve ürünler o risklere göre önerilir.</p>
          <Button type="button" variant="outline" className="h-12" onClick={() => onChange(suggestRisks(draft, home))}>
            <Sparkles /> Riskleri seç
          </Button>
        </div>
      ) : (
        <>
          <fieldset>
            <legend className="text-sm font-medium">{known ? "Bulunduğunuz yere göre" : "Sizi ilgilendirenleri seçin"}</legend>
            {known ? null : (
              <p className="pt-1 text-sm text-muted-foreground">
                {place.country === "TR" ? "İl seçilmediği için riskler önerilemiyor; genel plan gösteriliyor." : "Bu konum için risk verisi yok, genel plan gösteriliyor."}
              </p>
            )}
            {here.length ? rows(here) : <p className="py-3 text-sm text-muted-foreground">Bu il için orta ya da yüksek düzeyde risk görünmüyor.</p>}
          </fieldset>
          <fieldset>
            <legend className="text-sm font-medium">Her yerde olabilir</legend>
            {rows(national)}
          </fieldset>
          <details className="group border-y" open={others.some((k) => risks[k]) || undefined}>
            <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 text-sm font-medium [&::-webkit-details-marker]:hidden">
              Diğer riskler ({others.length})
              <ChevronDown className="size-5 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden />
            </summary>
            {rows(others)}
          </details>

          <p className="text-sm text-muted-foreground">
            Düzeyler yaklaşıktır, olasılık tahmini ya da resmî risk haritası değildir. Deprem düzeyi sağlam zemin içindir; binanız ve zemininiz sonucu değiştirir.{" "}
            <a href="https://tdth.afad.gov.tr" target="_blank" rel="noopener noreferrer" className="font-medium text-primary underline underline-offset-4">
              Adresinize AFAD haritasından bakın
            </a>
          </p>

          {hideBag ? null : (
            <SwitchRow
              label="Çıkış çantası da hazırlansın"
              description={
                suggestion.exits.length
                  ? `${riskNames(suggestion.exits)}: evden hızlı çıkmanız gerekebilir.`
                  : suggestion.bag
                    ? "Konum riski bilinmediği için önerilir."
                    : "Seçtiğiniz risklerde evde kalınır. Yangın ve gaz kaçağı için yine de açabilirsiniz."
              }
              checked={draft.bag}
              onCheckedChange={(bag) => onChange({ ...draft, bag })}
            />
          )}

          <div className="rounded-xl bg-secondary/60 p-4" data-testid="risk-suggestion" aria-live="polite">
            <p className="font-semibold">Önerilen süre: {suggestion.days} gün</p>
            <p className="text-sm">
              {suggestion.causes.length
                ? `Belirleyen: ${riskNames(suggestion.causes)}. Riskler toplanmaz, en uzunu alınır.`
                : country.days && country.days > 3
                  ? `${country.name} resmî önerisi.`
                  : "72 saatlik temel hazırlık."}
            </p>
          </div>
        </>
      )}
    </div>
  );
}
