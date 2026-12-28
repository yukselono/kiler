/**
 * Panonun en üstündeki "İlk adımlar" kartı (lib/services/setup.ts). Stok henüz girilmediyse ilk adım açık durur ve
 * tur ile içe aktarma düğmelerini gösterir; biten adımlar sönük ve üstü çizili kalır.
 */
import { CheckCircle2, ChevronRight, Circle, ScanLine, Upload } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import type { SetupState } from "@/lib/services/setup";
import { DismissSetupButton } from "./setup-dismiss";

export function SetupChecklist({ state }: { state: SetupState }) {
  const total = state.steps.length;
  return (
    // İç boşluk ve köşe PanoCard ile aynı; açık temada çizgi yer kaplamaz, yazılar alttaki kartlarla aynı hizada başlar
    <section
      aria-labelledby="setup-title"
      className="space-y-3 rounded-[1.375rem] bg-primary/10 p-4 ring-1 ring-primary/40 ring-inset md:py-5 lg:p-6 dark:border dark:border-primary/40 dark:ring-0"
      data-testid="setup"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 id="setup-title" className="font-semibold">
            İlk adımlar
          </h2>
          <p className="text-sm text-muted-foreground">
            {state.doneCount}/{total} tamam
          </p>
        </div>
        <DismissSetupButton />
      </div>
      <Progress value={(state.doneCount / total) * 100} aria-label="İlk adımların ilerlemesi" />
      <ol className="space-y-2">
        {state.steps.map((s) => {
          if (s.done) {
            return (
              <li key={s.id} className="flex items-center gap-3 border-x border-transparent px-3 py-1 text-sm text-muted-foreground" data-testid={`setup-${s.id}`} data-done="true">
                <CheckCircle2 className="size-5 shrink-0 text-success" aria-hidden />
                <span className="line-through">{s.title}</span>
                <span className="sr-only"> (tamam)</span>
              </li>
            );
          }
          if (s.id === "stok") {
            return (
              <li key={s.id} className="space-y-3 rounded-xl border bg-card p-3" data-testid="stock-intro">
                <div className="flex items-start gap-3">
                  <Circle className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
                  <div className="min-w-0">
                    <span className="block font-medium">{s.title}</span>
                    <span className="block text-sm text-muted-foreground">
                      {s.text} Evde dolaşırken tur modunu kullanın ya da mevcut tablonuzu içe aktarın.
                    </span>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <Button asChild className="h-12">
                    <Link href="/tur">
                      <ScanLine /> Tura başla
                    </Link>
                  </Button>
                  <Button asChild variant="outline" className="h-12">
                    <Link href="/ayarlar/aktar">
                      <Upload /> İçe aktar
                    </Link>
                  </Button>
                </div>
              </li>
            );
          }
          return (
            <li key={s.id} data-testid={`setup-${s.id}`} data-done="false">
              <Link href={s.href} className="flex min-h-14 items-center gap-3 rounded-xl border bg-card px-3 py-2 transition-colors hover:bg-muted">
                <Circle className="size-5 shrink-0 text-primary" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{s.title}</span>
                  <span className="block text-sm text-muted-foreground">{s.text}</span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              </Link>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
