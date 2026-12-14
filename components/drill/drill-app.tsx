"use client";

/**
 * Aile tatbikatı (SPEC §5.14): giriş → adım adım süre tutan prova → özet ve kayıt. Süre telefonda tutulur; ekran
 * kararmasın diye tatbikat boyunca Wake Lock istenir (desteklenmiyorsa sessizce geçilir). Kayıt yalnızca sonda,
 * tek istekle yapılır: tatbikat sırasında bağlantı gerekmez.
 */
import { AlertTriangle, CheckCircle2, Clock, SkipForward } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { saveDrillAction } from "@/app/(app)/tatbikat/actions";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { Field, TextArea, TextInput } from "@/components/app/form";
import { PageHeader } from "@/components/app/page-header";
import { useAction } from "@/components/app/use-action";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { formatDateTr } from "@/lib/dates";
import { clock, type DrillStep, type DrillStepId, formatDuration, missingFacts } from "@/lib/drill/steps";

type DrillStepTime = { id: DrillStepId; sec: number; skipped?: boolean };

export interface DrillHistoryItem {
  id: string;
  doneOn: string;
  durationSec: number;
  participants: number | null;
  note: string | null;
}

type Phase =
  | { kind: "intro" }
  | { kind: "run"; index: number; startedAt: number; stepStartedAt: number; times: DrillStepTime[] }
  | { kind: "done"; durationSec: number; times: DrillStepTime[] };

const sec = (ms: number) => Math.max(0, Math.round(ms / 1000));

/** Çalışırken yarım saniyede bir yenilenen saat. */
function useNow(active: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [active]);
  return now;
}

/** Tatbikat boyunca ekranın kararmasını engeller. */
function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let cancelled = false;
    navigator.wakeLock
      .request("screen")
      .then((l) => {
        if (cancelled) void l.release();
        else lock = l;
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      void lock?.release().catch(() => {});
    };
  }, [active]);
}

export function DrillApp({
  steps,
  history,
  nextDueOn,
  writable,
}: {
  steps: DrillStep[];
  history: DrillHistoryItem[];
  nextDueOn: string | null;
  writable: boolean;
}) {
  const [phase, setPhase] = useState<Phase>({ kind: "intro" });
  const [confirmCancel, setConfirmCancel] = useState(false);
  const running = phase.kind === "run";
  const now = useNow(running);
  useWakeLock(running);
  const top = useRef<HTMLDivElement>(null);
  const missing = missingFacts(steps);

  // Her adımda başa kaydır: telefonda uzun metnin ortasında kalınmasın.
  const index = phase.kind === "run" ? phase.index : -1;
  useEffect(() => {
    if (index >= 0) top.current?.scrollIntoView({ block: "start" });
  }, [index]);

  const start = () => {
    const t = Date.now();
    setPhase({ kind: "run", index: 0, startedAt: t, stepStartedAt: t, times: [] });
  };

  const advance = (skipped: boolean) => {
    if (phase.kind !== "run") return;
    const t = Date.now();
    const step = steps[phase.index];
    const times = [...phase.times, { id: step.id, sec: sec(t - phase.stepStartedAt), ...(skipped ? { skipped: true } : {}) }];
    if (phase.index + 1 < steps.length) setPhase({ ...phase, index: phase.index + 1, stepStartedAt: t, times });
    else setPhase({ kind: "done", durationSec: Math.max(1, sec(t - phase.startedAt)), times });
  };

  return (
    <div ref={top} className="scroll-mt-4 space-y-4">
      {phase.kind === "intro" ? (
        <Intro steps={steps} history={history} nextDueOn={nextDueOn} missing={missing.length} onStart={start} />
      ) : phase.kind === "run" ? (
        <Run
          steps={steps}
          index={phase.index}
          elapsed={sec(now - phase.startedAt)}
          stepElapsed={Math.max(0, (now - phase.stepStartedAt) / 1000)}
          onDone={() => advance(false)}
          onSkip={() => advance(true)}
          onCancel={() => setConfirmCancel(true)}
        />
      ) : (
        <Done
          steps={steps}
          durationSec={phase.durationSec}
          times={phase.times}
          writable={writable}
          onFinished={() => setPhase({ kind: "intro" })}
        />
      )}
      <ConfirmDialog
        open={confirmCancel}
        onOpenChange={setConfirmCancel}
        title="Tatbikat yarıda bırakılsın mı?"
        description="Süre kaydedilmez."
        confirmLabel="Bırak"
        destructive
        onConfirm={() => {
          setConfirmCancel(false);
          setPhase({ kind: "intro" });
        }}
      />
    </div>
  );
}

