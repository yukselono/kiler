import { ArrowLeftRight, BatteryMedium, Bell, CalendarRange, CalendarSync, ChevronRight, FileText, Home, IdCard, type LucideIcon, MapPin, Plus, Repeat, ShieldCheck, SlidersHorizontal, TicketPlus, UserPlus, Users } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { InstallCard } from "@/components/app/install-card";
import { ProjectLinks } from "@/components/app/project-links";
import { PageHeader } from "@/components/app/page-header";
import { HouseholdSwitcher } from "@/components/settings/household-switcher";
import { SectionTitle } from "@/components/settings/settings-header";
import { SignOutButton } from "@/components/settings/sign-out-button";
import { ThemePicker } from "@/components/settings/theme-picker";
import { Skeleton } from "@/components/ui/skeleton";
import { getMemberships, requireMember } from "@/lib/dal";
import { isSuperadmin } from "@/lib/security/superadmin";
import { WEEKDAYS_TR } from "@/lib/dates";
import { db } from "@/lib/db/client";
import { overriddenParamPaths } from "@/lib/engine/params";
import { DISCLAIMER, roleLabel } from "@/lib/i18n/tr";
import { getSettingsSummary } from "@/lib/services/settings";

export const metadata: Metadata = { title: "Ayarlar" };

export default function SettingsPage() {
  return (
    <>
      <PageHeader title="Ayarlar" />
      <Suspense fallback={<MenuSkeleton />}>
        <SettingsMenu />
      </Suspense>
    </>
  );
}

function MenuSkeleton() {
  return (
    <div className="space-y-3" aria-busy="true">
      <Skeleton className="h-5 w-48" />
      {Array.from({ length: 6 }, (_, i) => (
        <Skeleton key={i} className="h-16 w-full rounded-2xl" />
      ))}
    </div>
  );
}

interface MenuItem {
  href: string;
  title: string;
  subtitle?: string;
  icon: LucideIcon;
}

