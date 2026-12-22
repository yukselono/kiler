"use client";

import { Copy, KeyRound, Share2, TicketPlus, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { createSignupCodeAction, type NewSignupCode, revokeSignupCodeAction } from "@/app/(app)/ayarlar/davet-kodlari/actions";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { ChoiceChips, Field, TextInput } from "@/components/app/form";
import { useAction } from "@/components/app/use-action";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { SectionTitle, settingsCard, settingsColumns, settingsEmpty, settingsList } from "./settings-header";

type Status = "open" | "claimed" | "used" | "expired" | "revoked";

export interface SignupCodeView {
  id: string;
  hint: string;
  note: string | null;
  status: Status;
  email: string | null;
  createdAt: string;
  expiresAt: string;
  usedAt: string | null;
}

const VALIDITY = [
  { value: 7, label: "7 gün" },
  { value: 30, label: "30 gün" },
  { value: 90, label: "90 gün" },
] as const;

const day = (iso: string) => new Date(iso).toLocaleDateString("tr-TR", { day: "numeric", month: "short", year: "numeric" });

const STATUS: Record<Status, { label: string; className: string }> = {
  open: { label: "Bekliyor", className: "bg-primary/15 text-primary" },
  claimed: { label: "Ayrıldı", className: "bg-warning/15 text-foreground" },
  used: { label: "Kullanıldı", className: "bg-muted text-foreground" },
  expired: { label: "Süresi doldu", className: "bg-muted text-muted-foreground" },
  revoked: { label: "İptal edildi", className: "bg-muted text-muted-foreground" },
};

function detail(c: SignupCodeView): string {
  switch (c.status) {
    case "open":
      return `${day(c.expiresAt)} tarihine kadar geçerli`;
    case "claimed":
      return `${c.email ?? "bir adres"} için ayrıldı · hesap açılınca kullanılmış sayılır`;
    case "used":
      return `${c.email ?? "silinmiş hesap"} · ${c.usedAt ? day(c.usedAt) : ""}`;
    case "expired":
      return `${day(c.expiresAt)} tarihinde doldu`;
    case "revoked":
      return "Artık kullanılamaz";
  }
}

async function copy(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(`${what} kopyalandı.`);
  } catch {
    toast.error("Kopyalanamadı; seçip elle kopyalayın.");
  }
}