function Intro({
  steps,
  history,
  nextDueOn,
  missing,
  onStart,
}: {
  steps: DrillStep[];
  history: DrillHistoryItem[];
  nextDueOn: string | null;
  missing: number;
  onStart: () => void;
}) {
  return (
    <>
      <PageHeader title="Aile tatbikatı" description="Deprem senaryosu: adım adım, süre tutarak." />
      <section className="space-y-3 rounded-2xl border bg-card p-4" aria-labelledby="drill-how">
        <h2 id="drill-how" className="font-semibold">
          Nasıl yapılır?
        </h2>
        <p className="text-sm">
          Evdeki herkesi toplayın. Adımları sırayla yüksek sesle okuyun ve yapın; her adım bitince “Tamam”a dokunun. Yaklaşık 5–10 dakika sürer.
          Yılda iki kez tekrarlamak, gerçek bir sarsıntıda ne yapacağınızı düşünmeden yapmanızı sağlar.
        </p>
        <ol className="list-inside list-decimal space-y-1 text-sm">
          {steps.map((s) => (
            <li key={s.id}>{s.title}</li>
          ))}
        </ol>
        {missing ? (
          <p className="flex items-start gap-2 rounded-xl border border-warning/50 bg-warning/10 p-3 text-sm">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
            <span>
              Aile kartında {missing} bilgi eksik; adımlarda “eksik” olarak görünür.{" "}
              <Link href="/aile-karti" className="font-medium text-primary underline-offset-4 hover:underline">
                Aile kartı
              </Link>
            </span>
          </p>
        ) : null}
        <Button className="h-14 w-full text-base" onClick={onStart} data-testid="drill-start">
          Tatbikatı başlat
        </Button>
        {nextDueOn ? <p className="text-sm text-muted-foreground">Bir sonraki hatırlatma: {formatDateTr(nextDueOn)}</p> : null}
      </section>

      <section className="space-y-2 rounded-2xl border bg-card p-4" aria-labelledby="drill-history">
        <h2 id="drill-history" className="font-semibold">
          Geçmiş tatbikatlar
        </h2>
        {history.length === 0 ? (
          <p className="text-sm text-muted-foreground">Henüz tatbikat yapılmadı.</p>
        ) : (
          <ul className="divide-y" data-testid="drill-history">
            {history.map((h) => (
              <li key={h.id} className="py-2 text-sm">
                <div className="flex justify-between gap-2">
                  <span className="font-medium">{formatDateTr(h.doneOn)}</span>
                  <span className="tabular-nums text-muted-foreground">
                    {formatDuration(h.durationSec)}
                    {h.participants ? ` · ${h.participants} kişi` : ""}
                  </span>
                </div>
                {h.note ? <p className="mt-0.5 whitespace-pre-line text-muted-foreground">{h.note}</p> : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

function Run({
  steps,
  index,
  elapsed,
  stepElapsed,
  onDone,
  onSkip,
  onCancel,
}: {
  steps: DrillStep[];
  index: number;
  elapsed: number;
  stepElapsed: number;
  onDone: () => void;
  onSkip: () => void;
  onCancel: () => void;
}) {
  const step = steps[index];
  const last = index === steps.length - 1;
  const remaining = step.countdownSec ? Math.ceil(step.countdownSec - stepElapsed) : null;
  return (
    <section className="space-y-4" aria-labelledby="drill-step" data-testid="drill-run">
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm font-medium text-muted-foreground">
          Adım {index + 1}/{steps.length}
        </span>
        <span className="flex items-center gap-1.5 text-2xl font-semibold tabular-nums" aria-label={`Geçen süre ${formatDuration(elapsed)}`}>
          <Clock className="size-5 text-muted-foreground" aria-hidden />
          {clock(elapsed)}
        </span>
      </div>
      <Progress value={(index / steps.length) * 100} aria-label="İlerleme" />
      <div className="space-y-3 rounded-2xl border bg-card p-5">
        <h2 id="drill-step" className="text-2xl font-semibold tracking-tight">
          {step.title}
        </h2>
        {remaining !== null ? (
          <p className="text-center text-5xl font-semibold tabular-nums" aria-live="polite" data-testid="drill-countdown">
            {remaining > 0 ? remaining : <span className="text-2xl">Sarsıntı bitti</span>}
          </p>
        ) : null}
        <p className="text-base leading-relaxed">{step.text}</p>
        {step.facts.length ? (
          <dl className="space-y-2 rounded-xl bg-muted/60 p-3 text-sm">
            {step.facts.map((f) => (
              <div key={f.label}>
                <dt className="font-medium">{f.label}</dt>
                <dd className={f.value ? "text-base" : "flex items-start gap-1.5 text-muted-foreground"}>
                  {f.value ?? (
                    <>
                      <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
                      <span>Eksik. {f.missing}</span>
                    </>
                  )}
                </dd>
              </div>
            ))}
          </dl>
        ) : null}
      </div>
      <Button className="h-14 w-full text-lg" onClick={onDone} data-testid="drill-next">
        {last ? "Tamam, bitir" : "Tamam"}
      </Button>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="outline" className="h-12" onClick={onSkip}>
          <SkipForward aria-hidden /> Atla
        </Button>
        <Button variant="ghost" className="h-12" onClick={onCancel}>
          Yarıda bırak
        </Button>
      </div>
    </section>
  );
}

function Done({
  steps,
  durationSec,
  times,
  writable,
  onFinished,
}: {
  steps: DrillStep[];
  durationSec: number;
  times: DrillStepTime[];
  writable: boolean;
  onFinished: () => void;
}) {
  const { pending, run } = useAction();
  const [participants, setParticipants] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const missing = missingFacts(steps);
  const title = new Map(steps.map((s) => [s.id, s.title]));

  const save = () => {
    const n = participants.trim() ? Number(participants) : null;
    if (n !== null && (!Number.isInteger(n) || n < 1 || n > 50)) {
      setError("Katılan kişi sayısı 1 ile 50 arasında olmalı.");
      return;
    }
    setError(null);
    void run(() => saveDrillAction({ durationSec, steps: times, participants: n, note: note.trim() || null }), {
      success: (d) => `Tatbikat kaydedildi. Bir sonraki hatırlatma: ${formatDateTr(d.nextDueOn)}.`,
      onSuccess: onFinished,
    });
  };

  return (
    <section className="space-y-4" aria-labelledby="drill-done" data-testid="drill-done">
      <div className="space-y-1 rounded-2xl border border-success/40 bg-success/10 p-4">
        <h2 id="drill-done" className="flex items-center gap-2 text-xl font-semibold">
          <CheckCircle2 className="size-6 text-success" aria-hidden /> Tatbikat bitti
        </h2>
        <p className="text-sm">
          Toplam süre: <strong className="tabular-nums">{formatDuration(durationSec)}</strong>
        </p>
      </div>
      <ol className="divide-y rounded-2xl border bg-card px-4 text-sm">
        {times.map((t) => (
          <li key={t.id} className="flex justify-between gap-2 py-2">
            <span>{title.get(t.id) ?? t.id}</span>
            <span className="tabular-nums text-muted-foreground">{t.skipped ? "Atlandı" : formatDuration(t.sec)}</span>
          </li>
        ))}
      </ol>
      {missing.length ? (
        <div className="space-y-1 rounded-2xl border border-warning/50 bg-warning/10 p-4 text-sm">
          <p className="font-medium">Aile kartında eksik bilgiler</p>
          <ul className="list-inside list-disc">
            {missing.map((f) => (
              <li key={f.label}>{f.label}</li>
            ))}
          </ul>
          <Link href="/aile-karti" className="inline-flex min-h-11 items-center font-medium text-primary">
            Aile kartını tamamla →
          </Link>
        </div>
      ) : null}
      {writable ? (
        <div className="space-y-4 rounded-2xl border bg-card p-4">
          <Field label="Kaç kişi katıldı? (isteğe bağlı)" htmlFor="drill-participants" error={error}>
            <TextInput
              id="drill-participants"
              type="number"
              inputMode="numeric"
              min={1}
              max={50}
              value={participants}
              onChange={(e) => setParticipants(e.target.value)}
            />
          </Field>
          <Field label="Not (isteğe bağlı)" htmlFor="drill-note" hint="Ne zorladı, bir dahakine neyi değiştireceksiniz?">
            <TextArea id="drill-note" rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
          <Button className="h-12 w-full" disabled={pending} aria-busy={pending} onClick={save} data-testid="drill-save">
            Kaydet
          </Button>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">İzleyiciler tatbikatı kaydedemez; hane yöneticisi ya da düzenleyici kaydedebilir.</p>
      )}
      <Button variant="ghost" className="h-12 w-full" disabled={pending} onClick={onFinished}>
        Kaydetmeden çık
      </Button>
    </section>
  );
}
