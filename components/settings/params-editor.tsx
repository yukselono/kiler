"use client";

import { ChevronDown, RotateCcw } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { resetAllParamsAction, saveParamsAction } from "@/app/(app)/ayarlar/katsayilar/actions";
import { ChoiceChips, StickyActions, TextInput } from "@/components/app/form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DEFAULT_PARAMS,
  getParam,
  mergeParams,
  overriddenParamPaths,
  type Params,
  type ParamsOverride,
} from "@/lib/engine/params";
import { batteryTypeLabel, formatNumber } from "@/lib/i18n/tr";
import { cn } from "@/lib/utils";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import {
  buildParamsOverride,
  type ComplexParam,
  formatParamInput,
  formatParamValue,
  PARAM_FIELDS,
  PARAM_SECTIONS,
  type ParamField,
  type ParamGroup,
  type ParseResult,
  parseParamInput,
  validateParamsConsistency,
} from "./param-fields";
import { useAction } from "@/components/app/use-action";
import { settingsCard, settingsList } from "./settings-header";

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

interface FieldState {
  parsed: ParseResult;
  saved: unknown;
  def: unknown;
  current: unknown;
  changed: boolean;
  overridden: boolean;
}

export function ParamsEditor({
  householdId,
  overrides,
  writable,
}: {
  householdId: string;
  overrides: ParamsOverride;
  writable: boolean;
}) {
  const saved = useMemo(() => mergeParams(overrides), [overrides]);
  const savedOverridden = useMemo(() => new Set(overriddenParamPaths(overrides)), [overrides]);
  const [inputs, setInputs] = useState<Record<string, string>>(() =>
    Object.fromEntries(PARAM_FIELDS.map((f) => [f.path, formatParamInput(f, getParam(saved, f.path))])),
  );
  const [resets, setResets] = useState<Set<string>>(() => new Set());
  const [confirmReset, setConfirmReset] = useState(false);
  const save = useAction();
  const resetAll = useAction();

  const states = useMemo(() => {
    const out = new Map<string, FieldState>();
    for (const f of PARAM_FIELDS) {
      const parsed = parseParamInput(f, inputs[f.path] ?? "");
      const savedValue = getParam(saved, f.path);
      const def = getParam(DEFAULT_PARAMS, f.path);
      const current = parsed.ok ? parsed.value : savedValue;
      out.set(f.path, {
        parsed,
        saved: savedValue,
        def,
        current,
        changed: parsed.ok && !same(parsed.value, savedValue),
        overridden: !same(current, def),
      });
    }
    return out;
  }, [inputs, saved]);

  const values: Record<string, number | string | number[]> = {};
  let errorCount = 0;
  for (const [path, s] of states) {
    if (!s.parsed.ok) errorCount++;
    else if (s.changed) values[path] = s.parsed.value;
  }
  const reset = [...resets];
  const changeCount = Object.keys(values).length + reset.length;

  let consistencyError: string | null = null;
  if (errorCount === 0 && changeCount > 0) {
    try {
      consistencyError = validateParamsConsistency(mergeParams(buildParamsOverride(overrides, { values, reset })));
    } catch {
      consistencyError = "Geçersiz bir değer var.";
    }
  }

  const setInput = (path: string, raw: string) => setInputs((s) => ({ ...s, [path]: raw }));
  const discard = () => {
    setInputs(Object.fromEntries(PARAM_FIELDS.map((f) => [f.path, formatParamInput(f, getParam(saved, f.path))])));
    setResets(new Set());
  };

  const totalOverridden = savedOverridden.size;

  return (
    <div className="space-y-4">
      <div className={cn(settingsCard, "space-y-2 text-sm")}>
        <p>
          Katsayılar tüm öneri hesaplarında kullanılır. Değiştirdiğiniz değerler <Badge variant="outline">elle</Badge>{" "}
          olarak işaretlenir ve plan gerekçelerinde görünür. Emin değilseniz varsayılanları kullanın.
        </p>
        <p className="text-muted-foreground">
          {totalOverridden ? `${totalOverridden} değer elle değiştirildi.` : "Tüm değerler varsayılan."} Yalnızca
          varsayılandan farklı olanlar kaydedilir.
        </p>
      </div>

      {consistencyError ? (
        <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
          {consistencyError}
        </p>
      ) : null}

      <fieldset disabled={!writable || save.pending || resetAll.pending} className={cn(settingsList, "min-w-0")}>
        <legend className="sr-only">Katsayılar</legend>
        {PARAM_SECTIONS.map((section) => {
          const fields = section.groups.flatMap((g) => g.fields);
          const overriddenCount =
            fields.filter((f) => states.get(f.path)?.overridden).length +
            (section.complex ?? []).filter((c) => savedOverridden.has(c.path) && !resets.has(c.path)).length;
          const errors = fields.filter((f) => !states.get(f.path)?.parsed.ok).length;
          const changed =
            fields.some((f) => states.get(f.path)?.changed) || (section.complex ?? []).some((c) => resets.has(c.path));
          return (
            <details key={section.id} className="group">
              <summary className="flex min-h-16 cursor-pointer list-none items-center gap-3 px-4 py-3 hover:bg-muted/60 focus-visible:-outline-offset-2 lg:px-6 [&::-webkit-details-marker]:hidden">
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{section.title}</span>
                  <span className="block text-sm text-muted-foreground">{section.description}</span>
                  <span className="mt-1 flex flex-wrap gap-1">
                    {overriddenCount ? <Badge variant="secondary">{overriddenCount} elle</Badge> : null}
                    {changed ? <Badge variant="outline">kaydedilmedi</Badge> : null}
                    {errors ? <Badge variant="destructive">{errors} hata</Badge> : null}
                  </span>
                </span>
                <ChevronDown className="size-5 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden />
              </summary>
              <div className="space-y-8 border-t p-4 lg:p-6">
                {section.groups.map((group) => (
                  <Group key={group.id} group={group} states={states} inputs={inputs} onInput={setInput} />
                ))}
                {(section.complex ?? []).map((c) => (
                  <ComplexTable
                    key={c.path}
                    param={c}
                    saved={saved}
                    overridden={savedOverridden.has(c.path)}
                    pendingReset={resets.has(c.path)}
                    writable={writable}
                    onToggleReset={() =>
                      setResets((s) => {
                        const next = new Set(s);
                        if (next.has(c.path)) next.delete(c.path);
                        else next.add(c.path);
                        return next;
                      })
                    }
                  />
                ))}
              </div>
            </details>
          );
        })}
      </fieldset>

      {writable ? (
        <>
          <Button
            type="button"
            variant="destructive"
            className="h-12 w-full lg:w-auto"
            disabled={totalOverridden === 0 || resetAll.pending || save.pending}
            onClick={() => setConfirmReset(true)}
          >
            <RotateCcw aria-hidden /> Tümünü varsayılana döndür
          </Button>
          <StickyActions>
            <Button type="button" variant="outline" className="h-12" disabled={changeCount === 0 || save.pending} onClick={discard}>
              Vazgeç
            </Button>
            <Button
              type="button"
              className="h-12 flex-1"
              disabled={changeCount === 0 || errorCount > 0 || !!consistencyError || save.pending}
              aria-busy={save.pending}
              onClick={() =>
                save.run(() => saveParamsAction({ householdId, values, reset }), {
                  success: "Katsayılar kaydedildi; öneriler yeniden hesaplandı.",
                  onSuccess: () => setResets(new Set()),
                })
              }
            >
              {save.pending
                ? "Kaydediliyor…"
                : errorCount > 0
                  ? `${errorCount} alanda hata var`
                  : changeCount
                    ? `Kaydet (${changeCount} değişiklik)`
                    : "Kaydet"}
            </Button>
          </StickyActions>
          <ConfirmDialog
            open={confirmReset}
            onOpenChange={setConfirmReset}
            title="Tüm katsayılar varsayılana dönsün mü?"
            description={`Elle değiştirilen ${totalOverridden} değer silinir ve öneriler varsayılanlarla yeniden hesaplanır.`}
            confirmLabel="Varsayılana döndür"
            destructive
            pending={resetAll.pending}
            onConfirm={() =>
              resetAll.run(() => resetAllParamsAction(householdId), {
                success: "Tüm katsayılar varsayılana döndü.",
                onSuccess: () => setConfirmReset(false),
              })
            }
          />
        </>
      ) : null}
    </div>
  );
}

