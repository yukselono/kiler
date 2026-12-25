/**
 * "Son hareketler" (SPEC §5.17): `audit_log` kayıtlarını okunur cümlelere çevirir ve art arda yapılan aynı işleri
 * (ör. toplu taşıma) tek satırda toplar. Veritabanından bağımsızdır (testler doğrudan çağırır).
 */
import { formatLotDate } from "@/lib/dates";
import { dateTypeLabel, formatMoney, formatQuantity, lotFieldLabel, lotStatusLabel } from "@/lib/i18n/tr";
import type { DatePrecision, DateType, LotStatus } from "@/lib/engine/types";

export const ACTIVITY_KINDS = ["ekleme", "tuketim", "tasima", "guncelleme"] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];

export const activityKindLabel: Record<ActivityKind, string> = {
  ekleme: "Eklenen",
  tuketim: "Tüketilen",
  tasima: "Taşınan",
  guncelleme: "Güncellenen",
};

/** Türün kaynağı olan `audit_log.action` değerleri (süzgeç ayrıca değişikliğe bakar: lib/services/activity.ts) */
export const ACTIVITY_ACTIONS: Record<ActivityKind, string[]> = {
  ekleme: ["create", "import"],
  tuketim: ["consume"],
  tasima: ["move"],
  guncelleme: ["update", "sync", "merge"],
};

export interface ActivityLog {
  id: number;
  at: Date;
  userId: string | null;
  /** Gösterilecek kişi adı (ad, yoksa e-posta; kullanıcı silinmişse null) */
  who: string | null;
  entity: string;
  entityId: string;
  action: string;
  change: Record<string, unknown>;
  /** Lotun adı (ürün, yoksa kalem); lot silinmişse null */
  title: string | null;
  /** Lotun bugünkü birimi (miktar değişikliğinde birim yazılmadıysa) */
  unit: string | null;
}

export interface ActivityEntry {
  id: number;
  at: Date;
  userId: string | null;
  who: string;
  kind: ActivityKind;
  /** "İçme suyu" */
  title: string;
  /** "eklendi" · "taşındı" · "kullanıldı" */
  verb: string;
  /** "10 L · Mutfak dolabı" · "Kiler → Balkon" */
  detail: string;
  /** Lot sayfası (lot duruyorsa) */
  href: string | null;
  /** Aynı türden art arda kayıtları birleştirme anahtarı (kişi ve zaman ayrıca karşılaştırılır) */
  groupKey: string | null;
}

export interface DescribeContext {
  locationName: (id: string) => string | null;
}

type Change = { from?: unknown; to?: unknown };
const INACTIVE = new Set(["consumed", "discarded", "donated"]);

const asChange = (v: unknown): Change | null => (v && typeof v === "object" && ("from" in v || "to" in v) ? (v as Change) : null);
const str = (v: unknown) => (typeof v === "string" && v ? v : null);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Lot alanının değeri, insan okuyacağı biçimde ("—" boş). */
export function formatLotField(key: string, value: unknown, ctx: DescribeContext & { unit?: string | null; precision?: DatePrecision | null }): string {
  if (value === null || value === undefined || value === "") return "—";
  switch (key) {
    case "locationId":
      return ctx.locationName(String(value)) ?? "silinmiş konum";
    case "status":
      return lotStatusLabel[value as LotStatus] ?? String(value);
    case "dateType":
      return dateTypeLabel[value as DateType] ?? String(value);
    case "expiresOn":
      return formatLotDate(String(value), ctx.precision ?? null);
    case "quantity":
      return typeof value === "number" && ctx.unit ? formatQuantity(value, ctx.unit) : String(value);
    case "price":
      return typeof value === "number" ? formatMoney(value) : String(value);
  }
  if (typeof value === "boolean") return value ? "evet" : "hayır";
  return String(value);
}