function MenuGroup({ title, items }: { title: string; items: MenuItem[] }) {
  return (
    <section aria-label={title}>
      <SectionTitle>{title}</SectionTitle>
      <ul className="overflow-hidden rounded-2xl border bg-card">
        {items.map(({ href, title: t, subtitle, icon: Icon }, i) => (
          <li key={href} className={i > 0 ? "border-t" : undefined}>
            <Link href={href} className="flex min-h-16 items-center gap-3 px-4 py-3 transition-colors hover:bg-muted focus-visible:-outline-offset-2">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted text-foreground">
                <Icon className="size-5" aria-hidden />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{t}</span>
                {subtitle ? <span className="block truncate text-sm text-muted-foreground">{subtitle}</span> : null}
              </span>
              <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

const pad = (h: number) => `${String(h).padStart(2, "0")}:00`;

async function SettingsMenu() {
  const ctx = await requireMember("/ayarlar");
  const [memberships, summary] = await Promise.all([getMemberships(ctx.user.id), getSettingsSummary(db, ctx.householdId)]);
  const overrides = overriddenParamPaths(ctx.household.params).length;
  const notify = ctx.notify;
  const notifySummary = notify.unsubscribed
    ? "Tüm e-postalar kapalı"
    : [
        notify.instant ? "Anlık e-posta açık" : "Anlık e-posta kapalı",
        notify.digest ? `Özet ${WEEKDAYS_TR[notify.digestDay]} ${pad(notify.digestHour)}` : "Haftalık özet kapalı",
      ].join(" · ");

  const household: MenuItem[] = [
    {
      href: "/ayarlar/hane",
      title: "Hane bilgileri",
      subtitle: [ctx.household.name, ctx.household.city].filter(Boolean).join(" · ") + " · ev ve mevsim tarihleri",
      icon: Home,
    },
    {
      href: "/ayarlar/kisiler",
      title: "Kişiler ve evcil hayvanlar",
      subtitle: `${summary.people} kişi${summary.pets ? ` · ${summary.pets} evcil hayvan` : ""}`,
      icon: Users,
    },
    {
      href: "/ayarlar/konumlar",
      title: "Konumlar ve QR etiketleri",
      subtitle: summary.locations ? `${summary.locations} konum · etiket yazdır` : "Henüz konum yok",
      icon: MapPin,
    },
    {
      href: "/ayarlar/cihazlar",
      title: "Pilli cihazlar",
      subtitle: summary.devices ? `${summary.devices} cihaz` : "Varsayılan cihazlar kullanılıyor",
      icon: BatteryMedium,
    },
    { href: "/plan", title: "Planlar", subtitle: "Süre, kesinti senaryoları, acil çanta", icon: CalendarRange },
    { href: "/aile-karti", title: "Aile acil durum kartı", subtitle: "Toplanma alanı, iletişim, vana ve sigorta yerleri", icon: IdCard },
    {
      href: "/ayarlar/donen-kiler",
      title: "Döner kiler otomatik pilotu",
      subtitle: ctx.household.rotationAutopilot ? "Açık · aylık yenileme listeye eklenir" : "Kapalı",
      icon: Repeat,
    },
    {
      href: "/ayarlar/katsayilar",
      title: "Katsayılar",
      subtitle: overrides ? `${overrides} değer elle değiştirildi` : "Varsayılan değerler",
      icon: SlidersHorizontal,
    },
  ];
  const sharing: MenuItem[] = [
    {
      href: "/ayarlar/uyeler",
      title: "Üyeler ve davet",
      subtitle: `${summary.members} üye${summary.pendingInvites ? ` · ${summary.pendingInvites} bekleyen davet` : ""}`,
      icon: UserPlus,
    },
    { href: "/ayarlar/bildirimler", title: "Bildirimler", subtitle: notifySummary, icon: Bell },
    { href: "/ayarlar/takvim", title: "Takvim bağlantısı", subtitle: "Son tarihler ve kontroller telefon takviminizde", icon: CalendarSync },
  ];
  const admin: MenuItem[] = isSuperadmin(ctx.user.email)
    ? [{ href: "/ayarlar/davet-kodlari", title: "Davet kodları", subtitle: "Yeni hesaplar için tek kullanımlık kod üretin", icon: TicketPlus }]
    : [];
  const data: MenuItem[] = [
    { href: "/ayarlar/aktar", title: "İçe / dışa aktarma", subtitle: "Excel ile içe aktar, verinizi indirin", icon: ArrowLeftRight },
    { href: "/ayarlar/hesap", title: "Hesap ve gizlilik", subtitle: ctx.user.email, icon: ShieldCheck },
    { href: "/gizlilik", title: "KVKK aydınlatma metni", subtitle: "Hangi veriler, neden, ne kadar süre", icon: FileText },
  ];

  return (
    <div className="space-y-2">
      <p className="text-sm text-muted-foreground">
        <span className="font-medium text-foreground">{ctx.household.name}</span> · {roleLabel[ctx.role]}
      </p>

      {memberships.length > 1 ? (
        <section aria-label="Haneler">
          <SectionTitle>Haneler</SectionTitle>
          <HouseholdSwitcher
            currentId={ctx.householdId}
            households={memberships.map((m) => ({ id: m.household.id, name: m.household.name, role: m.membership.role }))}
          />
        </section>
      ) : null}

      <MenuGroup title="Hane" items={household} />
      <MenuGroup title="Paylaşım ve bildirimler" items={sharing} />
      <section aria-label="Görünüm">
        <SectionTitle>Görünüm</SectionTitle>
        <div className="space-y-2 rounded-2xl border bg-card p-3">
          <ThemePicker />
          <p className="px-1 text-xs text-muted-foreground">Bu cihazda saklanır. “Sistem”, telefonunuzun ya da bilgisayarınızın ayarını izler.</p>
        </div>
      </section>
      {admin.length > 0 ? <MenuGroup title="Yönetim" items={admin} /> : null}
      <MenuGroup title="Veri ve hesap" items={data} />
      <InstallCard placement="ayarlar" className="mt-6" />

      <div className="space-y-2 pt-6">
        <Link
          href="/kurulum?yeni=1"
          className="flex min-h-12 items-center justify-center gap-2 rounded-lg border border-dashed px-4 text-sm font-medium hover:bg-muted"
        >
          <Plus className="size-4" aria-hidden />
          Yeni hane oluştur
        </Link>
        <SignOutButton />
      </div>

      <ProjectLinks className="pt-6" />

      <p className="pt-4 text-xs leading-relaxed text-muted-foreground">{DISCLAIMER}</p>
    </div>
  );
}
