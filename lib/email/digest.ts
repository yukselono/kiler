/**
 * Haftalık özetin tüketim listesi (saf; SPEC §7.4): "önce neyi kullanmalı?" sorusunun tek yanıtı. Panodaki tarih
 * çizelgesiyle aynı hesap (`buildUsePlan`); bir ürün e-postada yalnızca bir kez geçer.
 */
import { formatDateTr, formatLotDate } from "@/lib/dates";
import type { AlertRow } from "@/lib/db/schema";
import { formatQuantity } from "@/lib/i18n/tr";
import { normalizeForMatch } from "@/lib/import/mapping";
import { remainingText } from "@/lib/inventory/status";
import type { UseEntry } from "@/lib/inventory/use-plan";
import type { InventoryRow } from "@/lib/services/inventory";

/** expired: tarihi geçti · now: şimdi kullanılmalı · calm: sırası gelecek */
export type EmailTone = "expired" | "now" | "calm";

/** Satırın solundaki büyük süre: "69" + "gün" */
export interface EmailTile {
  value: string;
  unit: string;
  tone: EmailTone;
}

export interface EmailUseRow {
  lotId: string;
  title: string;
  /** "4 L · Kiler" */
  detail: string;
  /** "Son tarih 7 Mar 2027"; sırası gelecek olanda alt satırda "12 Oca 2027 gibi başlayın" */
  date: string;
  note: string | null;
  tile: EmailTile;
}

export interface EmailUseGroup {
  rows: EmailUseRow[];
  /** Gösterilmeyenlerin sayısı */
  more: number;
}

export interface DigestUse {
  expired: EmailUseGroup;
  now: EmailUseGroup;
  next: EmailUseRow[];
  /** Tüketilmeyip değiştirilenler: ilaç, pil, filtre */
  replace: EmailUseGroup;
}

const SOON_DAYS = 30;
const MAX = { expired: 6, now: 8, replace: 5 } as const;
/** "Şimdi" ile "Sırada" birlikte bu kadar satır: liste bir bakışta okunsun */
const LIST_ROWS = 5;

/** Marka hem marka alanında hem adın başında yazılıysa bir kez kalır: "Eti Eti Burçak" → "Eti Burçak" */
export function tidyTitle(title: string): string {
  const words = title.trim().split(/\s+/);
  for (let n = Math.min(3, Math.floor(words.length / 2)); n > 0; n--) {
    const key = (from: number) => normalizeForMatch(words.slice(from, from + n).join(" "));
    if (key(0) && key(0) === key(n)) return words.slice(n).join(" ");
  }
  return words.join(" ");
}

/** "69 gün" → 69 / gün; "bugün" → Bugün; geçmişte "5 / gün geçti" */
export function remainingTile(daysLeft: number, tone: EmailTone): EmailTile {
  if (daysLeft === 0) return { value: "Bugün", unit: "son gün", tone };
  const [value, ...unit] = remainingText(daysLeft).split(" ");
  return { value, unit: unit.join(" "), tone };
}

export function digestUse(lots: readonly InventoryRow[], plan: readonly UseEntry[], alerts: readonly AlertRow[]): DigestUse {
  const byId = new Map(lots.map((r) => [r.lot.id, r]));
  const row = (lotId: string, tone: EmailTone, note: string | null, start?: string): EmailUseRow[] => {
    const r = byId.get(lotId);
    if (!r || !r.effectiveExpiry || r.daysLeft === null) return [];
    const precision = r.effectiveExpiry === r.lot.expiresOn ? r.lot.datePrecision : "day";
    return [
      {
        lotId,
        title: tidyTitle(r.title),
        detail: [formatQuantity(r.lot.quantity, r.lot.unit), r.location?.name].filter(Boolean).join(" · "),
        date: [`Son tarih ${formatLotDate(r.effectiveExpiry, precision)}`, start ? `${formatDateTr(start)} gibi başlayın` : null].filter(Boolean).join("\n"),
        note,
        tile: remainingTile(r.daysLeft, tone),
      },
    ];
  };
  const cut = (rows: EmailUseRow[], max: number): EmailUseGroup => ({ rows: rows.slice(0, max), more: Math.max(0, rows.length - max) });

  const expiry = (id: string | null) => byId.get(id ?? "")?.effectiveExpiry ?? "";
  const expired = alerts
    .filter((a) => a.rule.startsWith("EXPIRED_") && a.subjectId)
    .sort((a, b) => expiry(a.subjectId).localeCompare(expiry(b.subjectId)))
    .flatMap((a) => row(a.subjectId!, "expired", typeof a.payload?.advice === "string" ? a.payload.advice : null));
  const alerted = new Set(alerts.filter((a) => a.rule === "USE_SOON" || a.rule === "EXPIRY_SOON").flatMap((a) => a.subjectId ?? []));
  const isNow = (e: UseEntry) => alerted.has(e.lotId) || e.daysLeft <= SOON_DAYS;

  const now = plan
    .filter((e) => e.kind === "consume" && isNow(e))
    .flatMap((e) => row(e.lotId, "now", e.tooMany ? "Normal hızla yetişmez; sık kullanın ya da bağışlayın" : null));
  // Planda yeri olmayan (ör. kontrol tarihli) ama uyarısı açık kayıt da görünsün
  const planned = new Set(plan.map((e) => e.lotId));
  const replace = [...plan.filter((e) => e.kind === "replace" && isNow(e)).map((e) => e.lotId), ...[...alerted].filter((id) => !planned.has(id))].flatMap((id) =>
    row(id, "now", null),
  );
  const nowGroup = cut(now, MAX.now);
  const next = plan
    // Zamanı gelmiş ama "Gördüm" denmiş ürün yeniden hatırlatılmaz; çantadaki ayrı tutulur
    .filter((e) => e.kind === "consume" && !isNow(e) && !e.due && byId.get(e.lotId)?.lot.status !== "in_bag")
    .sort((a, b) => a.start.localeCompare(b.start) || a.expiry.localeCompare(b.expiry))
    .slice(0, Math.max(0, LIST_ROWS - nowGroup.rows.length))
    .flatMap((e) => row(e.lotId, "calm", null, e.start));
  return { expired: cut(expired, MAX.expired), now: nowGroup, next, replace: cut(replace, MAX.replace) };
}

const brief = (r: EmailUseRow) => `${r.title} (${[r.tile.value, r.tile.unit].join(" ").toLocaleLowerCase("tr")})`;

/** Gelen kutusunda konunun yanında görünen satır: önce kullanılacak ilk üç ürün */
export function digestPreview(use: DigestUse, score: number | null): string {
  const rows = [...use.now.rows, ...use.next].slice(0, 3).map(brief).join(", ");
  const ready = score !== null ? `Hazırlık %${Math.round(score * 100)}` : null;
  return [rows ? `Önce bunlar: ${rows}` : null, ready].filter(Boolean).join(" · ") || "Haftalık özet";
}

export function digestSubject(use: DigestUse, score: number | null): string {
  const due = use.now.rows.length + use.now.more + use.replace.rows.length + use.replace.more;
  const lead = due ? `${due} ürünün zamanı geldi` : use.next.length ? `ilk sırada ${use.next[0].title}` : null;
  return `[Kiler] Haftalık özet${lead ? `: ${lead}` : ""}${score !== null ? ` · hazırlık %${Math.round(score * 100)}` : ""}`;
}
