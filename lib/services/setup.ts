/**
 * Panodaki "İlk adımlar" kartı (SPEC §5.13): yeni hanenin kurulumdan sonra yapacağı altı iş. Her adımın tamamı
 * veriden çıkarılır (elle işaretlenmez): stok girildi mi, alışveriş listesi kullanıldı mı, aile kartı dolu mu, QR
 * etiketleri yazdırıldı mı, bu kullanıcının telefon bildirimi açık mı, haneye biri davet edildi mi.
 * Hepsi bitince ya da kart kapatılınca (`household.setup_dismissed_at`) görünmez.
 */
import { and, count, eq, isNull, or } from "drizzle-orm";
import type { Db } from "@/lib/db/client";
import { household, invite, listItem, lot, membership, pushSubscription } from "@/lib/db/schema";
import { isFamilyCardEmpty } from "@/lib/family-card/types";
import { getFamilyCard } from "./family-card";

export const SETUP_STEP_IDS = ["stok", "liste", "aile-karti", "etiket", "bildirim", "uye"] as const;
export type SetupStepId = (typeof SETUP_STEP_IDS)[number];

export interface SetupStep {
  id: SetupStepId;
  title: string;
  text: string;
  href: string;
  done: boolean;
}

export interface SetupState {
  steps: SetupStep[];
  doneCount: number;
  /** Kart gösterilsin mi (kapatılmadı ve bitmemiş adım var) */
  visible: boolean;
}

const exists = async (q: Promise<{ n: number }[]>) => ((await q)[0]?.n ?? 0) > 0;

export async function getSetupState(db: Db, householdId: string, userId: string): Promise<SetupState> {
  const [hh] = await db
    .select({ dismissedAt: household.setupDismissedAt, labelsPrintedAt: household.labelsPrintedAt })
    .from(household)
    .where(eq(household.id, householdId));
  const [hasLot, hasList, card, hasPush, members, hasInvite] = await Promise.all([
    exists(db.select({ n: count() }).from(lot).where(eq(lot.householdId, householdId))),
    exists(db.select({ n: count() }).from(listItem).where(eq(listItem.householdId, householdId))),
    getFamilyCard(db, householdId),
    exists(
      db
        .select({ n: count() })
        .from(pushSubscription)
        .where(
          and(
            eq(pushSubscription.userId, userId),
            or(isNull(pushSubscription.householdId), eq(pushSubscription.householdId, householdId)),
          ),
        ),
    ),
    db.select({ n: count() }).from(membership).where(eq(membership.householdId, householdId)),
    exists(db.select({ n: count() }).from(invite).where(eq(invite.householdId, householdId))),
  ]);

  const steps: SetupStep[] = [
    {
      id: "stok",
      title: "Stoğunuzu girin",
      text: "Skor, elinizdeki ürünlerle hedefler karşılaştırılarak hesaplanır.",
      href: "/tur",
      done: hasLot,
    },
    {
      id: "liste",
      title: "Eksikleri alışveriş listesine ekleyin",
      text: "Plan sayfasında tek dokunuşla; stoğa girenler listeden kendiliğinden düşer.",
      href: "/plan",
      done: hasList,
    },
    {
      id: "aile-karti",
      title: "Aile kartını doldurun",
      text: "Buluşma noktası, bölge dışındaki kişi, vana ve sigorta yerleri. Bağlantı yokken de açılır.",
      href: "/aile-karti",
      done: !isFamilyCardEmpty(card),
    },
    {
      id: "etiket",
      title: "Konumlara QR etiketi yapıştırın",
      text: "Dolaptaki etiketi okutunca o konumun ürünleri açılır; tarihleri yerinde girersiniz.",
      href: "/ayarlar/konumlar",
      done: !!hh?.labelsPrintedAt,
    },
    {
      id: "bildirim",
      title: "Telefon bildirimlerini açın",
      text: "Son kullanma tarihi ve kritik eksikler için anında haber alın.",
      href: "/ayarlar/bildirimler",
      done: hasPush,
    },
    {
      id: "uye",
      title: "Hane üyesi davet edin",
      text: "Evdekiler aynı listeyi ve stoğu görür, alışverişte birbirini tekrarlamaz.",
      href: "/ayarlar/uyeler",
      done: (members[0]?.n ?? 0) > 1 || hasInvite,
    },
  ];
  const doneCount = steps.filter((s) => s.done).length;
  return { steps, doneCount, visible: !hh?.dismissedAt && doneCount < steps.length };
}

/** Kartı kapatır (`undo`: geri açar). */
export async function dismissSetup(db: Db, householdId: string, undo = false) {
  await db
    .update(household)
    .set({ setupDismissedAt: undo ? null : new Date() })
    .where(eq(household.id, householdId));
}

/** QR etiketleri ilk kez yazdırıldı (GET /api/labels). */
export async function markLabelsPrinted(db: Db, householdId: string) {
  await db
    .update(household)
    .set({ labelsPrintedAt: new Date() })
    .where(and(eq(household.id, householdId), isNull(household.labelsPrintedAt)));
}
