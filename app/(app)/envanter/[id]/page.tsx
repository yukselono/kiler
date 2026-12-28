import { ExternalLink, Link2, Pencil } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DateBadge } from "@/components/app/date-badge";
import { CheckDoneButton, LotActions } from "@/components/inventory/lot-actions";
import { LotPager } from "@/components/inventory/lot-pager";
import { ProductFill } from "@/components/inventory/product-fill";
import { UnitSizeEditor } from "@/components/inventory/unit-size";
import { UsePaceEditor } from "@/components/inventory/use-pace";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { aiEnabled } from "@/lib/ai/quota";
import { canWrite, requireMember } from "@/lib/dal";
import { formatDateTr, formatLotDate, todayInTz } from "@/lib/dates";
import { db } from "@/lib/db/client";
import type { CatalogItem } from "@/lib/db/schema";
import { mergeParams } from "@/lib/engine/params";
import { checkKindLabel, dateTypeLabel, formatMoney, formatNumber, formatQuantity, lotFieldLabel, lotStatusLabel, priorityLabel, sensitivityLabel } from "@/lib/i18n/tr";
import { amountText } from "@/lib/inventory/amount-text";
import { amountParts, lotAmounts } from "@/lib/inventory/amounts";
import { fillRow, isIncomplete } from "@/lib/inventory/fill";
import { isFoodRecord, sizeUnits } from "@/lib/inventory/food-pack";
import { groupRows } from "@/lib/inventory/order";
import { dateStatus, daysLeft, effectiveExpiry } from "@/lib/inventory/status";
import { productTitle } from "@/lib/inventory/title";
import { paceDigits } from "@/lib/inventory/use-rate";
import { loadFoodFacts } from "@/lib/services/food-facts";
import { getLotDetail, listLocations, listLots } from "@/lib/services/inventory";
import { getLotUse } from "@/lib/services/use-rates";

export const metadata: Metadata = { title: "Lot" };

const actionLabel: Record<string, string> = {
  create: "Eklendi",
  update: "Güncellendi",
  move: "Taşındı",
  consume: "Tüketim",
  import: "İçe aktarıldı",
  sync: "Tur modunda güncellendi",
};

const subtitle = (item: Pick<CatalogItem, "name" | "category" | "defaultPriority">) => `${item.name} · ${item.category} · ${priorityLabel[item.defaultPriority]}`;

