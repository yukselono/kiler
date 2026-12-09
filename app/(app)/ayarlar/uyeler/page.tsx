import type { Metadata } from "next";
import { Suspense } from "react";
import { type InviteView, type MemberView, MembersManager } from "@/components/settings/members-manager";
import { SettingsHeader, SettingsSkeleton } from "@/components/settings/settings-header";
import { requireMember } from "@/lib/dal";
import { db } from "@/lib/db/client";
import { listMembers, listPendingInvites } from "@/lib/services/invites";

export const metadata: Metadata = { title: "Üyeler ve davet" };

const DAY_MS = 86_400_000;

export default function MembersSettingsPage() {
  return (
    <>
      <SettingsHeader
        title="Üyeler ve davet"
        description="Haneyi birlikte yönettiğiniz kişiler. Bildirim tercihleri herkesin kendine aittir."
      />
      <Suspense fallback={<SettingsSkeleton rows={4} />}>
        <Members />
      </Suspense>
    </>
  );
}

function expiresLabel(expiresAt: Date, now: Date): string {
  const days = Math.ceil((expiresAt.getTime() - now.getTime()) / DAY_MS);
  if (days <= 1) {
    const hours = Math.max(1, Math.ceil((expiresAt.getTime() - now.getTime()) / 3_600_000));
    return hours < 24 ? `${hours} saat içinde dolar` : "1 gün içinde dolar";
  }
  return `${days} gün içinde dolar`;
}

async function Members() {
  const ctx = await requireMember("/ayarlar/uyeler");
  const isOwner = ctx.role === "owner";
  const now = new Date();
  const [members, invites] = await Promise.all([
    listMembers(db, ctx.householdId),
    isOwner ? listPendingInvites(db, ctx.householdId, now) : Promise.resolve([]),
  ]);
  const memberViews: MemberView[] = members.map((m) => ({
    userId: m.userId,
    name: m.name?.trim() ?? "",
    email: m.email,
    role: m.role,
    isSelf: m.userId === ctx.user.id,
  }));
  const inviteViews: InviteView[] = invites.map((i) => ({
    id: i.id,
    email: i.email,
    role: i.role,
    expiresLabel: expiresLabel(i.expiresAt, now),
    invitedBy: i.invitedByName,
  }));
  return (
    <MembersManager
      key={ctx.householdId}
      householdId={ctx.householdId}
      householdName={ctx.household.name}
      members={memberViews}
      invites={inviteViews}
      isOwner={isOwner}
    />
  );
}
