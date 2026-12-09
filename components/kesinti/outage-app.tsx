"use client";

/**
 * Kesinti modu: elektrik, su, doğalgaz, iletişim kesintisi ya da deprem/tahliye anında tek ekran.
 * Bağlantı gerektirmez: lotlar senkron deposundan (tur modu ile aynı), günlük ihtiyaçlar ve kişi başı pay
 * kitten, aile kartı cihazdaki kopyadan okunur. Oturum ve işaretler yalnızca bu cihazda saklanır.
 */
import { useLiveQuery } from "dexie-react-hooks";
import { BatteryCharging, IdCard, Loader2, Phone, Siren, WifiOff } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { useOnline } from "@/components/app/offline-banner";
import { useSyncToasts } from "@/components/tur/sync-agent";
import { Button } from "@/components/ui/button";
import { computeAutonomy } from "@/lib/engine/autonomy";
import { displayNumbers, type FamilyCardData, telHref } from "@/lib/family-card/types";
import { formatNumber } from "@/lib/i18n/tr";
import { getOfflineDb } from "@/lib/offline/db";
import { useOfflineStore, useSyncMeta, useTourData } from "@/lib/offline/hooks";
import { quantityStep } from "@/lib/offline/view";
import { checklistProgress, outageChecklist } from "@/lib/outage/checklist";
import { eatFirst, offlineLotsToInputs, powerbankBudget } from "@/lib/outage/plan";
import { endOutage, getActiveOutage, resumeOutage, setOutageTypes, startOutage, toggleOutageItem } from "@/lib/outage/session";
import { OUTAGE_TYPE_LABEL, OUTAGE_TYPES, type OutageKit, type OutageType, toEngineOutages } from "@/lib/outage/types";
import { useCachedFamilyCard, useDeviceToday, useOutageKit } from "./emergency-store";
import { AutonomySummary, ChecklistView, EatFirstView, RationView } from "./sections";
import { OutageRecipes } from "./outage-recipes";
import { useConsume } from "./use-consume";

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

  const [picked, setPicked] = useState<OutageType[]>([]);
  const [editingTypes, setEditingTypes] = useState(false);

  const sections = useMemo(() => outageChecklist(session?.types ?? [], kit.needs.household, card), [session, kit.needs.household, card]);
  const progress = checklistProgress(sections, session?.done ?? []);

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
      setPicked([]);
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

  const numbers = displayNumbers(card);

  return (
    <div className="space-y-5 pb-8">
      <header className="space-y-1">
        <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
          <Siren className="size-6 text-destructive" aria-hidden />
          Kesinti modu
        </h1>
        <p className="text-sm text-muted-foreground">
          {householdName}
          {online ? "" : " · çevrimdışı"}
          {meta?.lastSyncAt ? ` · stok ${new Date(meta.lastSyncAt).toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" })} itibarıyla` : ""}
        </p>
        {!online && neverSynced ? (
          <p className="flex items-center gap-2 rounded-xl border border-warning p-3 text-sm">
            <WifiOff className="size-4 shrink-0" aria-hidden />
            Stok bu cihaza henüz indirilmedi. Bağlantı gelince bir kez açın; sonra çevrimdışı da çalışır.
          </p>
        ) : null}
      </header>

      {!session || editingTypes ? (
        <section className="space-y-3 rounded-2xl border-2 border-destructive/50 p-4" aria-labelledby="kesinti-turu">
          <h2 id="kesinti-turu" className="font-semibold">
            {session ? "Kesinti türlerini değiştirin" : "Ne kesildi?"}
          </h2>
          <div className="grid grid-cols-2 gap-2">
            {OUTAGE_TYPES.map((t) => {
              const on = picked.includes(t);
              return (
                <button
                  key={t}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setPicked((p) => (p.includes(t) ? p.filter((x) => x !== t) : [...p, t]))}
                  className={`min-h-12 rounded-xl border-2 px-3 text-left text-sm font-medium ${on ? "border-destructive bg-destructive/10" : "border-border"} ${t === "deprem" ? "col-span-2" : ""}`}
                >
                  {on ? "✓ " : ""}
                  {OUTAGE_TYPE_LABEL[t]}
                </button>
              );
            })}
          </div>
          {editingTypes && session ? (
            <div className="grid grid-cols-2 gap-2">
              <Button variant="outline" className="h-12" onClick={() => setEditingTypes(false)}>
                Vazgeç
              </Button>
              <Button
                className="h-12"
                disabled={picked.length === 0}
                onClick={() =>
                  void setOutageTypes(getOfflineDb(), householdId, picked)
                    .then(() => setEditingTypes(false))
                    .catch((e: unknown) => toast.error(e instanceof Error ? e.message : "Kaydedilemedi."))
                }
              >
                Kaydet
              </Button>
            </div>
          ) : (
            <Button variant="default" className="h-14 w-full bg-destructive text-base text-white hover:bg-destructive/90" disabled={picked.length === 0} onClick={() => void begin(picked)}>
              <Siren aria-hidden /> Kesinti başladı
            </Button>
          )}
          <p className="text-xs text-muted-foreground">Kesinti oturumu ve işaretler yalnızca bu cihazda tutulur; internet gerekmez.</p>
        </section>
      ) : (
        <section className="space-y-2 rounded-2xl border-2 border-destructive/50 p-4" aria-label="Sürmekte olan kesinti">
          <div className="flex flex-wrap items-center gap-2">
            {session.types.map((t) => (
              <span key={t} className="rounded-full bg-destructive px-3 py-1 text-sm font-semibold text-white">
                {OUTAGE_TYPE_LABEL[t]}
              </span>
            ))}
          </div>
          <p className="text-sm text-muted-foreground">
            Başlangıç: {new Date(session.startedAt).toLocaleString("tr-TR", { dateStyle: "medium", timeStyle: "short" })} · Yapılacaklar {progress.done}/{progress.total}
          </p>
          <div className="grid grid-cols-2 gap-2">
            <Button
              variant="outline"
              className="h-12"
              onClick={() => {
                setPicked(session.types);
                setEditingTypes(true);
              }}
            >
              Türleri değiştir
            </Button>
            <Button
              variant="outline"
              className="h-12"
              onClick={() => {
                // Onay yerine geri alma: yanlışlıkla dokunulursa işaretler ve türlerle birlikte geri gelir.
                endOutage(getOfflineDb(), householdId)
                  .then(() =>
                    toast.success("Kesinti bitti olarak kaydedildi.", {
                      description: "İşaretler bu cihazdan kaldırıldı.",
                      duration: 8000,
                      action: {
                        label: "Geri al",
                        onClick: () =>
                          void resumeOutage(getOfflineDb(), householdId).catch((e: unknown) =>
                            toast.error(e instanceof Error ? e.message : "Geri alınamadı."),
                          ),
                      },
                    }),
                  )
                  .catch((e: unknown) => toast.error(e instanceof Error ? e.message : "Kaydedilemedi."));
              }}
            >
              Kesinti bitti
            </Button>
          </div>
        </section>
      )}

      {session && autonomy ? <AutonomySummary result={autonomy} /> : null}

      {session ? (
        <ChecklistView sections={sections} done={session.done} onToggle={(id, done) => void toggleOutageItem(getOfflineDb(), householdId, id, done)} />
      ) : null}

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

      {data ? <OutageRecipes data={data} today={today} /> : null}

      <section className="space-y-2 rounded-2xl border bg-card p-4" aria-labelledby="powerbank">
        <h2 id="powerbank" className="flex items-center gap-2 font-semibold">
          <BatteryCharging className="size-5" aria-hidden />
          Powerbank bütçesi
        </h2>
        {budget.labelWh > 0 ? (
          <>
            <p className="text-3xl font-semibold tabular-nums">
              {budget.fullCharges} <span className="text-base font-normal">tam telefon şarjı</span>
            </p>
            <p className="text-sm text-muted-foreground">
              Powerbank toplamı {formatNumber(budget.labelWh, 0)} Wh × %{Math.round(kit.needs.powerbankEfficiency * 100)} verim = {formatNumber(budget.usableWh, 0)} Wh ÷{" "}
              {formatNumber(budget.phoneChargeWh, 0)} Wh (bir tam şarj).
              {budget.phones > 0 ? ` ${budget.phones} telefona günde birer şarjla yaklaşık ${formatNumber(budget.chargesPerPhone, 1)} gün.` : ""}
            </p>
            <p className="text-sm">Telefonları güç tasarrufu moduna alın, ekran parlaklığını kısın; yalnızca %20&apos;nin altına düşünce şarj edin.</p>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">Kayıtlı powerbank yok (ya da tarihi geçmiş). Telefonları güç tasarrufu moduna alın.</p>
        )}
      </section>

      <section className="space-y-2 rounded-2xl border bg-card p-4" aria-labelledby="numaralar">
        <div className="flex items-center justify-between gap-2">
          <h2 id="numaralar" className="flex items-center gap-2 font-semibold">
            <Phone className="size-5" aria-hidden />
            Önemli numaralar
          </h2>
          <a href="/aile-karti" className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-primary">
            <IdCard className="size-4" aria-hidden /> Aile kartı
          </a>
        </div>
        <ul className="divide-y">
          {numbers.map((n) => {
            const href = telHref(n.number);
            return (
              <li key={`${n.label}-${n.number}`} className="flex min-h-12 items-center justify-between gap-2 py-1 text-sm">
                <span className="min-w-0">{n.label}</span>
                {href ? (
                  <a href={href} className="inline-flex min-h-11 shrink-0 items-center rounded-lg border px-3 py-2 font-semibold tabular-nums">
                    {n.number}
                  </a>
                ) : (
                  <span className="shrink-0 font-semibold tabular-nums">{n.number}</span>
                )}
              </li>
            );
          })}
          {card.outOfAreaName && card.outOfAreaPhone ? (
            <li className="flex min-h-12 items-center justify-between gap-2 py-1 text-sm">
              <span className="min-w-0">Bölge dışı: {card.outOfAreaName}</span>
              <a href={telHref(card.outOfAreaPhone) ?? undefined} className="inline-flex min-h-11 shrink-0 items-center rounded-lg border px-3 py-2 font-semibold tabular-nums">
                {card.outOfAreaPhone}
              </a>
            </li>
          ) : null}
        </ul>
      </section>
    </div>
  );
}

function Notice({ title, text }: { title: string; text: string }) {
  return (
    <div className="space-y-2 rounded-2xl border p-4 text-center">
      <h1 className="text-lg font-semibold">{title}</h1>
      <p className="text-sm text-muted-foreground">{text}</p>
    </div>
  );
}
