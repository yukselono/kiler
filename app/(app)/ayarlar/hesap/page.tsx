import { FileJson, FileSpreadsheet } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AccountDeletion, HouseholdDangerZone, SessionList } from "@/components/settings/account-actions";
import { SectionTitle, SettingsHeader, SettingsSkeleton, settingsCard, settingsColumns } from "@/components/settings/settings-header";
import { cn } from "@/lib/utils";
import { SignOutButton } from "@/components/settings/sign-out-button";
import { getSession, requireMember } from "@/lib/dal";
import { db } from "@/lib/db/client";
import { DISCLAIMER, roleLabel } from "@/lib/i18n/tr";
import { planAccountDeletion, soleOwnerMessage } from "@/lib/services/account";
import { isSoleOwner, listMembers } from "@/lib/services/invites";
import { listActiveSessions } from "@/lib/services/sessions";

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

const linkClass = "font-medium underline underline-offset-4";

async function Account() {
  const ctx = await requireMember("/ayarlar/hesap");
  const current = await getSession();
  const [members, sessions, plan] = await Promise.all([
    listMembers(db, ctx.householdId),
    listActiveSessions(db, ctx.user.id, current?.session.id ?? null),
    planAccountDeletion(db, ctx.user.id),
  ]);
  const fmt = new Intl.DateTimeFormat("tr-TR", { dateStyle: "medium", timeStyle: "short", timeZone: ctx.household.timezone });

  return (
    <div className={settingsColumns}>
      <div>
        <section aria-labelledby="account-title">
          <SectionTitle id="account-title">Hesap</SectionTitle>
          <div className={cn(settingsCard, "space-y-4")}>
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
            <p className="text-sm text-muted-foreground">
              Şifre yoktur: her girişte e-posta adresinize tek kullanımlık kod gönderilir.
            </p>
            <SignOutButton />
          </div>
        </section>

        <SessionList
          sessions={sessions.map((s) => ({
            id: s.id,
            label: s.label,
            device: s.device,
            createdText: fmt.format(s.createdAt),
            lastActiveText: fmt.format(s.lastActiveAt),
            current: s.current,
          }))}
        />

        <section aria-labelledby="my-data-title">
          <SectionTitle id="my-data-title">Verileriniz</SectionTitle>
          <div className={cn(settingsCard, "space-y-4 text-sm")}>
            <p>
              Hesabınızın, üyeliklerinizin ve üyesi olduğunuz hanelerin kişisel verilerini (hane ayarları, kişiler ve
              sağlık alanları, evcil hayvanlar, konumlar, bildirim ayarları, rızalar, size giden e-postaların kaydı)
              makinece okunabilir tek bir dosya olarak indirin.
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              <a
                href="/api/export/personal"
                download
                className="inline-flex h-12 items-center justify-center gap-2 rounded-lg bg-primary px-4 font-medium text-primary-foreground"
                data-testid="export-personal"
              >
                <FileJson className="size-5" aria-hidden /> Kişisel verilerim (JSON)
              </a>
              <Link
                href="/ayarlar/aktar"
                className="inline-flex h-12 items-center justify-center gap-2 rounded-lg border px-4 font-medium"
              >
                <FileSpreadsheet className="size-5" aria-hidden /> Stok listesi (Excel)
              </Link>
            </div>
          </div>
        </section>
      </div>
      <div>
        <section aria-labelledby="privacy-title">
          <SectionTitle id="privacy-title">Gizlilik (KVKK)</SectionTitle>
          <div className={cn(settingsCard, "space-y-3 text-sm leading-relaxed")}>
            <p>
              Kiler yalnızca hazırlık önerisi için gereken en az veriyi ister: gerçek ad yerine takma ad, yetişkinlerde
              doğum ayı ve yılı, ilaç adı ya da doz yerine yalnızca &quot;var/yok&quot;. Hamilelik, emzirme, düzenli
              ilaç ve alerji/beslenme notu sağlık bilgisidir: isteğe bağlıdır ve yalnızca hanede açık rıza verilince
              kaydedilir. Rıza Ayarlar → Kişiler&apos;den geri alınabilir; geri alınınca bu alanlar silinir.
            </p>
            <p>
              Verileriniz yalnızca hanenizin üyelerine görünür ve her işlemde üyeliğiniz ile rolünüz kontrol edilir.
              Konum QR etiketleri tek başına bilgi göstermez; davet bağlantılarının yalnızca tek yönlü özeti saklanır.
            </p>
            <p>
              Uygulama Vercel üzerinde çalışır; veritabanı Neon (Frankfurt, AB), e-postalar Resend (İrlanda, AB) ile
              gönderilir. Bu nedenle verileriniz yurt dışında işlenir. Barkod sorgularında Open Food Facts&apos;e
              yalnızca barkod numarası gönderilir.
            </p>
            <p>
              Oturumlar en çok 30 gün, e-posta gönderim kayıtları 180 gün saklanır. Hesabınızı sildiğinizde kişisel
              verileriniz hemen silinir. Verinizi yukarıdan indirebilir, hesabınızı ve hanenizi kendiniz silebilirsiniz.
            </p>
            <p>
              Ayrıntılar ve diğer haklarınız için{" "}
              <Link href="/gizlilik" className={linkClass}>
                KVKK aydınlatma metnini
              </Link>{" "}
              okuyun.
            </p>
          </div>
        </section>

        <section aria-labelledby="disclaimer-title">
          <SectionTitle id="disclaimer-title">Sorumluluk reddi</SectionTitle>
          <p className={cn(settingsCard, "text-sm leading-relaxed text-muted-foreground")}>{DISCLAIMER}</p>
        </section>

        <HouseholdDangerZone
          householdId={ctx.householdId}
          householdName={ctx.household.name}
          isOwner={ctx.role === "owner"}
          soleOwner={isSoleOwner(members, ctx.user.id)}
          memberCount={members.length}
        />

        <AccountDeletion
          email={ctx.user.email}
          deleteHouseholds={plan.deleteHouseholds.map((h) => h.name)}
          leaveHouseholds={plan.leaveHouseholds.map((h) => h.name)}
          blockingMessage={plan.blocking.length ? soleOwnerMessage(plan.blocking) : null}
        />
      </div>
    </div>
  );
}
