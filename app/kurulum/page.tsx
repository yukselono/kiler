import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/app/page-skeleton";
import { loadLocationTemplates } from "@/lib/catalog/seed";
import { getMemberships, requireUser } from "@/lib/dal";
import { todayInTz } from "@/lib/dates";
import { env } from "@/lib/env";
import { OnboardingWizard } from "./wizard";

export const metadata: Metadata = { title: "Karşılama" };

export default function OnboardingPage({ searchParams }: PageProps<"/kurulum">) {
  return (
    <main className="pt-safe-6 mx-auto min-h-dvh max-w-2xl px-4 pb-10">
      <Suspense fallback={<PageSkeleton title="Kiler'e hoş geldiniz" />}>
        <Onboarding searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Onboarding({ searchParams }: { searchParams: PageProps<"/kurulum">["searchParams"] }) {
  const user = await requireUser("/kurulum");
  const sp = await searchParams;
  const memberships = await getMemberships(user.id);
  if (memberships.length > 0 && sp.yeni !== "1") redirect("/pano");
  const templates = loadLocationTemplates().map((t) => ({
    name: t.name,
    heated: t.heated,
    winterMinC: t.winter_min_c,
    summerMaxC: t.summer_max_c,
    sunlight: t.sunlight,
    humidity: t.humidity,
    floorLevelOpen: t.floor_level_open,
    childLock: t.child_lock,
    isHigh: t.is_high,
  }));
  const balconyTemplates = loadLocationTemplates()
    .filter((t) => t.balcony)
    .map((t) => t.name);
  return (
    <OnboardingWizard
      templates={templates}
      balconyTemplates={balconyTemplates}
      today={todayInTz(env.defaultTz)}
      firstHousehold={memberships.length === 0}
    />
  );
}