export function SignupCodesManager({ codes, inviteOnly }: { codes: SignupCodeView[]; inviteOnly: boolean }) {
  const { pending, run } = useAction();
  const [note, setNote] = useState("");
  const [validDays, setValidDays] = useState<number>(30);
  const [created, setCreated] = useState<NewSignupCode | null>(null);
  const [revoking, setRevoking] = useState<SignupCodeView | null>(null);

  const create = () =>
    void run(() => createSignupCodeAction({ note, validDays }), {
      success: "Davet kodu üretildi.",
      onSuccess: (c) => {
        setCreated(c);
        setNote("");
      },
    });

  const revoke = () => {
    if (!revoking) return;
    void run(() => revokeSignupCodeAction(revoking.id), { success: "Kod iptal edildi.", onSuccess: () => setRevoking(null) });
  };

  async function share(c: NewSignupCode) {
    const text = `Kiler'e davetlisin. Giriş sayfasında e-postanı yaz, davet kodun: ${c.code}`;
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title: "Kiler daveti", text, url: c.link });
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
      }
    }
    await copy(`${text}\n${c.link}`, "Davet mesajı");
  }

  return (
    <div>
      {!inviteOnly ? (
        <p className="rounded-[1.375rem] border border-warning/50 bg-warning/10 p-4 text-sm">
          Kayıt şu an herkese açık: kodlar ancak davetle kayıt modu (SIGNUP_MODE=invite) açıkken gerekir. Ürettiğiniz kodlar o zaman da
          geçerli olur.
        </p>
      ) : null}

      <div className={settingsColumns}>
        <div>
          <section aria-labelledby="yeni-kod">
            <SectionTitle id="yeni-kod">Yeni davet kodu</SectionTitle>
            <div className={cn(settingsCard, "space-y-4")}>
              <Field label="Not (isteğe bağlı)" htmlFor="code-note" hint="Kime verdiğinizi hatırlamak için; yalnızca siz görürsünüz.">
                <TextInput id="code-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={60} placeholder="Ör. Ayşe teyze" />
              </Field>
              <div className="space-y-1.5">
                <p className="text-sm font-medium">Geçerlilik</p>
                <ChoiceChips ariaLabel="Geçerlilik" options={VALIDITY} value={validDays} onChange={(v) => setValidDays(v as number)} />
              </div>
              <Button type="button" className="h-12 w-full" disabled={pending} onClick={create}>
                <TicketPlus aria-hidden /> Kod üret
              </Button>
            </div>
          </section>

          {created ? (
            <section aria-labelledby="uretilen-kod" className={cn(settingsCard, "mt-5 space-y-3 ring-2 ring-primary/40 ring-inset")} data-testid="new-signup-code">
              <div className="flex items-start justify-between gap-2">
                <h2 id="uretilen-kod" className="font-semibold">
                  Kod hazır
                </h2>
                <button
                  type="button"
                  aria-label="Kapat"
                  onClick={() => setCreated(null)}
                  className="flex size-11 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted"
                >
                  <X className="size-4" aria-hidden />
                </button>
              </div>
              <p className="text-center font-mono text-2xl font-semibold tracking-wider select-all" data-testid="signup-code-value">
                {created.code}
              </p>
              <p className="text-sm text-muted-foreground">
                Bu kod yalnızca şimdi gösterilir; {day(created.expiresAt)} tarihine kadar geçerli, tek kişi kullanabilir. Bağlantı, kodu giriş sayfasına
                kendisi yazar.
              </p>
              <div className="grid grid-cols-2 gap-2">
                <Button type="button" variant="outline" className="h-12" onClick={() => void copy(created.code, "Kod")}>
                  <Copy aria-hidden /> Kodu kopyala
                </Button>
                <Button type="button" className="h-12" onClick={() => void share(created)}>
                  <Share2 aria-hidden /> Paylaş
                </Button>
              </div>
            </section>
          ) : null}

        </div>
        <section aria-labelledby="kodlar">
          <SectionTitle id="kodlar">Kodlar</SectionTitle>
          {codes.length === 0 ? (
            <p className={settingsEmpty}>Henüz kod üretilmedi.</p>
          ) : (
            <ul className={settingsList}>
              {codes.map((c) => (
                <li key={c.id} className="flex items-center gap-3 px-4 py-3 lg:px-6">
                  <span className="shrink-0 text-muted-foreground">
                    <KeyRound className="size-6" aria-hidden />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-medium">…{c.hint}</span>
                      <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", STATUS[c.status].className)}>{STATUS[c.status].label}</span>
                    </p>
                    {c.note ? <p className="truncate text-sm">{c.note}</p> : null}
                    <p className="truncate text-sm text-muted-foreground">{detail(c)}</p>
                  </div>
                  {c.status === "open" || c.status === "claimed" ? (
                    <Button type="button" variant="ghost" size="sm" className="min-h-11 shrink-0" disabled={pending} onClick={() => setRevoking(c)}>
                      İptal et
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          <p className="mt-2 px-1 text-sm text-muted-foreground">
            Kullanılan, iptal edilen ya da süresi dolan kodlar 30 gün sonra listeden silinir. Hane sahipleri aile üyelerini Üyeler ve davet
            sayfasından kodsuz davet edebilir.
          </p>
        </section>
      </div>

      <ConfirmDialog
        open={!!revoking}
        onOpenChange={(o) => !o && setRevoking(null)}
        title="Kod iptal edilsin mi?"
        description={revoking ? `…${revoking.hint} koduyla artık hesap açılamaz.` : ""}
        confirmLabel="İptal et"
        destructive
        pending={pending}
        onConfirm={revoke}
      />
    </div>
  );
}