function Group({
  group,
  states,
  inputs,
  onInput,
}: {
  group: ParamGroup;
  states: Map<string, FieldState>;
  inputs: Record<string, string>;
  onInput: (path: string, raw: string) => void;
}) {
  const sum = group.sumTo100
    ? group.fields.reduce((acc, f) => acc + (typeof states.get(f.path)?.current === "number" ? (states.get(f.path)?.current as number) : 0), 0)
    : null;
  const sumOk = sum === null || Math.abs(sum - 1) <= 0.001;
  return (
    <section className="space-y-3" aria-label={group.title ?? undefined}>
      {group.title ? (
        <div>
          <h3 className="font-semibold">{group.title}</h3>
          {group.description ? <div className="text-sm text-muted-foreground">{group.description}</div> : null}
        </div>
      ) : null}
      <div className="grid gap-x-5 gap-y-5 lg:grid-cols-2">
        {group.fields.map((f) => (
          <FieldRow key={f.path} field={f} state={states.get(f.path)!} raw={inputs[f.path] ?? ""} onInput={onInput} />
        ))}
      </div>
      {sum !== null ? (
        <div
          role="status"
          className={cn(
            "rounded-lg px-3 py-2 text-sm font-medium",
            sumOk ? "bg-muted text-muted-foreground" : "bg-destructive/10 text-destructive",
          )}
        >
          Toplam: %{formatNumber(sum * 100, 1)} {sumOk ? "" : "— %100 olmalı"}
        </div>
      ) : null}
    </section>
  );
}