const joinDetail = (...parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join(" · ");

export function describeActivity(log: ActivityLog, ctx: DescribeContext): ActivityEntry {
  const base = {
    id: log.id,
    at: log.at,
    userId: log.userId,
    who: log.who ?? "Silinmiş kullanıcı",
    href: log.entity === "lot" && log.title !== null ? `/envanter/${log.entityId}` : null,
  };
  const title = log.title ?? "Silinmiş ürün";
  const c = log.change ?? {};

  if (log.action === "import") {
    const lots = num(c.lotsCreated);
    const items = num(c.itemsCreated);
    return {
      ...base,
      kind: "ekleme",
      title: "Tablo",
      verb: "içe aktarıldı",
      detail: joinDetail(lots !== null && `${lots} lot`, items ? `${items} yeni kalem` : null),
      groupKey: null,
    };
  }

  if (log.action === "create") {
    const unit = str(c.unit) ?? log.unit;
    const quantity = num(c.quantity);
    const loc = str(c.locationId);
    const expires = str(c.expiresOn);
    return {
      ...base,
      kind: "ekleme",
      title,
      verb: "eklendi",
      detail: joinDetail(
        quantity !== null && unit ? formatQuantity(quantity, unit) : null,
        loc ? (ctx.locationName(loc) ?? "silinmiş konum") : null,
        expires ? `Tarih ${formatLotDate(expires, (str(c.datePrecision) as DatePrecision | null) ?? "day")}` : null,
      ),
      groupKey: `create:${loc ?? ""}`,
    };
  }

  const status = asChange(c.status);
  const quantity = asChange(c.quantity);
  const location = asChange(c.locationId);

  if (log.action === "merge") {
    const opts = { ...ctx, unit: log.unit };
    const restored = status && INACTIVE.has(String(status.from));
    const verb = status && !restored ? "aynı ürünün kaydına eklendi" : restored ? "yeniden ayrı kayıt oldu" : "kayıtları birleştirildi";
    const shrunk = !status && (num(quantity?.to) ?? 0) < (num(quantity?.from) ?? 0);
    return {
      ...base,
      kind: "guncelleme",
      title,
      verb: shrunk ? "birleştirmesi geri alındı" : verb,
      detail: !status && quantity ? `${formatLotField("quantity", quantity.from, opts)} → ${formatLotField("quantity", quantity.to, opts)}` : "",
      groupKey: null,
    };
  }

  if (log.action === "move" || (location && Object.keys(c).length === 1)) {
    return {
      ...base,
      kind: "tasima",
      title,
      verb: "taşındı",
      detail: `${formatLotField("locationId", location?.from, ctx)} → ${formatLotField("locationId", location?.to, ctx)}`,
      groupKey: `move:${String(location?.to ?? "")}`,
    };
  }

  if (status && INACTIVE.has(String(status.to))) {
    const verb = status.to === "discarded" ? "atıldı" : status.to === "donated" ? "bağışlandı" : "tüketildi";
    return { ...base, kind: "tuketim", title, verb, detail: "", groupKey: `status:${String(status.to)}` };
  }

  if (log.action === "consume" && quantity) {
    const unit = log.unit;
    const from = num(quantity.from);
    const to = num(quantity.to);
    const used = from !== null && to !== null && from > to ? Math.round((from - to) * 1000) / 1000 : null;
    return {
      ...base,
      kind: "tuketim",
      title,
      verb: used !== null && unit ? `${formatQuantity(used, unit)} kullanıldı` : "kullanıldı",
      detail: `${formatLotField("quantity", quantity.from, { ...ctx, unit })} → ${formatLotField("quantity", quantity.to, { ...ctx, unit })} kaldı`,
      groupKey: null,
    };
  }

  if (status && INACTIVE.has(String(status.from)) && Object.keys(c).length === 1) {
    return { ...base, kind: "guncelleme", title, verb: "yeniden stoğa alındı", detail: "", groupKey: "restore" };
  }
  if (status && status.to === "opened" && Object.keys(c).every((k) => k === "status" || k === "openedOn")) {
    return { ...base, kind: "guncelleme", title, verb: "açıldı", detail: "", groupKey: null };
  }

  const precision = (str(asChange(c.datePrecision)?.to) as DatePrecision | null) ?? null;
  const fields = Object.entries(c)
    .filter(([k]) => k !== "datePrecision" && lotFieldLabel[k])
    .map(([k, v]) => {
      const ch = asChange(v);
      const opts = { ...ctx, unit: log.unit, precision };
      return `${lotFieldLabel[k]}: ${formatLotField(k, ch?.from, { ...opts, precision: (str(asChange(c.datePrecision)?.from) as DatePrecision | null) ?? precision })} → ${formatLotField(k, ch?.to, opts)}`;
    });
  return {
    ...base,
    kind: "guncelleme",
    title,
    verb: log.action === "sync" ? "tur modunda güncellendi" : "güncellendi",
    detail: fields.slice(0, 3).join(" · ") + (fields.length > 3 ? ` · ${fields.length - 3} alan daha` : ""),
    groupKey: null,
  };
}

export interface ActivityGroup {
  /** İlk (en yeni) kaydın kimliği */
  id: number;
  at: Date;
  who: string;
  kind: ActivityKind;
  entries: ActivityEntry[];
}

/** Aynı kişinin aynı işi bu kadar saniye içinde tekrarlaması tek satırda toplanır (toplu işlem, fiş, tur). */
export const GROUP_WINDOW_SEC = 120;

/** Kayıtlar en yeniden eskiye sıralı gelir. */
export function groupActivity(entries: ActivityEntry[]): ActivityGroup[] {
  const out: ActivityGroup[] = [];
  for (const e of entries) {
    const g = out.at(-1);
    const first = g?.entries[0];
    if (
      g &&
      first &&
      e.groupKey &&
      e.groupKey === first.groupKey &&
      e.userId === first.userId &&
      Math.abs(first.at.getTime() - e.at.getTime()) <= GROUP_WINDOW_SEC * 1000
    ) {
      g.entries.push(e);
      continue;
    }
    out.push({ id: e.id, at: e.at, who: e.who, kind: e.kind, entries: [e] });
  }
  return out;
}
