/**
 * Senkronun saf (yan etkisiz) parçaları: iyimser yerel uygulama, sunucu verisinin üzerine bekleyen
 * değişikliklerin yeniden uygulanması (rebase), çakışma süzme, zaman kırpma ve kuyruk birleştirme.
 * İstemci ve sunucu ortak kullanır; birim testleri tests/sync/merge.test.ts.
 */
import {
  type LotCreatePayload,
  type LotPatchPayload,
  SYNC_SKEW_MS,
  type SyncLot,
  type SyncMutation,
} from "./protocol";

/* ------------------------------------------------------------------ */
/* İyimser uygulama (sunucudaki updateLot/createLot ile aynı anlam)    */
/* ------------------------------------------------------------------ */

/**
 * Bir lot yamasını yerel kopyaya uygular. Sunucu kuralları:
 * - tarih silinirse hassasiyet de silinir; tarih verilip hassasiyet verilmezse eskisi (yoksa "day") kalır,
 * - "açıldı" durumuna geçen ve açılış tarihi olmayan lot bugünün tarihini alır,
 * - her değişiklik (boş yama dahil) lotu "doğrulandı" sayar.
 * `version` ve `updatedAt` sunucunundur; burada değişmez.
 */
export function applyLotPatch(lot: SyncLot, patch: LotPatchPayload, at: string, today: string): SyncLot {
  const next: SyncLot = { ...lot };
  const target = next as unknown as Record<string, unknown>;
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    target[key] = value;
  }
  if ("expiresOn" in patch && patch.expiresOn !== undefined) {
    if (patch.expiresOn === null) next.datePrecision = null;
    else if (!("datePrecision" in patch) || patch.datePrecision === undefined) next.datePrecision = lot.datePrecision ?? "day";
  }
  if (patch.status === "opened" && !lot.openedOn && !("openedOn" in patch)) next.openedOn = today;
  next.lastVerifiedAt = at;
  return next;
}

/** İstemcide oluşturulan lotun yerel (iyimser) kaydı; sunucu `createLot` ile aynı varsayılanlar. */
export function lotFromCreate(lotId: string, p: LotCreatePayload, at: string): SyncLot {
  const expiresOn = p.expiresOn ?? null;
  return {
    id: lotId,
    catalogItemId: p.catalogItemId,
    productId: p.productId ?? null,
    locationId: p.locationId ?? null,
    quantity: p.quantity,
    unit: p.unit,
    dateType: p.dateType,
    expiresOn,
    datePrecision: expiresOn ? (p.datePrecision ?? "day") : null,
    status: p.status ?? "active",
    openedOn: p.openedOn ?? null,
    useWithinDaysAfterOpen: p.useWithinDaysAfterOpen ?? null,
    acquiredOn: p.acquiredOn ?? null,
    note: p.note ?? null,
    needsCheck: p.needsCheck ?? false,
    lastVerifiedAt: at,
    createdAt: at,
    updatedAt: at,
    version: 1,
  };
}

/**
 * Sunucudan gelen lot yereldekinin yerine geçsin mi? Sürüm geriye gitmez (eşzamanlı iki senkronda
 * geç gelen eski yanıt yeni veriyi ezmesin); eşit sürümde sunucu esastır (ör. yalnızca doğrulama zamanı).
 */
export function shouldAcceptServerLot(local: Pick<SyncLot, "version"> | undefined, incoming: Pick<SyncLot, "version">): boolean {
  return !local || incoming.version >= local.version;
}

/** Sunucu satırının üzerine, henüz onaylanmamış (kuyruktaki) güncellemeleri sırayla yeniden uygular. */
export function rebaseLot(server: SyncLot, pending: readonly SyncMutation[], today: string): SyncLot {
  let lot = server;
  for (const m of pending) {
    if (m.entity !== "lot" || m.op !== "update" || m.lotId !== server.id) continue;
    lot = applyLotPatch(lot, m.patch, m.at, today);
  }
  return lot;
}

/* ------------------------------------------------------------------ */
/* Kuyruk birleştirme (−/+ dokunuş patlamaları)                         */
/* ------------------------------------------------------------------ */

const COALESCE_WINDOW_MS = 15_000;