function FieldRow({
  field,
  state,
  raw,
  onInput,
}: {
  field: ParamField;
  state: FieldState;
  raw: string;
  onInput: (path: string, raw: string) => void;
}) {
  const id = useId();
  const error = state.parsed.ok ? null : state.parsed.error;
  const LabelTag = field.kind === "enum" ? "div" : "label";
  const unit = field.kind === "percent" ? "%" : field.unit;
  const resetButton = state.overridden ? (
    <Button
      type="button"
      variant="ghost"
      className="size-12 shrink-0"
      aria-label={`${field.label}: varsayılana dön (${formatParamValue(field, state.def)})`}
      title="Varsayılana dön"
      onClick={() => onInput(field.path, formatParamInput(field, state.def))}
    >
      <RotateCcw className="size-4" />
    </Button>
  ) : null;

  return (
    <div className={cn("min-w-0", state.overridden && "rounded-xl bg-primary/5 p-3")}>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1 space-y-2">
          <LabelTag
            htmlFor={field.kind === "enum" ? undefined : id}
            className="flex flex-wrap items-center gap-1.5 text-sm font-medium"
          >
            {field.label}
            {state.overridden ? <Badge variant="secondary">elle</Badge> : null}
            {state.changed ? <Badge variant="outline">kaydedilmedi</Badge> : null}
          </LabelTag>
          {field.kind === "enum" ? (
            <ChoiceChips
              ariaLabel={field.label}
              options={(field.options ?? []).map((o) => ({ value: o.value, label: o.label, description: o.description }))}
              value={raw}
              onChange={(v) => onInput(field.path, String(v))}
            />
          ) : (
            <div className="flex items-center gap-2">
              <TextInput
                id={id}
                inputMode={field.kind === "numberList" ? "text" : field.kind === "integer" ? "numeric" : "decimal"}
                autoComplete="off"
                value={raw}
                aria-invalid={!!error}
                aria-describedby={`${id}-help`}
                className={field.kind === "numberList" ? undefined : "max-w-40"}
                onChange={(e) => onInput(field.path, e.target.value)}
              />
              {unit ? <span className="text-sm text-muted-foreground">{unit}</span> : null}
            </div>
          )}
          <p id={`${id}-help`} className="text-sm text-muted-foreground">
            Varsayılan: {formatParamValue(field, state.def)}
            {field.hint ? ` · ${field.hint}` : ""}
          </p>
          {error ? (
            <p role="alert" className="text-sm font-medium text-destructive">
              {error}
            </p>
          ) : null}
        </div>
        {resetButton}
      </div>
    </div>
  );
}

