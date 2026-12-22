"use client";

import { Copy, Mail, Share2, UserMinus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import {
  changeRoleAction,
  type InviteResult,
  inviteMemberAction,
  removeMemberAction,
  revokeInviteAction,
} from "@/app/(app)/ayarlar/uyeler/actions";
import { ChoiceChips, Field, NativeSelect, TextInput } from "@/components/app/form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { roleLabel } from "@/lib/i18n/tr";
import { cn } from "@/lib/utils";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { ROLE_DESCRIPTION, type RoleKey } from "./roles";
import { SectionTitle, settingsCard, settingsColumns, settingsEmpty, settingsList, settingsNote } from "./settings-header";
import { useAction } from "@/components/app/use-action";

type Role = RoleKey;

export interface MemberView {
  userId: string;
  name: string;
  email: string;
  role: Role;
  isSelf: boolean;
}

export interface InviteView {
  id: string;
  email: string;
  role: "editor" | "viewer";
  expiresLabel: string;
  invitedBy: string | null;
}

type Pending =
  | { kind: "remove"; member: MemberView }
  | { kind: "role"; member: MemberView; role: Role }
  | { kind: "revoke"; invite: InviteView }
  | null;

export function MembersManager({
  householdId,
  householdName,
  members,
  invites,
  isOwner,
}: {
  householdId: string;
  householdName: string;
  members: MemberView[];
  invites: InviteView[];
  isOwner: boolean;
}) {
  const [pending, setPending] = useState<Pending>(null);
  const act = useAction();
  const ownerCount = members.filter((m) => m.role === "owner").length;

  function requestRole(member: MemberView, role: Role) {
    if (role === member.role) return;
    // Sahiplik vermek ya da kendi yetkini düşürmek onay ister
    if (role === "owner" || member.isSelf) setPending({ kind: "role", member, role });
    else act.run(() => changeRoleAction(householdId, member.userId, role), { success: `${member.name}: ${roleLabel[role]}` });
  }

  return (
    <div className={settingsColumns}>
      <div>
        <section aria-labelledby="members-title">
          <SectionTitle id="members-title">Üyeler ({members.length})</SectionTitle>
          <ul className={settingsList} aria-busy={act.pending}>
            {members.map((m) => {
              const soleOwner = m.role === "owner" && ownerCount <= 1;
              return (
                <li key={m.userId} className="space-y-3 px-4 py-4 lg:px-6">
                  <div className="flex items-center gap-3">
                    <span
                      aria-hidden
                      className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted text-sm font-semibold uppercase"
                    >
                      {(m.name || m.email).slice(0, 1)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">
                        {m.name || m.email}
                        {m.isSelf ? <span className="font-normal text-muted-foreground"> (siz)</span> : null}
                      </span>
                      {m.name ? <span className="block truncate text-sm text-muted-foreground">{m.email}</span> : null}
                    </span>
                    {!isOwner ? <Badge variant={m.role === "owner" ? "default" : "secondary"}>{roleLabel[m.role]}</Badge> : null}
                    {isOwner && !m.isSelf ? (
                      <Button
                        type="button"
                        variant="ghost"
                        className="size-12 shrink-0"
                        aria-label={`${m.name || m.email}: haneden çıkar`}
                        disabled={act.pending || soleOwner}
                        onClick={() => setPending({ kind: "remove", member: m })}
                      >
                        <UserMinus className="size-5" />
                      </Button>
                    ) : null}
                  </div>
                  {isOwner ? (
                    <div className="space-y-1">
                      <NativeSelect
                        aria-label={`${m.name || m.email}: rol`}
                        options={(Object.keys(roleLabel) as Role[]).map((r) => ({ value: r, label: roleLabel[r] }))}
                        value={m.role}
                        disabled={act.pending || soleOwner}
                        onChange={(e) => requestRole(m, e.target.value as Role)}
                      />
                      <p className="text-sm text-muted-foreground">
                        {soleOwner ? "Hanenin tek sahibi. Hanede en az bir sahip olmalı." : ROLE_DESCRIPTION[m.role]}
                      </p>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>

        {isOwner ? (
            <section aria-labelledby="invites-title">
              <SectionTitle id="invites-title">Bekleyen davetler ({invites.length})</SectionTitle>
              {invites.length === 0 ? (
                <p className={settingsEmpty}>Bekleyen davet yok.</p>
              ) : (
                <ul className={settingsList}>
                  {invites.map((inv) => (
                    <li key={inv.id} className="flex items-center gap-3 px-4 py-3 lg:px-6">
                      <Mail className="size-5 shrink-0 text-muted-foreground" aria-hidden />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{inv.email}</span>
                        <span className="block text-sm text-muted-foreground">
                          {roleLabel[inv.role]} · {inv.expiresLabel}
                          {inv.invitedBy ? ` · ${inv.invitedBy}` : ""}
                        </span>
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        className="h-12 shrink-0"
                        disabled={act.pending}
                        onClick={() => setPending({ kind: "revoke", invite: inv })}
                      >
                        İptal et
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
        ) : (
          <p className={cn(settingsNote, "mt-6")}>
            Üye davet etmek ve rolleri değiştirmek için hane sahibi olmalısınız.
          </p>
        )}

      </div>
      <div>
        {isOwner ? <InviteForm householdId={householdId} householdName={householdName} /> : null}
        <section aria-labelledby="roles-title">
          <SectionTitle id="roles-title">Roller</SectionTitle>
          <dl className={cn(settingsCard, "space-y-3 text-sm")}>
            {(Object.keys(roleLabel) as Role[]).map((r) => (
              <div key={r}>
                <dt className="font-medium">{roleLabel[r]}</dt>
                <dd className="text-muted-foreground">{ROLE_DESCRIPTION[r]}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>

      <ConfirmDialog
        open={pending?.kind === "remove"}
        onOpenChange={(o) => (o ? undefined : setPending(null))}
        title={pending?.kind === "remove" ? `${pending.member.name || pending.member.email} çıkarılsın mı?` : ""}
        description="Haneye erişimi hemen sona erer. Yeniden katılması için yeni bir davet gerekir."
        confirmLabel="Haneden çıkar"
        destructive
        pending={act.pending}
        onConfirm={() => {
          if (pending?.kind !== "remove") return;
          const m = pending.member;
          act.run(() => removeMemberAction(householdId, m.userId), {
            success: `${m.name || m.email} haneden çıkarıldı.`,
            onSuccess: () => setPending(null),
          });
        }}
      />
      <ConfirmDialog
        open={pending?.kind === "role"}
        onOpenChange={(o) => (o ? undefined : setPending(null))}
        title={
          pending?.kind === "role"
            ? pending.member.isSelf
              ? `Rolünüz ${roleLabel[pending.role]} olsun mu?`
              : `${pending.member.name || pending.member.email} sahip olsun mu?`
            : ""
        }
        description={
          pending?.kind === "role"
            ? pending.member.isSelf
              ? "Sahiplik yetkilerinizi kaybedersiniz: üyeleri yönetemez ve haneyi silemezsiniz. Geri almak için başka bir sahip gerekir."
              : "Sahipler üyeleri ve davetleri yönetebilir, rolleri değiştirebilir ve haneyi silebilir."
            : undefined
        }
        confirmLabel="Rolü değiştir"
        pending={act.pending}
        onConfirm={() => {
          if (pending?.kind !== "role") return;
          const { member, role } = pending;
          act.run(() => changeRoleAction(householdId, member.userId, role), {
            success: `${member.name || member.email}: ${roleLabel[role]}`,
            onSuccess: () => setPending(null),
          });
        }}
      />
      <ConfirmDialog
        open={pending?.kind === "revoke"}
        onOpenChange={(o) => (o ? undefined : setPending(null))}
        title={pending?.kind === "revoke" ? `${pending.invite.email} daveti iptal edilsin mi?` : ""}
        description="Gönderilen bağlantı hemen geçersiz olur."
        confirmLabel="Daveti iptal et"
        destructive
        pending={act.pending}
        onConfirm={() => {
          if (pending?.kind !== "revoke") return;
          const inv = pending.invite;
          act.run(() => revokeInviteAction(householdId, inv.id), {
            success: "Davet iptal edildi.",
            onSuccess: () => setPending(null),
          });
        }}
      />
    </div>
  );
}

function InviteForm({ householdId, householdName }: { householdId: string; householdName: string }) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"editor" | "viewer">("editor");
  const [result, setResult] = useState<InviteResult | null>(null);
  const { pending, run } = useAction();
  const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

  async function copy(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Bağlantı kopyalandı.");
    } catch {
      toast.error("Kopyalanamadı. Bağlantıyı seçip kopyalayın.");
    }
  }

  async function share(url: string) {
    try {
      await navigator.share({
        title: "Kiler daveti",
        text: `"${householdName}" hanesine Kiler'de katılmak için bağlantı (7 gün geçerli):`,
        url,
      });
    } catch {
      // kullanıcı paylaşımı kapattı
    }
  }

  return (
    <section aria-labelledby="invite-title">
      <SectionTitle id="invite-title">Üye davet et</SectionTitle>
      <form
        noValidate
        className={cn(settingsCard, "space-y-4")}
        onSubmit={(e) => {
          e.preventDefault();
          if (!validEmail) return;
          run(() => inviteMemberAction({ householdId, email: email.trim(), role }), {
            success: (r) =>
              r.delivery === "sent"
                ? `Davet ${r.email} adresine gönderildi.`
                : r.delivery === "dev"
                  ? "Davet oluşturuldu. E-posta hizmeti yapılandırılmadığı için e-posta gönderilmedi."
                  : null,
            onSuccess: (r) => {
              setResult(r);
              setEmail("");
              if (r.delivery === "failed") {
                toast.warning("Davet oluşturuldu ama e-posta gönderilemedi. Bağlantıyı aşağıdan kendiniz iletin.");
              }
            },
          });
        }}
      >
        <fieldset disabled={pending} className="min-w-0 space-y-4">
          <Field label="E-posta adresi" htmlFor="invite-email" hint="Davet bağlantısı 7 gün geçerlidir ve bir kez kullanılabilir.">
            <TextInput
              id="invite-email"
              type="email"
              inputMode="email"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              placeholder="ornek@eposta.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
          <Field label="Rol">
            <ChoiceChips
              ariaLabel="Rol"
              options={[
                { value: "editor" as const, label: roleLabel.editor, description: ROLE_DESCRIPTION.editor },
                { value: "viewer" as const, label: roleLabel.viewer, description: ROLE_DESCRIPTION.viewer },
              ]}
              value={role}
              onChange={(v) => setRole(v as "editor" | "viewer")}
            />
          </Field>
        </fieldset>
        <Button type="submit" className="h-12 w-full" disabled={pending || !validEmail} aria-busy={pending}>
          {pending ? "Gönderiliyor…" : "Davet gönder"}
        </Button>
      </form>

      {result ? (
        <div role="status" className="mt-3 space-y-3 rounded-[1.375rem] bg-card p-4 text-sm ring-2 ring-primary/40 ring-inset lg:p-6">
          <p>
            <span className="font-medium">{result.email}</span> için davet bağlantısı (7 gün geçerli). Bu bağlantıyı
            yalnızca davet ettiğiniz kişiyle paylaşın.
          </p>
          {result.delivery !== "sent" ? (
            <p className="text-sm text-muted-foreground">
              E-posta gönderilmedi; bağlantıyı kendiniz iletin.
              {result.devMailboxVisible ? (
                <>
                  {" "}
                  Geliştirme ortamında e-posta{" "}
                  <a href="/dev/posta" className="underline underline-offset-4">
                    /dev/posta
                  </a>{" "}
                  sayfasında görünür.
                </>
              ) : null}
            </p>
          ) : null}
          <p className="break-all rounded-lg bg-background p-2 font-mono text-xs" aria-label="Davet bağlantısı">
            {result.url}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" className="h-12 flex-1" onClick={() => copy(result.url)}>
              <Copy aria-hidden /> Kopyala
            </Button>
            {typeof navigator !== "undefined" && "share" in navigator ? (
              <Button type="button" variant="outline" className="h-12 flex-1" onClick={() => share(result.url)}>
                <Share2 aria-hidden /> Paylaş
              </Button>
            ) : null}
            <Button type="button" variant="ghost" className="h-12" onClick={() => setResult(null)}>
              Kapat
            </Button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
