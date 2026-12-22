"use client";

import { DoorOpen, LogOut, Monitor, Smartphone, Tablet, Trash2, UserX } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import {
  deleteAccountAction,
  deleteHouseholdAction,
  leaveHouseholdAction,
  requestAccountDeletionCodeAction,
  revokeOtherSessionsAction,
  revokeSessionAction,
} from "@/app/(app)/ayarlar/hesap/actions";
import { Field, TextInput } from "@/components/app/form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { SectionTitle, settingsCard } from "./settings-header";
import { cn } from "@/lib/utils";
import { SignOutButton } from "./sign-out-button";
import { useAction } from "@/components/app/use-action";

const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLocaleLowerCase("tr-TR");

/** Haneden ayrılma ve haneyi silme */
export function HouseholdDangerZone({
  householdId,
  householdName,
  isOwner,
  soleOwner,
  memberCount,
}: {
  householdId: string;
  householdName: string;
  isOwner: boolean;
  soleOwner: boolean;
  memberCount: number;
}) {
  const [dialog, setDialog] = useState<"leave" | "delete" | null>(null);
  const [typed, setTyped] = useState("");
  const leave = useAction();
  const remove = useAction();
  const nameOk = norm(typed) !== "" && norm(typed) === norm(householdName);

  return (
    <section aria-labelledby="danger-title">
      <SectionTitle id="danger-title">Hane: {householdName}</SectionTitle>
      <div className={cn(settingsCard, "space-y-4 border border-destructive/30")}>
        <div className="space-y-2">
          <p className="text-sm">
            <span className="font-medium">Haneden ayrıl.</span> Bu haneye erişiminiz sona erer; hane ve verisi diğer
            üyelerde kalır.
          </p>
          {soleOwner ? (
            <p className="text-sm text-muted-foreground">
              {memberCount > 1
                ? "Hanenin tek sahibi sizsiniz. Ayrılmadan önce Üyeler sayfasından başka bir üyeyi sahip yapın."
                : "Hanenin tek üyesi sizsiniz. Haneyi kullanmayacaksanız aşağıdan silebilirsiniz."}
            </p>
          ) : null}
          <Button
            type="button"
            variant="outline"
            className="h-12 w-full gap-2"
            disabled={soleOwner || leave.pending}
            onClick={() => setDialog("leave")}
          >
            <DoorOpen aria-hidden /> Haneden ayrıl
          </Button>
        </div>

        {isOwner ? (
          <div className="space-y-2 border-t pt-4">
            <p className="text-sm">
              <span className="font-medium">Haneyi sil.</span> Kişiler, konumlar, stok ve tarihler, planlar, alışveriş
              listesi, siparişler, uyarılar, üyelikler ve davetler kalıcı olarak silinir. Önce verinizi dışa aktarmak
              isteyebilirsiniz.
            </p>
            <Button
              type="button"
              variant="destructive"
              className="h-12 w-full gap-2"
              disabled={remove.pending}
              onClick={() => {
                setTyped("");
                setDialog("delete");
              }}
            >
              <Trash2 aria-hidden /> Haneyi sil
            </Button>
          </div>
        ) : null}
      </div>

      <ConfirmDialog
        open={dialog === "leave"}
        onOpenChange={(o) => setDialog(o ? "leave" : null)}
        title={`${householdName} hanesinden ayrılınsın mı?`}
        description="Yeniden katılmak için bir sahibin sizi tekrar davet etmesi gerekir."
        confirmLabel="Ayrıl"
        destructive
        pending={leave.pending}
        onConfirm={() => leave.run(() => leaveHouseholdAction(householdId))}
      />
      <ConfirmDialog
        open={dialog === "delete"}
        onOpenChange={(o) => setDialog(o ? "delete" : null)}
        title="Hane kalıcı olarak silinsin mi?"
        description={
          <>
            Bu işlem geri alınamaz{memberCount > 1 ? `; ${memberCount - 1} üyenin de erişimi sona erer` : ""}. Onaylamak
            için hane adını yazın: <span className="font-semibold text-foreground">{householdName}</span>
          </>
        }
        confirmLabel="Haneyi kalıcı olarak sil"
        destructive
        pending={remove.pending}
        confirmDisabled={!nameOk}
        onConfirm={() => {
          if (nameOk) remove.run(() => deleteHouseholdAction({ householdId, confirmName: typed }));
        }}
      >
        <Field label="Hane adı" htmlFor="delete-confirm">
          <TextInput
            id="delete-confirm"
            value={typed}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            placeholder={householdName}
            onChange={(e) => setTyped(e.target.value)}
          />
        </Field>
      </ConfirmDialog>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Oturumlar                                                           */
/* ------------------------------------------------------------------ */

export interface SessionRow {
  id: string;
  label: string;
  device: "mobile" | "tablet" | "desktop" | null;
  /** Sunucuda biçimlenmiş tarih-saat metinleri */
  createdText: string;
  lastActiveText: string;
  current: boolean;
}

const deviceIcon = { mobile: Smartphone, tablet: Tablet, desktop: Monitor } as const;

/** Etkin oturumlar: bu cihaz işaretli; başka bir oturumu ya da diğer tüm oturumları kapatma. */
export function SessionList({ sessions }: { sessions: SessionRow[] }) {
  const revoke = useAction();
  const revokeOthers = useAction();
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<{ kind: "one"; session: SessionRow } | { kind: "others" } | null>(null);
  const others = sessions.filter((s) => !s.current).length;

  return (
    <section aria-labelledby="sessions-title">
      <SectionTitle id="sessions-title">Oturumlar</SectionTitle>
      <div className={cn(settingsCard, "space-y-4")}>
        <p className="text-sm text-muted-foreground">
          Hesabınızla giriş yapılmış cihazlar. Oturumlar son kullanımdan sonra en çok 30 gün açık kalır. Tanımadığınız
          bir cihaz görürseniz kapatın.
        </p>
        <ul className="divide-y border-y" data-testid="session-list">
          {sessions.map((s) => {
            const Icon = deviceIcon[s.device ?? "desktop"];
            return (
              <li key={s.id} className="space-y-3 py-4 sm:flex sm:items-center sm:gap-3 sm:space-y-0">
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <span className="shrink-0 text-muted-foreground">
                    <Icon className="size-6" aria-hidden />
                  </span>
                  <div className="min-w-0 flex-1 text-sm">
                    <p className="flex flex-wrap items-center gap-2 font-medium">
                      {s.label}
                      {s.current ? <Badge>Bu cihaz</Badge> : null}
                    </p>
                    <p className="text-muted-foreground">Açılış: {s.createdText}</p>
                    <p className="text-muted-foreground">Son etkinlik: {s.lastActiveText}</p>
                  </div>
                </div>
                {s.current ? (
                  <SignOutButton label="Bu oturumu kapat" className="sm:w-auto" />
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    className="h-12 w-full gap-2 sm:w-auto"
                    disabled={revoke.pending || revokeOthers.pending}
                    aria-busy={revoke.pending && pendingId === s.id}
                    onClick={() => setConfirming({ kind: "one", session: s })}
                  >
                    <LogOut aria-hidden /> {revoke.pending && pendingId === s.id ? "Kapatılıyor…" : "Bu oturumu kapat"}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
        {others > 0 ? (
          <Button
            type="button"
            variant="outline"
            className="h-12 w-full"
            disabled={revoke.pending || revokeOthers.pending}
            onClick={() => setConfirming({ kind: "others" })}
          >
            {revokeOthers.pending ? "Kapatılıyor…" : `Diğer tüm oturumları kapat (${others})`}
          </Button>
        ) : null}
        <p className="text-sm text-muted-foreground">
          Kapatılan bir oturumun o cihazda tamamen sona ermesi birkaç dakika sürebilir.
        </p>
      </div>
      <ConfirmDialog
        open={confirming !== null}
        onOpenChange={(o) => !o && setConfirming(null)}
        title={confirming?.kind === "others" ? `Diğer ${others} oturum kapatılsın mı?` : "Bu oturum kapatılsın mı?"}
        description={
          confirming?.kind === "one"
            ? `${confirming.session.label} cihazında yeniden giriş yapmak gerekir.`
            : "Bu cihaz dışındaki tüm cihazlarda yeniden giriş yapmak gerekir. Tanımadığınız bir cihaz varsa bu en hızlı çözümdür."
        }
        confirmLabel={confirming?.kind === "others" ? "Hepsini kapat" : "Oturumu kapat"}
        destructive
        pending={revoke.pending || revokeOthers.pending}
        onConfirm={() => {
          if (confirming?.kind === "one") {
            const id = confirming.session.id;
            setPendingId(id);
            void revoke.run(() => revokeSessionAction(id), { success: "Oturum kapatıldı.", onSuccess: () => setConfirming(null) });
          } else if (confirming?.kind === "others") {
            void revokeOthers.run(() => revokeOtherSessionsAction(), { success: "Diğer tüm oturumlar kapatıldı.", onSuccess: () => setConfirming(null) });
          }
        }}
      />
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Hesabı silme                                                        */
/* ------------------------------------------------------------------ */

/** Hesap silindikten sonra cihazdaki çevrimdışı kopya ve kişisel önbellekler koşulsuz silinir. */
async function clearDeviceData() {
  try {
    const { clearOfflineStore, getOfflineDb } = await import("@/lib/offline/db");
    await clearOfflineStore(getOfflineDb());
  } catch {
    // IndexedDB yoksa silinecek bir şey de yoktur.
  }
  try {
    const { clearPersonalCaches } = await import("@/lib/pwa");
    await clearPersonalCaches();
  } catch {
    // Önbellek erişimi yoksa geç.
  }
}

const normEmail = (s: string) => s.trim().toLowerCase();

/**
 * Hesabı kalıcı olarak silme: 1) sonuçları gösterip e-postaya kod gönderir, 2) kod + e-posta adresiyle onaylar.
 * Tek sahibi olunan ve başka üyesi olan bir hane varsa düğme kapalıdır ve ne yapılacağı açıklanır.
 */
export function AccountDeletion({
  email,
  deleteHouseholds,
  leaveHouseholds,
  blockingMessage,
}: {
  email: string;
  /** Tek üyesi olunan, tüm verisiyle silinecek haneler */
  deleteHouseholds: string[];
  /** Yalnızca üyeliğin silineceği haneler */
  leaveHouseholds: string[];
  /** Silmeyi engelleyen durumun açıklaması (tek sahip) */
  blockingMessage: string | null;
}) {
  const router = useRouter();
  const [step, setStep] = useState<"closed" | "intro" | "code">("closed");
  const [code, setCode] = useState("");
  const [typedEmail, setTypedEmail] = useState("");
  const [finishing, setFinishing] = useState(false);
  const send = useAction();
  const remove = useAction();
  const codeOk = /^\d{6}$/.test(code);
  const emailOk = normEmail(typedEmail) !== "" && normEmail(typedEmail) === normEmail(email);
  const busy = send.pending || remove.pending || finishing;

  function sendCode(next: "code" | null) {
    send.run(() => requestAccountDeletionCodeAction(), {
      success: (d) => `Kod ${d.email} adresine gönderildi.`,
      onSuccess: () => {
        if (next) setStep(next);
      },
    });
  }

  async function finish() {
    setFinishing(true);
    await clearDeviceData();
    toast.success("Hesabınız ve kişisel verileriniz silindi.");
    router.replace("/giris");
    router.refresh();
  }

  return (
    <section aria-labelledby="delete-account-title">
      <SectionTitle id="delete-account-title">Hesabı sil</SectionTitle>
      <div className={cn(settingsCard, "space-y-4 border border-destructive/30 text-sm")}>
        <p>
          Hesabınız ve kişisel verileriniz kalıcı olarak silinir: oturumlar, bildirim ayarları, size gönderilen
          e-postaların kayıtları ve üyelikleriniz. Bu işlem geri alınamaz; önce verinizi indirmek isteyebilirsiniz.
        </p>
        {deleteHouseholds.length > 0 ? (
          <p>
            <span className="font-medium">Tüm verisiyle silinecek haneler</span> (tek üyesi sizsiniz):{" "}
            {deleteHouseholds.join(", ")}
          </p>
        ) : null}
        {leaveHouseholds.length > 0 ? (
          <p>
            <span className="font-medium">Ayrılacağınız haneler</span> (veriler diğer üyelerde kalır):{" "}
            {leaveHouseholds.join(", ")}
          </p>
        ) : null}
        {blockingMessage ? (
          <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-destructive">
            {blockingMessage}{" "}
            <Link href="/ayarlar/uyeler" className="font-medium underline underline-offset-4">
              Üyeler
            </Link>
          </p>
        ) : null}
        <Button
          type="button"
          variant="destructive"
          className="h-12 w-full gap-2"
          disabled={!!blockingMessage || busy}
          onClick={() => {
            setCode("");
            setTypedEmail("");
            setStep("intro");
          }}
        >
          <UserX aria-hidden /> Hesabımı sil
        </Button>
      </div>

      <ConfirmDialog
        open={step === "intro"}
        onOpenChange={(o) => setStep(o ? "intro" : "closed")}
        title="Hesabınız kalıcı olarak silinsin mi?"
        description={
          <>
            Onay için <span className="font-semibold text-foreground">{email}</span> adresine 6 haneli bir kod
            göndereceğiz. Kod 10 dakika geçerlidir.
          </>
        }
        confirmLabel="Kodu gönder"
        destructive
        pending={send.pending}
        onConfirm={() => sendCode("code")}
      />
      <ConfirmDialog
        open={step === "code"}
        onOpenChange={(o) => setStep(o ? "code" : "closed")}
        title="Hesabı silmeyi onaylayın"
        description="E-postanıza gelen kodu ve hesabınızın e-posta adresini yazın. Bu işlem geri alınamaz."
        confirmLabel="Hesabımı kalıcı olarak sil"
        destructive
        pending={remove.pending || finishing}
        confirmDisabled={!codeOk || !emailOk}
        onConfirm={() => {
          if (!codeOk || !emailOk) return;
          remove.run(() => deleteAccountAction({ code, confirmEmail: typedEmail }), {
            onSuccess: () => {
              void finish();
            },
          });
        }}
      >
        <div className="space-y-4">
          <Field label="Doğrulama kodu" htmlFor="delete-account-code" hint="6 haneli kod">
            <TextInput
              id="delete-account-code"
              value={code}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              pattern="[0-9]*"
              onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
            />
          </Field>
          <Field label="E-posta adresiniz" htmlFor="delete-account-email">
            <TextInput
              id="delete-account-email"
              type="email"
              value={typedEmail}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              placeholder={email}
              onChange={(e) => setTypedEmail(e.target.value)}
            />
          </Field>
          <Button type="button" variant="ghost" className="h-12 w-full" disabled={busy} onClick={() => sendCode(null)}>
            {send.pending ? "Gönderiliyor…" : "Kodu yeniden gönder"}
          </Button>
        </div>
      </ConfirmDialog>
    </section>
  );
}