function ComplexTable({
  param,
  saved,
  overridden,
  pendingReset,
  writable,
  onToggleReset,
}: {
  param: ComplexParam;
  saved: Params;
  overridden: boolean;
  pendingReset: boolean;
  writable: boolean;
  onToggleReset: () => void;
}) {
  const source = pendingReset ? DEFAULT_PARAMS : saved;
  return (
    <section className="space-y-2" aria-label={param.title}>
      <div className="flex flex-wrap items-center gap-1.5">
        <h3 className="font-semibold">{param.title}</h3>
        {overridden && !pendingReset ? <Badge variant="secondary">elle</Badge> : null}
        {pendingReset ? <Badge variant="outline">kaydedince varsayılana döner</Badge> : null}
      </div>
      <p className="text-sm text-muted-foreground">{param.description} Bu tablo buradan değiştirilemez.</p>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          {param.path === "food.kcalTable" ? (
            <>
              <thead className="text-left text-sm text-muted-foreground">
                <tr>
                  <th className="py-1 pr-3 font-medium">Yaş (ve üstü)</th>
                  <th className="py-1 pr-3 font-medium">Kadın</th>
                  <th className="py-1 font-medium">Erkek (kcal/gün)</th>
                </tr>
              </thead>
              <tbody>
                {source.food.kcalTable.map((b) => (
                  <tr key={b.minAge} className="border-t">
                    <td className="py-1.5 pr-3">{b.minAge}</td>
                    <td className="py-1.5 pr-3">{formatNumber(b.female)}</td>
                    <td className="py-1.5">{formatNumber(b.male)}</td>
                  </tr>
                ))}
              </tbody>
            </>
          ) : param.path === "hygiene.diaperBands" ? (
            <>
              <thead className="text-left text-sm text-muted-foreground">
                <tr>
                  <th className="py-1 pr-3 font-medium">Yaş</th>
                  <th className="py-1 font-medium">Bez / gün</th>
                </tr>
              </thead>
              <tbody>
                {source.hygiene.diaperBands.map((b, i, arr) => (
                  <tr key={i} className="border-t">
                    <td className="py-1.5 pr-3">
                      {b.maxMonths == null
                        ? `${arr[i - 1]?.maxMonths ?? 0} ay üstü`
                        : `${i === 0 ? 0 : (arr[i - 1]?.maxMonths ?? 0)}–${b.maxMonths} ay`}
                    </td>
                    <td className="py-1.5">{formatNumber(b.perDay)}</td>
                  </tr>
                ))}
              </tbody>
            </>
          ) : (
            <>
              <thead className="text-left text-sm text-muted-foreground">
                <tr>
                  <th className="py-1 pr-3 font-medium">Cihaz</th>
                  <th className="py-1 pr-3 font-medium">Pil</th>
                  <th className="py-1 font-medium">Kullanım</th>
                </tr>
              </thead>
              <tbody>
                {source.energy.defaultDevices.map((d, i) => (
                  <tr key={i} className="border-t align-top">
                    <td className="py-1.5 pr-3">
                      {d.name}
                      <span className="block text-sm text-muted-foreground">
                        {d.per === "adult" ? "yetişkin başına 1" : `${d.per} adet`}
                      </span>
                    </td>
                    <td className="py-1.5 pr-3">
                      {d.batteryCount} × {batteryTypeLabel[d.batteryType]}
                    </td>
                    <td className="py-1.5">
                      {formatNumber(d.runtimeHours)} sa çalışır, günde {formatNumber(d.dailyUseHours)} sa
                    </td>
                  </tr>
                ))}
              </tbody>
            </>
          )}
        </table>
      </div>
      {writable && (overridden || pendingReset) ? (
        <Button type="button" variant="outline" className="h-12" onClick={onToggleReset}>
          <RotateCcw aria-hidden /> {pendingReset ? "Geri al" : "Varsayılana döndür"}
        </Button>
      ) : null}
    </section>
  );
}
