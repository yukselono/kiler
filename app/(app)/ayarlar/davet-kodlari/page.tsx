import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { SettingsHeader, SettingsSkeleton } from "@/components/settings/settings-header";
import { SignupCodesManager } from "@/components/settings/signup-codes-manager";
import { requireUser } from "@/lib/dal";
import { db } from "@/lib/db/client";
import { signupMode } from "@/lib/security/otp-guard";
import { isSuperadmin } from "@/lib/security/superadmin";
import { listSignupCodes } from "@/lib/services/signup-codes";

export const metadata: Metadata = { title: "Davet kodları" };

export default function SignupCodesPage() {
  return (
    <>
      <SettingsHeader
        title="Davet kodları"
        description="Kiler'e yeni hesap açılabilmesi için tek kullanımlık kod üretin. Kodu ya da bağlantısını davet etmek istediğiniz kişiye gönderin."
      />
      <Suspense fallback={<SettingsSkeleton rows={3} />}>
        <SignupCodes />
      </Suspense>
    </>
  );
}

async function SignupCodes() {
  const user = await requireUser("/ayarlar/davet-kodlari");
  if (!isSuperadmin(user.email)) notFound();
  const codes = await listSignupCodes(db);
  return (
    <SignupCodesManager
      inviteOnly={signupMode() === "invite"}
      codes={codes.map((c) => ({
        id: c.id,
        hint: c.hint,
        note: c.note,
        status: c.status,
        email: c.email,
        createdAt: c.createdAt.toISOString(),
        expiresAt: c.expiresAt.toISOString(),
        usedAt: c.usedAt?.toISOString() ?? null,
      }))}
    />
  );
}
