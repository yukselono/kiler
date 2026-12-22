"use client";

/**
 * Kesinti modu: elektrik, su, doğalgaz, iletişim kesintisi ya da deprem/tahliye anında tek ekran.
 * Bağlantı gerektirmez: lotlar senkron deposundan (tur modu ile aynı), günlük ihtiyaçlar ve kişi başı pay
 * kitten, aile kartı cihazdaki kopyadan okunur. Oturum ve işaretler yalnızca bu cihazda saklanır.
 */
import { useLiveQuery } from "dexie-react-hooks";
import { BatteryCharging, House, IdCard, ListChecks, Loader2, type LucideIcon, Phone, Siren, Utensils, WifiOff } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { useOnline } from "@/components/app/offline-banner";
import { CardHead, headLink, PanoCard } from "@/components/dashboard/pano-card";
import { useSyncToasts } from "@/components/tur/sync-agent";
import { computeAutonomy } from "@/lib/engine/autonomy";
import { displayNumbers, type FamilyCardData, telHref } from "@/lib/family-card/types";
import { formatNumber } from "@/lib/i18n/tr";
import { getOfflineDb } from "@/lib/offline/db";
import { useOfflineStore, useSyncMeta, useTourData } from "@/lib/offline/hooks";
import { quantityStep } from "@/lib/offline/view";
import { outageChecklist, outageSteps, outageTitle } from "@/lib/outage/checklist";
import { eatFirst, offlineLotsToInputs, powerbankBudget } from "@/lib/outage/plan";
import { endOutage, getActiveOutage, resumeOutage, setOutageTypes, startOutage, toggleOutageItem } from "@/lib/outage/session";
import { type OutageKit, type OutageType, toEngineOutages } from "@/lib/outage/types";
import { cn } from "@/lib/utils";
import { useCachedFamilyCard, useDeviceToday, useOutageKit } from "./emergency-store";
import { OutagePicker } from "./outage-picker";
import { OutageRecipes } from "./outage-recipes";
import { EatFirstView, RationView, StepList, SupplyJars } from "./sections";
import { useConsume } from "./use-consume";

type Tab = "yap" | "su" | "no";
const TABS: { key: Tab; label: string; icon: LucideIcon }[] = [
  { key: "yap", label: "Yapılacak", icon: ListChecks },
  { key: "su", label: "Su, yemek", icon: Utensils },
  { key: "no", label: "Numaralar", icon: Phone },
];