/**
 * Art arda gelen yalnızca-miktar güncellemeleri tek kayıtta birleştirilebilir mi?
 * (Aynı lot, kuyruğun son kaydı, henüz gönderilmemiş, 15 sn içinde.) Değerler mutlak olduğu için
 * birleştirmek sonucu değiştirmez; geçmişte beş ayrı "4 → 3 → 2…" satırı yerine tek satır kalır.
 */
export function canCoalesce(
  prev: { mutation: SyncMutation; sending: number } | undefined,
  next: SyncMutation,
  nowMs: number,
): boolean {
  if (!prev || prev.sending) return false;
  const a = prev.mutation;
  if (a.entity !== "lot" || a.op !== "update" || next.entity !== "lot" || next.op !== "update") return false;
  if (a.lotId !== next.lotId || (a.action ?? "sync") !== (next.action ?? "sync")) return false;
  const onlyQuantity = (p: LotPatchPayload) => Object.keys(p).length === 1 && "quantity" in p;
  if (!onlyQuantity(a.patch) || !onlyQuantity(next.patch)) return false;
  return nowMs - Date.parse(a.at) <= COALESCE_WINDOW_MS;
}

/** İki güncellemeyi birleştirir: ilkinin kimliği ve temel sürümü, sonrakinin değerleri ve zamanı. */
export function coalesceUpdates(prev: SyncMutation, next: SyncMutation): SyncMutation {
  if (prev.entity !== "lot" || prev.op !== "update" || next.entity !== "lot" || next.op !== "update") return prev;
  return { ...prev, patch: { ...prev.patch, ...next.patch }, at: next.at };
}

/* ------------------------------------------------------------------ */
/* Sunucu tarafı yardımcıları                                          */
/* ------------------------------------------------------------------ */

export interface AuditChangeRow {
  change: Record<string, unknown> | null;
  version: number | null;
  userId: string | null;
}

/**
 * Çakışma süzgeci. `updateLot` eski `baseVersion` ile gelen yamada, o sürümden sonra değişmiş
 * alanları çakışma sayar — değişikliği kimin yaptığına bakmadan. Burada yalnızca BAŞKA bir
 * kullanıcının değiştirdiği ve bizim yazdığımız değerden FARKLI olan alanlar kalır:
 * - aynı cihazın önceki (henüz sürümünü görmediği) değişiklikleri ve kayıp yanıt sonrası tekrar
 *   gönderimler çakışma sayılmaz,
 * - iki kişi aynı değeri yazdıysa gösterilecek bir çakışma yoktur.
 */
export function filterConflicts(params: {
  conflicts: readonly string[];
  auditRows: readonly AuditChangeRow[];
  baseVersion: number;
  userId: string;
  before: Record<string, unknown> | null;
  patch: Record<string, unknown>;
}): string[] {
  const { conflicts, auditRows, baseVersion, userId, before, patch } = params;
  if (conflicts.length === 0) return [];
  const touchedByOthers = new Set<string>();
  for (const row of auditRows) {
    if ((row.version ?? 0) <= baseVersion) continue;
    if (row.userId != null && row.userId === userId) continue;
    for (const key of Object.keys(row.change ?? {})) touchedByOthers.add(key);
  }
  return conflicts.filter((field) => {
    if (!touchedByOthers.has(field)) return false;
    if (!before) return true;
    return !sameValue(before[field], patch[field]);
  });
}

function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

/**
 * İstemci saatine körü körüne güvenilmez: gelecek zaman "şimdi"ye, çok eski zaman (varsayılan 30 gün)
 * alt sınıra çekilir. Geçersiz değer → şimdi.
 */
export function clampMutationTime(at: string, now: Date, maxPastDays = 30): Date {
  const t = Date.parse(at);
  if (!Number.isFinite(t)) return now;
  const min = now.getTime() - maxPastDays * 86_400_000;
  return new Date(Math.min(now.getTime(), Math.max(min, t)));
}

/** `since` imlecinden geriye pay bırakır (saat farkı ve sürmekte olan işlemler). Gelecek imleç şimdiye çekilir. */
export function sinceWithSkew(since: string | null, now: Date, skewMs = SYNC_SKEW_MS): Date | null {
  if (!since) return null;
  const t = Date.parse(since);
  if (!Number.isFinite(t)) return null;
  return new Date(Math.min(t, now.getTime()) - skewMs);
}
