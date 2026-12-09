/**
 * Kesinti modunun sunucu kabuğu: üyeliği doğrular, kesinti kitini (günlük ihtiyaçlar, kişi başı pay) ve aile
 * kartını hazırlar. İstemci bunları cihaza (IndexedDB) yazar; lotlar tur modu gibi senkron deposundan okunur.
 * Sayfa service worker'da önbelleğe alınır (app/sw.ts), böylece bağlantı yokken de açılır.
 */
import { OutageApp } from "@/components/kesinti/outage-app";
import { requireMember } from "@/lib/dal";
import { todayInTz } from "@/lib/dates";
import { db } from "@/lib/db/client";
import { getFamilyCard } from "@/lib/services/family-card";
import { loadHouseholdModel } from "@/lib/services/model";
import { buildOutageKit } from "@/lib/services/outage";

export async function OutageLoader() {
  const ctx = await requireMember("/kesinti");
  const today = todayInTz(ctx.household.timezone);
  const model = await loadHouseholdModel(db, ctx.householdId);
  const [kit, card] = await Promise.all([buildOutageKit(db, model, today), getFamilyCard(db, ctx.householdId)]);
  return (
    <OutageApp
      householdId={ctx.householdId}
      householdName={ctx.household.name}
      userId={ctx.user.id}
      role={ctx.role}
      today={today}
      timezone={ctx.household.timezone}
      kit={kit}
      card={card}
    />
  );
}