export default async function LotPage({ params }: PageProps<"/envanter/[id]">) {
  const { id } = await params;
  const ctx = await requireMember(`/envanter/${id}`);
  const detail = await getLotDetail(db, ctx.householdId, id);
  if (!detail) notFound();
  const today = todayInTz(ctx.household.timezone);
  const [locations, use, lots, facts] = await Promise.all([
    listLocations(db, ctx.householdId),
    getLotUse(db, ctx.householdId, id, today),
    listLots(db, ctx.householdId, today),
    loadFoodFacts(db, ctx.householdId),
  ]);
  const items = groupRows(lots).flatMap(([, rows]) => rows.map((r) => ({ id: r.lot.id, title: r.title, sub: subtitle(r.item) })));
  const locName = new Map(locations.map((l) => [l.id, l.name]));
  const { lot: l, item, product: p, location: loc } = detail;
  const title = p ? productTitle(p) : item.name;
  const exp = effectiveExpiry(l);
  const food = isFoodRecord(item, l.unit);
  const incomplete = isIncomplete(detail);
  const amounts = lotAmounts(detail, { facts, params: mergeParams(ctx.household.params), today });
  const pack = [p?.packSize ? `${formatNumber(p.packSize, 2)} ${p.packUnit ?? ""}`.trim() : null, p?.kcalPerPack ? `${formatNumber(p.kcalPerPack, 0)} kcal` : null].filter(Boolean).join(" · ");
  // Tek pakette toplam, aşağıdaki paket bilgisinin aynısıysa yinelenmez
  const totals = amountParts(amounts);
  const showTotals = totals.length > 0 && !(l.quantity === 1 && totals.join(" · ").replaceAll("\u00a0", " ") === pack);
  const units = sizeUnits({ quantity: l.quantity, unit: l.unit, product: p }, item);
  const fill = fillRow(detail);

  const fmt = (key: string, value: unknown): string => {
    if (value === null || value === undefined || value === "") return "—";
    if (key === "locationId") return locName.get(String(value)) ?? "silinmiş konum";
    if (key === "status") return lotStatusLabel[value as keyof typeof lotStatusLabel] ?? String(value);
    if (key === "dateType") return dateTypeLabel[value as keyof typeof dateTypeLabel] ?? String(value);
    if (key === "expiresOn") return formatLotDate(String(value), null);
    if (typeof value === "boolean") return value ? "evet" : "hayır";
    return String(value);
  };

  return (
    <LotPager id={l.id} items={items}>
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        <p className="text-sm text-muted-foreground">
          {subtitle(item)}
        </p>
        <div className="flex flex-wrap gap-1.5">
          <DateBadge status={dateStatus(l, today)} iso={exp} precision={l.status === "opened" ? "day" : l.datePrecision} dateType={l.dateType} daysLeft={daysLeft(l, today)} />
          <Badge variant="secondary">{lotStatusLabel[l.status]}</Badge>
          {l.needsCheck ? <Badge variant="outline">Kontrol et</Badge> : null}
        </div>
      </header>

      <dl className="grid grid-cols-2 gap-3 rounded-2xl border bg-card p-4 text-sm">
        <div>
          <dt className="text-muted-foreground">Miktar</dt>
          <dd className="tabular-nums">
            <span className="block text-lg font-semibold">{formatQuantity(l.quantity, l.unit)}</span>
            {showTotals ? (
              <span className="block font-medium" data-testid="lot-total">
                {totals.join(" · ")}
              </span>
            ) : null}
            {amounts.each && (amounts.each.approx || (l.quantity !== 1 && !p?.packSize)) ? (
              <span className="block text-muted-foreground">
                {amounts.each.approx ? `Boyutu yazmıyor, bir ${l.unit} ${amountText({ ...amounts.each, approx: false })} sayıldı` : `Bir ${l.unit} ${amountText(amounts.each)}`}
              </span>
            ) : null}
            {units.length && canWrite(ctx.role) ? (
              <UnitSizeEditor
                lotId={l.id}
                title={title}
                quantity={l.quantity}
                unit={l.unit}
                size={p?.packSize && p.packUnit ? { value: p.packSize, unit: units.find((u) => u === p.packUnit) ?? units[0] } : null}
                known={!!amounts.each && !amounts.each.approx && !!p?.packSize}
                units={units}
              />
            ) : null}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Konum</dt>
          <dd className="font-medium">{loc?.name ?? "Konum yok"}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Tarih</dt>
          <dd className="font-medium">
            {l.dateType === "none" ? "Tarih takibi yok" : `${dateTypeLabel[l.dateType]} ${formatLotDate(l.expiresOn, l.datePrecision)}`}
          </dd>
        </div>
        {l.status === "opened" ? (
          <div>
            <dt className="text-muted-foreground">Açıldı</dt>
            <dd className="font-medium">
              {formatDateTr(l.openedOn)}
              {l.useWithinDaysAfterOpen != null ? ` · ${l.useWithinDaysAfterOpen} gün içinde` : ""}
            </dd>
          </div>
        ) : null}
        {pack ? (
          <div>
            <dt className="text-muted-foreground">Paket</dt>
            <dd className="font-medium tabular-nums">
              {pack}
            </dd>
          </div>
        ) : null}
        {p?.url ? (
          <div>
            <dt className="text-muted-foreground">Ürün sayfası</dt>
            <dd>
              <a href={p.url} target="_blank" rel="noopener noreferrer" className="-my-2.5 inline-flex min-h-11 items-center gap-1 font-medium text-primary underline-offset-4 hover:underline">
                {new URL(p.url).hostname.replace(/^www\./, "")} <ExternalLink className="size-4" aria-hidden />
                <span className="sr-only">(yeni sekme)</span>
              </a>
            </dd>
          </div>
        ) : null}
        {p?.barcode ? (
          <div>
            <dt className="text-muted-foreground">Barkod</dt>
            <dd className="font-mono">{p.barcode}</dd>
          </div>
        ) : null}
        {l.price != null ? (
          <div>
            <dt className="text-muted-foreground">Fiyat</dt>
            <dd className="font-medium">{formatMoney(l.price)}</dd>
          </div>
        ) : null}
        {item.sensitivities.length ? (
          <div className="col-span-2">
            <dt className="text-muted-foreground">Saklama hassasiyeti</dt>
            <dd className="mt-1 flex flex-wrap gap-1">
              {item.sensitivities.map((s) => (
                <Badge key={s} variant="outline">
                  {sensitivityLabel[s] ?? s}
                  {s === "heat_sensitive" && item.maxStorageC ? ` (en çok ${item.maxStorageC} °C)` : ""}
                </Badge>
              ))}
            </dd>
          </div>
        ) : null}
        {l.note ? (
          <div className="col-span-2">
            <dt className="text-muted-foreground">Not</dt>
            <dd>{l.note}</dd>
          </div>
        ) : null}
      </dl>

      {incomplete && canWrite(ctx.role) && aiEnabled() ? (
        <section className="space-y-3 rounded-2xl border bg-card p-4" data-testid="link-prompt">
          <div>
            <h2 className="font-semibold">Ürün bilgisi eksik</h2>
            <p className="text-sm text-muted-foreground">
              {food ? "Kalorisi bilinmiyor ya da tahminle sayılıyor. " : ""}
              {fill ? `“${fill.label}” internette aranabilir ya da ürünün market sayfasını yapıştırabilirsiniz.` : "Ürünün market sayfasını yapıştırın; adı, gramı ve kalorisi dolsun."}
            </p>
          </div>
          {fill ? <ProductFill key={l.version} householdId={ctx.householdId} rows={[fill]} single /> : null}
          <Button asChild variant={fill ? "ghost" : "outline"} className="h-12 w-full sm:w-auto">
            <Link href={`/envanter/${l.id}/duzenle?baglanti=1`}>
              <Link2 /> Bağlantıdan tamamla
            </Link>
          </Button>
        </section>
      ) : null}

      {use ? (
        <section aria-labelledby="hiz" className="rounded-2xl border bg-card p-4 text-sm" data-testid="use-pace">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 id="hiz" className="text-muted-foreground">
                Tüketim hızı
              </h2>
              <p className="text-lg font-semibold tabular-nums">
                Ayda {formatNumber(use.perMonth, use.custom ? 2 : paceDigits(use.perMonth))} {use.unit}
              </p>
              <p className="text-muted-foreground">{use.custom ? "Sizin girdiğiniz hız" : "Evinize göre tahmin"}</p>
            </div>
            {canWrite(ctx.role) ? <UsePaceEditor lotId={l.id} title={title} perMonth={use.perMonth} estimate={use.estimate} unit={use.unit} custom={use.custom} /> : null}
          </div>
          <p className="mt-3 border-t pt-3 font-medium">
            {use.tooMany
              ? "Bu hızla tarihine kadar bitmez; sık kullanın ya da bir kısmını bağışlayın."
              : use.due
                ? "Kullanmaya başlama zamanı geldi."
                : `Kullanmaya başlama günü: ${formatDateTr(use.start)}`}
          </p>
        </section>
      ) : null}

      {canWrite(ctx.role) ? (
        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">İşlemler</h2>
            <Button asChild variant="ghost" className="h-11">
              <Link href={`/envanter/${l.id}/duzenle`}>
                <Pencil /> Düzenle
              </Link>
            </Button>
          </div>
          <LotActions
            lotId={l.id}
            version={l.version}
            status={l.status}
            quantity={l.quantity}
            unit={l.unit}
            locationId={l.locationId}
            locations={locations.map((x) => ({ id: x.id, name: x.name }))}
          />
        </section>
      ) : null}

      {detail.checks.length ? (
        <section className="space-y-2">
          <h2 className="font-semibold">Bakım görevleri</h2>
          <ul className="space-y-2">
            {detail.checks.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-3 rounded-xl border p-3">
                <div className="text-sm">
                  <div className="font-medium">{checkKindLabel[c.kind]}</div>
                  <div className="text-muted-foreground">
                    Sonraki: {formatDateTr(c.nextDueOn)}
                    {c.lastDoneOn ? ` · son: ${formatDateTr(c.lastDoneOn)}` : ""}
                  </div>
                </div>
                {canWrite(ctx.role) ? <CheckDoneButton checkId={c.id} /> : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="space-y-2">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="font-semibold">Geçmiş</h2>
          <Link href="/hareketler" className="text-sm text-primary underline-offset-2 hover:underline">
            Tüm hareketler
          </Link>
        </div>
        <ol className="space-y-2">
          {detail.history.map(({ log, userName, userEmail }) => (
            <li key={log.id} className="rounded-xl border p-3 text-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="font-medium">{actionLabel[log.action] ?? log.action}</span>
                <time className="text-xs text-muted-foreground" dateTime={log.at.toISOString()}>
                  {log.at.toLocaleString("tr-TR", { timeZone: ctx.household.timezone, dateStyle: "medium", timeStyle: "short" })}
                </time>
              </div>
              <div className="text-xs text-muted-foreground">{userName || userEmail || "Sistem"}</div>
              {log.action !== "create" ? (
                <ul className="mt-1 space-y-0.5">
                  {Object.entries(log.change as Record<string, { from?: unknown; to?: unknown }>).map(([k, ch]) => (
                    <li key={k}>
                      {lotFieldLabel[k] ?? k}: {fmt(k, ch?.from)} → <span className="font-medium">{fmt(k, ch?.to)}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </li>
          ))}
        </ol>
      </section>
    </LotPager>
  );
}
