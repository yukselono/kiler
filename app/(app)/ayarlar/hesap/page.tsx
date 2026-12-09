import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { HouseholdDangerZone } from "@/components/settings/account-actions";
import { SectionTitle, SettingsHeader, SettingsSkeleton } from "@/components/settings/settings-header";
import { SignOutButton } from "@/components/settings/sign-out-button";
import { requireMember } from "@/lib/dal";
import { db } from "@/lib/db/client";
import { DISCLAIMER, roleLabel } from "@/lib/i18n/tr";
import { isSoleOwner, listMembers } from "@/lib/services/invites";

export const metadata: Metadata = { title: "Hesap ve gizlilik" };

export default function AccountSettingsPage() {
  return (
    <>
      <SettingsHeader title="Hesap ve gizlilik" />
      <Suspense fallback={<SettingsSkeleton rows={4} />}>
        <Account />
      </Suspense>
    </>
  );
}

async function Account() {
  const ctx = await requireMember("/ayarlar/hesap");
  const members = await listMembers(db, ctx.householdId);
  return (
    <div className="space-y-2">
      <section aria-labelledby="account-title">
        <SectionTitle id="account-title">Hesap</SectionTitle>
        <div className="space-y-4 rounded-2xl border bg-card p-4">
          <dl className="space-y-3 text-sm">
            {ctx.user.name ? (
              <div>
                <dt className="text-muted-foreground">Ad</dt>
                <dd className="font-medium">{ctx.user.name}</dd>
              </div>
            ) : null}
            <div>
              <dt className="text-muted-foreground">E-posta</dt>
              <dd className="break-all font-medium">{ctx.user.email}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Bu hanedeki rolünüz</dt>
              <dd className="font-medium">
                {roleLabel[ctx.role]} · {ctx.household.name}
              </dd>
            </div>
          </dl>
          <p className="text-xs text-muted-foreground">
            Şifre yoktur: her girişte e-posta adresinize tek kullanımlık kod gönderilir.
          </p>
          <SignOutButton />
        </div>
      </section>

      <HouseholdDangerZone
        householdId={ctx.householdId}
        householdName={ctx.household.name}
        isOwner={ctx.role === "owner"}
        soleOwner={isSoleOwner(members, ctx.user.id)}
        memberCount={members.length}
      />

      <section aria-labelledby="privacy-title">
        <SectionTitle id="privacy-title">Gizlilik (KVKK)</SectionTitle>
        <div className="space-y-3 rounded-2xl border bg-card p-4 text-sm leading-relaxed">
          <p>
            Kiler yalnızca hazırlık önerisi için gereken en az veriyi ister: gerçek ad yerine takma ad, yetişkinlerde
            doğum ayı ve yılı, ilaç adı ya da doz yerine yalnızca &quot;var/yok&quot;. Hamilelik, düzenli ilaç ve
            beslenme notu gibi sağlıkla ilgili alanlar isteğe bağlıdır; boş bırakabilirsiniz.
          </p>
          <p>
            Verileriniz yalnızca hanenizin üyeleri tarafından görülür ve her işlemde üyeliğiniz ile rolünüz kontrol
            edilir. Konum QR etiketleri tek başına bilgi göstermez; okutan kişinin giriş yapmış bir üye olması gerekir.
            Davet bağlantılarının yalnızca tek yönlü özeti (hash) saklanır.
          </p>
          <p>
            E-postalar bir e-posta gönderim hizmeti, barkod sorguları Open Food Facts üzerinden yapılır (yalnızca barkod
            numarası gönderilir). Veriler barındırma sağlayıcısının sunucularında, yurt dışında tutulabilir.
          </p>
          <p>
            Verinizi <Link href="/ayarlar/aktar" className="font-medium underline underline-offset-4">dışa aktarabilir</Link>,
            haneyi yukarıdan kalıcı olarak silebilirsiniz. Hesabınızın tamamen silinmesi ve diğer KVKK talepleriniz için
            uygulama yöneticisine başvurun.
          </p>
        </div>
      </section>

      <section aria-labelledby="disclaimer-title">
        <SectionTitle id="disclaimer-title">Sorumluluk reddi</SectionTitle>
        <p className="rounded-2xl border bg-card p-4 text-sm leading-relaxed text-muted-foreground">{DISCLAIMER}</p>
      </section>
    </div>
  );
}
