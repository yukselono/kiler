/**
 * Tur sayfalarının ortak sunucu bileşeni: yalnızca üyeliği doğrular ve istemci uygulamasına hane
 * bilgisini verir. Lotlar, konumlar ve katalog istemcide çevrimdışı depodan (Dexie) okunur ve
 * `POST /api/sync` ile eşitlenir. `<Suspense>` içinde çağrılmalıdır (oturum ve çerez okur).
 */
import { notFound } from "next/navigation";
import { TourApp } from "@/components/tur/tour-app";
import { aiEnabled } from "@/lib/ai/quota";
import { requireMember } from "@/lib/dal";
import { todayInTz } from "@/lib/dates";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function TourLoader({ params }: { params?: Promise<{ konum: string }> }) {
  const konum = params ? (await params).konum : null;
  const ctx = await requireMember(konum ? `/tur/${encodeURIComponent(konum)}` : "/tur");
  if (konum !== null && !UUID_RE.test(konum)) notFound();
  return (
    <TourApp
      householdId={ctx.householdId}
      householdName={ctx.household.name}
      userId={ctx.user.id}
      role={ctx.role}
      today={todayInTz(ctx.household.timezone)}
      aiLabel={aiEnabled()}
    />
  );
}