/** "12.44" ya da başka gündeyse "21 Ara 12.44" */
function startText(iso: string): string {
  const d = new Date(iso);
  const time = d.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" }).replace(":", ".");
  return d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString("tr-TR", { day: "numeric", month: "short" })} ${time}`;
}

export type OutageRole = "owner" | "editor" | "viewer";

export function OutageApp({
  householdId,
  householdName,
  userId,
  role,
  today: serverToday,
  timezone,
  kit: serverKit,
  card: serverCard,
}: {
  householdId: string;
  householdName: string;
  userId: string;
  role: OutageRole;
  today: string;
  timezone: string;
  kit: OutageKit;
  card: FamilyCardData;
}) {
  const store = useOfflineStore(householdId, userId);
  const ready = store.status === "ready";
  useSyncToasts();
  const online = useOnline();
  const meta = useSyncMeta();
  const data = useTourData(ready);
  const kit = useOutageKit(ready, serverKit);
  const card = useCachedFamilyCard(ready, householdId, householdName, serverCard, serverKit.generatedAt);
  const today = useDeviceToday(serverToday, timezone);
  const session = useLiveQuery(async () => (ready ? await getActiveOutage(getOfflineDb(), householdId) : undefined), [ready, householdId]);
  const canEdit = role !== "viewer";
  const { consume } = useConsume({ householdId, userId, today, canEdit });

  const [tab, setTab] = useState<Tab>("yap");
  const [editingTypes, setEditingTypes] = useState(false);

  const sections = useMemo(() => outageChecklist(session?.types ?? [], kit.needs.household, card), [session, kit.needs.household, card]);
  const steps = outageSteps(sections, session?.done ?? []);

  const products = useMemo(() => data?.productById ?? new Map(), [data]);
  const autonomy = useMemo(() => {
    if (!data || !session) return null;
    const outages = toEngineOutages(session.types);
    return computeAutonomy({
      needs: kit.needs,
      scenario: { outages, evacuation: false, campStove: kit.homePlan?.campStove ?? true },
      lots: offlineLotsToInputs(data.lots, kit, products),
      catalog: Object.values(kit.items),
      today,
      params: kit.params,
    });
  }, [data, session, kit, products, today]);

  const food = useMemo(() => {
    if (!data) return null;
    return eatFirst(data.lots, today, (l) => {
      const c = data.catalogById.get(l.catalogItemId);
      return c?.category === "Gıda" || c?.category === "Bebek";
    });
  }, [data, today]);

  const power = autonomy?.resources.find((r) => r.key === "power");
  const budget = powerbankBudget(power?.labelWh ?? 0, {
    phoneChargeWh: kit.needs.phoneWhPerDay,
    efficiency: kit.needs.powerbankEfficiency,
    phones: kit.needs.phones,
  });

  const begin = async (list: OutageType[]) => {
    try {
      await startOutage(getOfflineDb(), householdId, list);
      setTab("yap");
      window.scrollTo({ top: 0 });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Başlatılamadı.");
    }
  };

  const neverSynced = !meta?.lastSyncAt;

  if (store.status === "unsupported") {
    return <Notice title="Kesinti modu bu tarayıcıda çalışamıyor" text={store.error} />;
  }
  if (!ready || data === undefined || session === undefined || meta === undefined) {
    return (
      <div className="flex flex-col items-center gap-3 py-16 text-center text-sm text-muted-foreground" role="status">
        <Loader2 className="size-8 animate-spin" aria-hidden />
        Kesinti modu hazırlanıyor…
      </div>
    );
  }

  const errorToast = (fallback: string) => (e: unknown) => void toast.error(e instanceof Error ? e.message : fallback);
  const toggle = (ids: string[], done: boolean) => void toggleOutageItem(getOfflineDb(), householdId, ids, done).catch(errorToast("Kaydedilemedi."));
  const finish = () => {
    // Onay yerine geri alma: yanlışlıkla dokunulursa işaretler ve türlerle birlikte geri gelir.
    endOutage(getOfflineDb(), householdId)
      .then(() =>
        toast.success("Kesinti bitti olarak kaydedildi.", {
          description: "İşaretler bu cihazdan kaldırıldı.",
          duration: 8000,
          action: { label: "Geri al", onClick: () => void resumeOutage(getOfflineDb(), householdId).catch(errorToast("Geri alınamadı.")) },
        }),
      )
      .catch(errorToast("Kaydedilemedi."));
  };

  const stockAt = meta?.lastSyncAt
    ? `Stok ${new Date(meta.lastSyncAt).toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" })} itibarıyla.`
    : null;
  const neverSyncedNote =
    !online && neverSynced ? (
      <p className="flex items-center gap-2 rounded-xl border border-warning bg-card p-4">
        <WifiOff className="size-5 shrink-0" aria-hidden />
        Stok bu cihaza henüz indirilmedi. Bağlantı gelince bir kez açın; sonra çevrimdışı da çalışır.
      </p>
    ) : null;

  const powerbank = (
    <PanoCard labelledBy="powerbank">
      <CardHead id="powerbank" title="Powerbank bütçesi" />
      {budget.labelWh > 0 ? (
        <div className="space-y-2">
          <p className="flex items-center gap-2 text-xl font-semibold tabular-nums">
            <BatteryCharging className="size-6" aria-hidden />
            {budget.fullCharges} tam telefon şarjı
          </p>
          <p>Telefonları güç tasarrufu moduna alın, ekran parlaklığını kısın; yalnızca %20’nin altına düşünce şarj edin.</p>
          <p className="text-sm text-muted-foreground">
            {formatNumber(budget.labelWh, 0)} Wh × %{Math.round(kit.needs.powerbankEfficiency * 100)} verim = {formatNumber(budget.usableWh, 0)} Wh ÷{" "}
            {formatNumber(budget.phoneChargeWh, 0)} Wh (bir tam şarj).
            {budget.phones > 0 ? ` ${budget.phones} telefona günde birer şarjla yaklaşık ${formatNumber(budget.chargesPerPhone, 1)} gün.` : ""}
          </p>
        </div>
      ) : (
        <p className="text-muted-foreground">Kayıtlı powerbank yok (ya da tarihi geçmiş). Telefonları güç tasarrufu moduna alın.</p>
      )}
    </PanoCard>
  );

  const foodAndWater = (
    <>
      <RationView rations={kit.rations} pets={kit.pets} needs={kit.needs} />
      {food ? (
        <EatFirstView
          result={food}
          data={data}
          canEdit={canEdit}
          onConsume={(lotId, title) => {
            const lot = data.lots.find((l) => l.id === lotId);
            if (!lot) return;
            const item = data.catalogById.get(lot.catalogItemId) ?? null;
            const product = lot.productId ? (data.productById.get(lot.productId) ?? null) : null;
            void consume({ lotIds: [lotId], packs: 1, stepOf: (l) => quantityStep(l.unit, product, item), title });
          }}
        />
      ) : null}
    </>
  );
  const recipes = <OutageRecipes data={data} today={today} />;

  const numbers = [
    ...displayNumbers(card).map((n) => ({ label: n.label, number: n.number })),
    ...(card.outOfAreaName && card.outOfAreaPhone ? [{ label: `Bölge dışı: ${card.outOfAreaName}`, number: card.outOfAreaPhone }] : []),
  ];
  const numbersCard = (
    <PanoCard labelledBy="numaralar">
      <CardHead
        id="numaralar"
        title="Numaralar"
        action={
          <a href="/aile-karti" className={headLink}>
            <IdCard className="size-5" aria-hidden /> Aile kartı
          </a>
        }
      />
      <ul className="divide-y">
        {numbers.map((n) => {
          const href = telHref(n.number);
          return (
            <li key={`${n.label}-${n.number}`}>
              {href ? (
                <a href={href} className="flex min-h-14 items-center justify-between gap-3 py-1">
                  <span className="min-w-0">{n.label}</span>
                  <span className="inline-flex shrink-0 items-center gap-2 text-lg font-semibold text-primary tabular-nums">
                    <Phone className="size-5" aria-hidden />
                    {n.number}
                  </span>
                </a>
              ) : (
                <span className="flex min-h-14 items-center justify-between gap-3 py-1">
                  <span className="min-w-0">{n.label}</span>
                  <span className="shrink-0 font-semibold tabular-nums">{n.number}</span>
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </PanoCard>
  );

  if (!session || editingTypes) {
    return (
      <div className="space-y-6 lg:space-y-8" data-wide>
        <OutagePicker
          key={session ? "duzenle" : "yeni"}
          editing={!!session}
          initial={session?.types ?? []}
          onCancel={() => setEditingTypes(false)}
          onSubmit={(types) => {
            if (!session) return void begin(types);
            void setOutageTypes(getOfflineDb(), householdId, types)
              .then(() => setEditingTypes(false))
              .catch(errorToast("Kaydedilemedi."));
          }}
        />
        {neverSyncedNote}
        {session ? null : (
          // Kesinti başlatılmadan da bakılabilir: numaralar, günlük pay, önce yenecekler
          <div className="grid gap-3 lg:grid-cols-2 lg:items-start lg:gap-5">
            <div className="grid gap-3 lg:gap-5">{numbersCard}</div>
            <div className="grid gap-3 lg:gap-5">
              {foodAndWater}
              {recipes}
            </div>
          </div>
        )}
      </div>
    );
  }

  const total = steps.now.length + steps.later.length;
  const doneCount = [...steps.now, ...steps.later].filter((s) => s.done).length;
  const pane = (key: Tab) => cn("gap-3 lg:grid lg:gap-5", tab === key ? "grid" : "hidden");
  const stripButton = "min-h-12 flex-1 rounded-lg bg-white px-5 font-semibold whitespace-nowrap text-[oklch(0.38_0.15_20)] hover:bg-white/90 lg:flex-none";

  return (
    <div className="space-y-3 lg:space-y-5" data-wide data-outage-bar data-outage-active>
      <header className="-mx-4 -mt-[calc(env(safe-area-inset-top)+0.75rem)] rounded-b-[1.625rem] bg-emergency px-4 pt-[calc(env(safe-area-inset-top)+1rem)] pb-4 text-white lg:mx-0 lg:mt-0 lg:flex lg:items-center lg:gap-4 lg:rounded-[1.375rem] lg:px-6 lg:py-5">
        <div className="flex items-start justify-between gap-3 lg:flex-1">
          <div className="min-w-0">
            <h1 className="text-[1.75rem] leading-[1.15] font-semibold tracking-tight text-balance lg:text-4xl">{outageTitle(session.types)}</h1>
            <p className="mt-1 text-[0.9375rem]">
              Başlangıç {startText(session.startedAt)}
              {online ? "" : " · çevrimdışı"}
            </p>
          </div>
          <a
            href="/pano"
            aria-label="Panoya dön"
            className="flex size-12 shrink-0 items-center justify-center rounded-lg border-2 border-white/60 hover:bg-white/15 lg:hidden"
          >
            <House className="size-6" aria-hidden />
          </a>
        </div>
        <div className="mt-3 flex gap-2 lg:mt-0">
          <button type="button" className={stripButton} onClick={() => setEditingTypes(true)}>
            Değiştir
          </button>
          <button type="button" className={stripButton} onClick={finish}>
            Kesinti bitti
          </button>
        </div>
      </header>
      {neverSyncedNote}

      <div className="lg:grid lg:grid-cols-[5fr_4fr] lg:items-start lg:gap-5">
        <div className={pane("yap")}>
          {steps.now.length ? <StepList id="hemen" title="Hemen yapın" steps={steps.now} urgent onToggle={toggle} /> : null}
          {autonomy ? (
            <SupplyJars result={autonomy} charges={budget.labelWh > 0 ? budget.fullCharges : null} planDays={kit.homePlan?.days} stockAt={stockAt} />
          ) : null}
          {steps.later.length ? (
            <StepList id="sonra" title={steps.now.length ? "Sonra" : "Yapılacaklar"} steps={steps.later} note={`${doneCount}/${total} tamam`} onToggle={toggle} />
          ) : null}
          {powerbank}
        </div>
        <div className="lg:grid lg:gap-5">
          <div className={pane("su")}>{foodAndWater}</div>
          <div className={pane("no")}>{numbersCard}</div>
          {/* Uzun bölüm: telefonda yemekle aynı sekmede, geniş ekranda numaraların altında */}
          <div className={cn("mt-3 lg:mt-0", tab !== "su" && "hidden lg:block")}>{recipes}</div>
        </div>
      </div>

      <nav aria-label="Kesinti bölümleri" className="no-print pb-safe fixed inset-x-0 bottom-(--alt-kenar) z-40 border-t bg-card lg:hidden">
        <div className="mx-auto grid max-w-2xl grid-cols-[1fr_1.1fr_1.1fr_1fr] gap-1.5 p-2">
          {TABS.map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              type="button"
              aria-pressed={tab === key}
              onClick={() => {
                setTab(key);
                window.scrollTo({ top: 0 });
              }}
              className={cn(
                "flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-xl text-[0.8125rem] font-medium",
                tab === key ? "bg-secondary text-secondary-foreground" : "text-muted-foreground",
              )}
            >
              <Icon className="size-5.5" aria-hidden />
              {label}
            </button>
          ))}
          <a href="tel:112" className="flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-xl bg-emergency text-[0.9375rem] font-semibold text-white">
            <Siren className="size-5.5" aria-hidden />
            112 ara
          </a>
        </div>
      </nav>
    </div>
  );
}

function Notice({ title, text }: { title: string; text: string }) {
  return (
    <div className="space-y-2 rounded-xl border p-4 text-center">
      <h1 className="text-lg font-semibold">{title}</h1>
      <p className="text-sm text-muted-foreground">{text}</p>
    </div>
  );
}
